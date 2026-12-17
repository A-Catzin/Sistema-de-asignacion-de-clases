import "server-only";

import { randomUUID } from "node:crypto";
import type { Transaction } from "firebase-admin/firestore";
import { z } from "zod";
import { buildAuditRecord, type AuditEventType } from "@/domain/audit/audit-catalog";
import { canAccessCohort, validateModalityShift, type ActorScope } from "@/domain/auth/authorization-policy";
import { queueAuditEventInTransaction } from "@/infrastructure/audit/audit-store";
import { isAdminRole } from "@/lib/auth/session-policy";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { isFirestoreContentionError, runTransactionWithEmulatorRetry } from "@/infrastructure/firebase/query-utils";

const id = z.string().regex(/^[a-z\d][a-z\d_-]{0,119}$/i);
const quarter = z.number().int().min(1).max(12);
const creation = z.object({
  careerId: id,
  name: z.string().trim().min(2).max(120),
  currentQuarter: quarter,
  modality: z.enum(["escolarizado", "modular", "virtual_modular", "maestrias", "sabatino"]),
  shift: z.enum(["matutino", "vespertino"]),
});
const stored = creation.extend({
  id,
  status: z.enum(["active", "completed", "archived"]),
  initialGroupId: id.nullable().default(null),
});
const historyRow = z
  .object({ id, cohortGroupId: id, subjectId: id, quarter, groupId: id.nullable() })
  .extend({ id: z.string().max(242) });
const commands = z.discriminatedUnion("action", [
  creation.extend({ action: z.literal("create") }).strict(),
  z.object({ action: z.literal("transition"), cohortId: id, status: z.enum(["completed", "archived"]) }).strict(),
  z.object({ action: z.literal("replace-manual-history"), cohortId: id, subjectIds: z.array(id).max(200) }).strict(),
]);
type Actor = NonNullable<ActorScope>;
const failure = (status: number, error: string) => ({ status, body: { ok: false as const, error } });
const forbidden = () => failure(403, "No tienes permiso para esta operación de cohortes.");
const success = <T extends object>(status: number, data: T) => ({ status, body: { ok: true as const, ...data } });

function audit(
  tx: Transaction,
  actor: Actor,
  eventType: AuditEventType,
  cohortId: string,
  correlationId: string,
  before: Record<string, unknown> | null,
  after: Record<string, unknown>,
) {
  queueAuditEventInTransaction(
    tx,
    buildAuditRecord({
      id: randomUUID(),
      correlationId,
      actorUid: actor.uid,
      actorRole: actor.role,
      entityId: cohortId,
      entityType: "cohort",
      eventType,
      before,
      after,
    }),
  );
}

const loadHistory = (tx: Transaction, cohortId: string) =>
  tx.get(getAdminFirestore().collection("cohortSubjectHistory").where("cohortGroupId", "==", cohortId).limit(201));

export async function readCohort(actor: Actor, raw: unknown) {
  const key = id.safeParse(raw);
  if (!key.success) return failure(400, "Selecciona una cohorte válida.");
  const db = getAdminFirestore();
  return db.runTransaction(
    async (tx) => {
      const cohort = stored.safeParse((await tx.get(db.collection("cohorts").doc(key.data))).data());
      if (!cohort.success) return failure(404, "Cohorte no disponible.");
      if (!canAccessCohort(actor, "read", cohort.data.careerId).ok) return forbidden();
      const history = await loadHistory(tx, key.data);
      if (history.size > 200) return failure(409, "El historial excede el límite de esta operación.");
      const entries = z.array(historyRow).safeParse(history.docs.map((doc) => ({ ...doc.data(), id: doc.id })));
      if (!entries.success) return failure(409, "No se pudo leer el historial.");
      return success(200, { cohort: cohort.data, history: entries.data });
    },
    { readOnly: true },
  );
}

export async function mutateCohort(actor: Actor, raw: unknown) {
  const parsed = commands.safeParse(raw);
  if (!parsed.success) return failure(400, "Revisa los datos de la cohorte.");
  const input = parsed.data;
  const db = getAdminFirestore(),
    collection = db.collection("cohorts"),
    correlationId = randomUUID();
  try {
    if (input.action === "create") {
      const { careerId, modality, shift, name, currentQuarter } = input;
      if (!canAccessCohort(actor, "create", careerId).ok) return forbidden();
      if (!validateModalityShift(modality, shift)) return failure(409, "El turno no es compatible con la modalidad.");
      const ref = collection.doc();
      const cohort = {
        id: ref.id,
        careerId,
        modality,
        shift,
        name,
        currentQuarter,
        status: "active",
        initialGroupId: null,
      };
      return await runTransactionWithEmulatorRetry(db, async (tx) => {
        if ((await tx.get(db.collection("careers").doc(careerId))).get("active") !== true)
          return failure(409, "Selecciona una carrera activa.");
        tx.create(ref, cohort);
        audit(tx, actor, "cohort.create", ref.id, correlationId, null, cohort);
        return success(201, { cohort });
      });
    }

    const ref = collection.doc(input.cohortId);
    return await runTransactionWithEmulatorRetry(db, async (tx) => {
    const result = stored.safeParse((await tx.get(ref)).data());
    if (!result.success) return failure(404, "Cohorte no disponible.");
    const cohort = result.data;
    if (input.action === "transition") {
      if (!canAccessCohort(actor, "complete-or-archive", cohort.careerId).ok) return forbidden();
      if (cohort.status === "archived" || (input.status === "completed" && cohort.status !== "active"))
        return failure(409, "Ese cambio de estado no está disponible.");
      const next = { ...cohort, status: input.status };
      tx.update(ref, { status: input.status });
      audit(
        tx,
        actor,
        input.status === "completed" ? "cohort.complete" : "cohort.archive",
        ref.id,
        correlationId,
        cohort,
        next,
      );
      return success(200, { cohort: next });
    }
    if (!canAccessCohort(actor, "read", cohort.careerId).ok || (cohort.status !== "active" && !isAdminRole(actor.role)))
      return forbidden();

    const history = await loadHistory(tx, ref.id);
    const parsedRows = z.array(historyRow).safeParse(history.docs.map((doc) => ({ ...doc.data(), id: doc.id })));
    if (
      history.size > 200 ||
      !parsedRows.success ||
      new Set(parsedRows.data.map((row) => row.subjectId)).size !== history.size
    )
      return failure(409, "No se pudo verificar el conjunto de registros del historial.");
    const desired = new Set(input.subjectIds);
    const existing = new Map(parsedRows.data.map((row) => [row.subjectId, row]));
    const desiredRefs = [...desired].map((key) => db.collection("subjects").doc(key));
    const subjects = desiredRefs.length ? await tx.getAll(...desiredRefs) : [];
    const newRows = [];
    for (const subject of subjects) {
      const subjectQuarter = quarter.safeParse(subject.get("quarter"));
      if (
        subject.get("careerId") !== cohort.careerId ||
        !subjectQuarter.success ||
        subjectQuarter.data >= cohort.currentQuarter
      )
        return failure(409, "Solo se pueden registrar materias de cuatrimestres anteriores de la misma carrera.");
      if (!existing.has(subject.id))
        newRows.push({
          id: ref.id + "__" + subject.id,
          subjectId: subject.id,
          cohortGroupId: ref.id,
          quarter: subjectQuarter.data,
          groupId: null,
        });
    }
    if (newRows.length) {
      const newSubjects = new Set(newRows.map((row) => row.subjectId));
      const groups = await tx.get(db.collection("groups").where("cohortGroupId", "==", ref.id).limit(51));
      if (groups.size > 50) return failure(409, "No se pudieron verificar los grupos de la cohorte.");
      for (const group of groups.docs) {
        if (!["draft", "review", "final"].includes(group.get("status"))) continue;
        const members = await tx.get(
          db.collection("groupSubjects").where("groupId", "==", group.id).where("status", "==", "active").limit(51),
        );
        if (members.size > 50 || members.docs.some((member) => newSubjects.has(member.get("subjectId"))))
          return failure(409, "No se puede registrar una materia que sigue activa en un grupo de la cohorte.");
      }
    }
    const before = parsedRows.data.filter((row) => row.groupId === null);
    const removed = before.filter((row) => !desired.has(row.subjectId));
    if (history.size - removed.length + newRows.length > 200)
      return failure(409, "El historial admite hasta 200 materias.");
    const after = [...before.filter((row) => desired.has(row.subjectId)), ...newRows];
    if (!removed.length && !newRows.length) return success(200, { manualCount: after.length });
    const rows = db.collection("cohortSubjectHistory");
    for (const row of removed) tx.delete(rows.doc(row.id));
    for (const row of newRows) tx.create(rows.doc(row.id), row);
    tx.update(ref, { historyRevision: correlationId });
    audit(
      tx,
      actor,
      "cohort.history.manual_change",
      ref.id,
      correlationId,
      { subjectIds: before.map((row) => row.subjectId).sort() },
      { subjectIds: after.map((row) => row.subjectId).sort() },
    );
      return success(200, { manualCount: after.length });
    });
  } catch (err: unknown) {
    if (isFirestoreContentionError(err)) {
      return failure(409, "Conflicto de concurrencia en cohortes. Intenta de nuevo.");
    }
    throw err;
  }
}


export async function listCohortsForCareer(actor: Actor, careerId: string) {
  if (!id.safeParse(careerId).success || !canAccessCohort(actor, "read", careerId).ok) return [];
  const rows = await getAdminFirestore().collection("cohorts").where("careerId", "==", careerId).get();
  return rows.docs.flatMap(doc => {
    const value = stored.safeParse({ ...doc.data(), id: doc.id });
    return value.success ? [value.data] : [];
  }).sort((a, b) => a.name.localeCompare(b.name, "es"));
}
