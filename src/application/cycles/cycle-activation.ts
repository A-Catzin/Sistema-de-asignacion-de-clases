import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { buildAuditRecord } from "@/domain/audit/audit-catalog";
import { canManageUsersAndAdminCatalogs, type ActorScope } from "@/domain/auth/authorization-policy";
import { queueAuditEventInTransaction } from "@/infrastructure/audit/audit-store";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { isFirestoreContentionError } from "@/infrastructure/firebase/query-utils";

const id = z.string().regex(/^[a-z\d][a-z\d_-]{0,119}$/i);
const request = z.object({ cycleId: id }).strict();
export const trackedJob = z.object({
  cycleId: id,
  previousCycleId: id.nullable(),
  status: z.enum(["pending", "completed"]),
  startedAtIso: z.string(),
  startedByUid: z.string(),
  correlationId: z.string(),
});
const failure = (status: number, reason: string, error: string) => ({
  status,
  body: { ok: false as const, reason, error },
});
const conflict = () => failure(409, "cycle-state-inconsistent", "El ciclo activo y su referencia no coinciden.");
const success = (status: number, job: z.infer<typeof trackedJob>) => ({ status, body: { ok: true as const, job } });

export async function activateAcademicCycle(actor: NonNullable<ActorScope>, raw: unknown) {
  if (!canManageUsersAndAdminCatalogs(actor).ok)
    return failure(403, "forbidden", "Solo administración puede activar un ciclo.");
  const input = request.safeParse(raw);
  if (!input.success) return failure(400, "invalid-cycle", "Selecciona un ciclo válido.");

  const db = getAdminFirestore();
  const cycles = db.collection("academicCycles");
  const jobs = db.collection("cycleActivationJobs");
  const target = cycles.doc(input.data.cycleId);
  const jobRef = jobs.doc(target.id);
  const lock = db.collection("systemLocks").doc("activeAcademicCycle");
  const correlationId = randomUUID();
  const startedAtIso = new Date().toISOString();

  try {
    return await db.runTransaction(async (tx) => {
    const [lockRow, targetRow, jobRow, actives, flags] = await Promise.all([
      tx.get(lock),
      tx.get(target),
      tx.get(jobRef),
      tx.get(cycles.where("status", "==", "active").limit(2)),
      tx.get(cycles.where("active", "==", true).limit(2)),
    ]);
    if (!targetRow.exists) return failure(404, "cycle-not-found", "El ciclo no está disponible.");
    if (actives.size > 1 || flags.size !== actives.size || flags.docs[0]?.id !== actives.docs[0]?.id) return conflict();
    const previous = actives.docs[0] ?? null;
    if (lockRow.exists !== Boolean(previous) || (previous && lockRow.get("cycleId") !== previous.id)) return conflict();

    const targetState = targetRow.get("status");
    if (targetState === "active" && target.id === previous?.id) {
      const job = trackedJob.safeParse(jobRow.data());
      if (job.success && job.data.cycleId === target.id) return success(200, job.data);
      if (!jobRow.exists)
        return failure(409, "cycle-already-active", "El ciclo ya está activo y no tiene un avance pendiente.");
      return conflict();
    }
    if (targetState !== "draft" || targetRow.get("active") !== false)
      return failure(409, "cycle-not-activatable", "Solo se puede activar un ciclo en borrador.");
    if (jobRow.exists) return conflict();

    if (previous) {
      const previousJob = await tx.get(jobs.doc(previous.id));
      if (previousJob.exists) {
        const job = trackedJob.safeParse(previousJob.data());
        if (!job.success || job.data.cycleId !== previous.id) return conflict();
        if (job.data.status === "pending")
          return failure(409, "cycle-advancement-pending", "Reanuda el avance del ciclo activo antes de activar otro.");
      }
    }

    const job = {
      cycleId: target.id,
      previousCycleId: previous?.id ?? null,
      status: "pending" as const,
      startedAtIso,
      startedByUid: actor.uid,
      correlationId,
    };
    if (previous) tx.update(previous.ref, { status: "finalized", active: false });
    tx.update(target, { status: "active", active: true });
    // Reuse the same pointer as create-cycle so both operations agree on the active cycle.
    tx.set(lock, { cycleId: target.id });
    tx.create(jobRef, job);
    queueAuditEventInTransaction(
      tx,
      buildAuditRecord({
        id: "cycle-activate_" + target.id,
        correlationId,
        actorUid: actor.uid,
        actorRole: actor.role,
        entityType: "academic_cycle",
        entityId: target.id,
        eventType: "cycle.activate",
        before: { previousActiveCycleId: previous?.id ?? null, targetCycle: { status: "draft", active: false } },
        after: { activeCycleId: target.id, targetCycle: { status: "active", active: true } },
      }),
    );
    return success(201, job);
  }, { maxAttempts: 8 });
  } catch (err: unknown) {
    if (isFirestoreContentionError(err)) {
      return conflict();
    }
    throw err;
  }
}
