import "server-only";

import { createHash } from "node:crypto";
import { FieldPath, type DocumentSnapshot, type Firestore, type Transaction } from "firebase-admin/firestore";
import { z } from "zod";
import { buildAuditRecord } from "@/domain/audit/audit-catalog";
import {
  canManageUsersAndAdminCatalogs,
  validateModalityShift,
  type ActorScope,
} from "@/domain/auth/authorization-policy";
import { queueAuditEventInTransaction } from "@/infrastructure/audit/audit-store";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { isFirestoreContentionError } from "@/infrastructure/firebase/query-utils";
import { trackedJob } from "./cycle-activation";

const id = z.string().regex(/^[a-z\d][a-z\d_-]{0,119}$/i);
const quarter = z.number().int().min(1).max(12);
const cycleRequest = z.object({ cycleId: id }).strict();
const tally = z.number().int().nonnegative().default(0);
const counts = z.object({ created: tally, graduated: tally, skipped: tally, pending: tally, needsInitial: tally });
const jobRecord = trackedJob.extend({
  cursor: id.nullable().default(null),
  retryCursor: id.nullable().default(null),
  scanComplete: z.boolean().default(false),
  counts: counts.default({ created: 0, graduated: 0, skipped: 0, pending: 0, needsInitial: 0 }),
});
const cohortRecord = z.object({
  name: z.string().min(2).max(120),
  careerId: id,
  currentQuarter: quarter,
  initialGroupId: id.nullable().optional(),
  modality: z.enum(["escolarizado", "modular", "virtual_modular", "maestrias", "sabatino"]),
  shift: z.enum(["matutino", "vespertino"]),
});
const curriculumRow = z.object({ code: z.string().min(1), quarter });
const memberPlan = z.number().int().min(0).max(9900);
type Actor = NonNullable<ActorScope>;
type Job = z.infer<typeof jobRecord>;
type Outcome =
  { status: Exclude<keyof Job["counts"], "pending">; groupId?: string } | { status: "pending"; reason: string };
const pending = (reason: string): Outcome => ({ status: "pending", reason });
const failure = (status: number, reason: string, error: string) => ({
  status,
  body: { ok: false as const, reason, error },
});
const success = (job: Job, last?: Outcome & { cohortId: string }) => ({
  status: 200,
  body: { ok: true as const, job, last },
});
const byId = FieldPath.documentId();

async function advanceOne(
  tx: Transaction,
  db: Firestore,
  actor: Actor,
  job: Job,
  cohortDoc: DocumentSnapshot,
): Promise<Outcome> {
  if (!cohortDoc.exists || cohortDoc.get("status") !== "active") return { status: "skipped" };
  const result = cohortRecord.safeParse(cohortDoc.data());
  if (!result.success || !validateModalityShift(result.data.modality, result.data.shift))
    return pending("invalid-cohort");
  const cohort = result.data,
    cohortId = cohortDoc.id;
  if (!cohort.initialGroupId) return { status: "needsInitial" };
  const groups = await tx.get(db.collection("groups").where("cohortGroupId", "==", cohortId).limit(25));
  if (!groups.docs.some((group) => group.id === cohort.initialGroupId)) return pending("missing-initial-group");
  if (groups.size === 25) return pending("group-limit");
  const already = groups.docs.find((group) => group.get("cycleId") === job.cycleId);
  if (already) return { status: "skipped", groupId: already.id };
  const current = groups.docs.filter((group) => group.get("quarter") === cohort.currentQuarter);
  if (current.length !== 1 || groups.docs.some((group) => group.get("quarter") > cohort.currentQuarter))
    return pending("cohort-quarter-mismatch");
  const previous = current[0];
  if (
    previous.get("careerId") !== cohort.careerId ||
    previous.get("modality") !== cohort.modality ||
    previous.get("shift") !== cohort.shift ||
    !id.safeParse(previous.get("cycleId")).success
  )
    return pending("invalid-previous-group");

  const [career, curriculum] = await Promise.all([
    tx.get(db.collection("careers").doc(cohort.careerId)),
    tx.get(db.collection("subjects").where("careerId", "==", cohort.careerId).where("active", "==", true).limit(201)),
  ]);
  if (career.get("active") !== true || curriculum.empty || curriculum.size > 200) return pending("invalid-curriculum");
  const catalog = z.array(curriculumRow).safeParse(curriculum.docs.map((doc) => doc.data()));
  if (!catalog.success) return pending("invalid-curriculum");
  const lastQuarter = Math.max(...catalog.data.map((row) => row.quarter));
  const nextQuarter = cohort.currentQuarter + 1;
  const eventId =
    "cohort-advance_" +
    createHash("sha256")
      .update(JSON.stringify([cohortId, job.cycleId]))
      .digest("hex");
  const audit = (eventType: "cohort.advance" | "cohort.complete", after: Record<string, unknown>) =>
    queueAuditEventInTransaction(
      tx,
      buildAuditRecord({
        id: eventId,
        correlationId: job.correlationId,
        actorUid: actor.uid,
        actorRole: actor.role,
        entityType: "cohort",
        entityId: cohortId,
        eventType,
        before: { currentQuarter: cohort.currentQuarter, status: "active", previousGroupId: previous.id },
        after,
      }),
    );
  if (nextQuarter > lastQuarter) {
    tx.update(cohortDoc.ref, { status: "completed" });
    audit("cohort.complete", { currentQuarter: cohort.currentQuarter, status: "completed" });
    return { status: "graduated" };
  }

  const nextRows = curriculum.docs.filter((doc) => doc.get("quarter") === nextQuarter);
  if (
    !nextRows.length ||
    nextRows.length > 50 ||
    nextRows.some((doc) => !memberPlan.safeParse(doc.get("defaultHoursHundredths")).success)
  )
    return pending("invalid-next-quarter-subjects");
  const history = db.collection("cohortSubjectHistory");
  const groupId = eventId.replace("cohort-advance_", "cohort-cycle_");
  const [historyRows, members, generated] = await Promise.all([
    tx.get(history.where("cohortGroupId", "==", cohortId).limit(201)),
    tx.get(
      db.collection("groupSubjects").where("groupId", "==", previous.id).where("status", "==", "active").limit(51),
    ),
    tx.get(db.collection("groups").doc(groupId)),
  ]);
  if (generated.exists || historyRows.size > 200 || members.size > 50) return pending("invalid-advancement-state");
  const oldSubjects = members.docs.map((row) => row.get("subjectId"));
  const existing = new Set(historyRows.docs.map((row) => row.get("subjectId")));
  if (existing.size !== historyRows.size || [...existing, ...oldSubjects].some((key) => !id.safeParse(key).success))
    return pending("invalid-subject-history");
  const addedHistory = [...new Set(oldSubjects)].filter((subjectId) => !existing.has(subjectId));
  if (historyRows.size + addedHistory.length > 200) return pending("history-limit");
  const completed = new Set([...existing, ...oldSubjects]);
  const next = nextRows.filter((doc) => !completed.has(doc.id));
  if (!next.length) return pending("no-eligible-next-subjects");

  const room = id.safeParse(previous.get("classroomId"));
  const classroomId =
    room.success && (await tx.get(db.collection("classrooms").doc(room.data))).get("active") === true
      ? room.data
      : null;
  for (const subjectId of addedHistory) {
    // Keep new IDs disjoint from legacy concatenation keys; lookup still uses the stored pair.
    const key =
      "history_" +
      createHash("sha256")
        .update(JSON.stringify([cohortId, subjectId]))
        .digest("hex");
    tx.create(history.doc(key), {
      id: key,
      cohortGroupId: cohortId,
      subjectId,
      quarter: cohort.currentQuarter,
      groupId: previous.id,
    });
  }
  const group = {
    id: groupId,
    cycleId: job.cycleId,
    careerId: cohort.careerId,
    cohortGroupId: cohortId,
    quarter: nextQuarter,
    modality: cohort.modality,
    shift: cohort.shift,
    name: cohort.name.slice(0, 116) + " Q" + nextQuarter,
    classroomId,
    status: "draft",
  };
  tx.create(generated.ref, group);
  for (const subject of next) {
    const key = groupId + "__" + subject.id;
    tx.create(db.collection("groupSubjects").doc(key), {
      id: key,
      groupId,
      subjectId: subject.id,
      subjectCode: subject.get("code"),
      plannedHoursHundredths: subject.get("defaultHoursHundredths"),
      status: "active",
    });
  }
  tx.update(cohortDoc.ref, { currentQuarter: nextQuarter });
  audit("cohort.advance", { currentQuarter: nextQuarter, groupId });
  return { status: "created", groupId };
}

export async function advanceAcademicCycle(actor: Actor, raw: unknown) {
  if (!canManageUsersAndAdminCatalogs(actor).ok)
    return failure(403, "forbidden", "Solo administración puede avanzar las cohortes.");
  const parsed = cycleRequest.safeParse(raw);
  if (!parsed.success) return failure(400, "invalid-cycle", "Selecciona un ciclo válido.");
  const db = getAdminFirestore(),
    cycleId = parsed.data.cycleId;
  const ref = db.collection("cycleActivationJobs").doc(cycleId);
  const cohorts = db.collection("cohorts"),
    outcomes = ref.collection("outcomes");
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await db.runTransaction(
        async (tx) => {
    const [jobRow, lock, cycle] = await tx.getAll(
      ref,
      db.collection("systemLocks").doc("activeAcademicCycle"),
      db.collection("academicCycles").doc(cycleId),
    );
    if (!jobRow.exists) return failure(404, "job-not-found", "No hay un avance registrado para el ciclo.");
    const job = jobRecord.safeParse(jobRow.data());
    if (!job.success || job.data.cycleId !== cycleId)
      return failure(409, "invalid-job", "No se pudo verificar el avance guardado.");
    if (job.data.status === "completed") return success(job.data);
    if (lock.get("cycleId") !== cycleId || cycle.get("status") !== "active" || cycle.get("active") !== true)
      return failure(409, "cycle-not-active", "Solo se puede reanudar el avance del ciclo activo.");

    const data = job.data;
    let target: DocumentSnapshot;
    if (!data.scanComplete) {
      const query = cohorts.where("status", "==", "active").orderBy(byId);
      const batch = await tx.get((data.cursor ? query.startAfter(data.cursor) : query).limit(1));
      if (batch.empty) {
        const next = {
          ...data,
          scanComplete: true,
          status: data.counts.pending ? ("pending" as const) : ("completed" as const),
        };
        tx.update(ref, next);
        return success(next);
      }
      target = batch.docs[0];
    } else {
      const query = outcomes.where("status", "==", "pending").orderBy(byId);
      let rows = await tx.get((data.retryCursor ? query.startAfter(data.retryCursor) : query).limit(1));
      if (rows.empty && data.retryCursor) rows = await tx.get(query.limit(1));
      if (rows.empty || !data.counts.pending)
        return failure(409, "pending-count-mismatch", "No se pudo verificar el avance pendiente.");
      target = await tx.get(cohorts.doc(rows.docs[0].id));
    }

    const outcome = await advanceOne(tx, db, actor, data, target);
    const next = { ...data, counts: { ...data.counts } };
    if (data.scanComplete) {
      next.retryCursor = target.id;
      next.counts.pending--;
    } else next.cursor = target.id;
    next.counts[outcome.status]++;
    if (next.scanComplete && !next.counts.pending) next.status = "completed";
    tx.set(outcomes.doc(target.id), outcome);
    tx.update(ref, next);
    return success(next, { ...outcome, cohortId: target.id });
        },
        { maxAttempts: 8 },
      );
    } catch (err: unknown) {
      if (isFirestoreContentionError(err)) {
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
          continue;
        }
        return failure(409, "conflict-contention", "El avance del ciclo está procesando otra solicitud.");
      }
      throw err;
    }
  }
  return failure(409, "conflict-contention", "El avance del ciclo está procesando otra solicitud.");
}

export async function readCycleAdvancement(actor: Actor, cycleId: string) {
  if (!canManageUsersAndAdminCatalogs(actor).ok || !id.safeParse(cycleId).success) return null;
  const row = await getAdminFirestore().collection("cycleActivationJobs").doc(cycleId).get();
  const job = jobRecord.safeParse(row.data());
  if (!job.success || job.data.cycleId !== cycleId) return null;
  const { status, scanComplete, counts } = job.data;
  return { status, scanComplete, counts };
}
