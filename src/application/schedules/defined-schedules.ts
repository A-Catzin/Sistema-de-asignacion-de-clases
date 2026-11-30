import "server-only";

import { FieldPath } from "firebase-admin/firestore";
import { z } from "zod";
import { canReadGroupSchedule, assertActiveActor, type ActorScope } from "@/domain/auth/authorization-policy";
import {
  scheduleId as id,
  scheduleName as name,
  scheduleSlot as slot,
  projectScheduleRows,
} from "./schedule-projection";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";

const defined = z.enum(["final", "archived"]);
const groupRecord = z.object({ careerId: id, name, status: defined });
const groupSummary = groupRecord.omit({ careerId: true });
const filters = z
  .object({
    groupId: id.optional(),
    cursor: id.optional(),
    day: z
      .string()
      .regex(/^[1-6]$/)
      .transform(Number)
      .optional(),
  })
  .strict()
  .refine((input) => (input.groupId ? !input.cursor : input.day === undefined));
const size = 25;
const failure = (status: number, reason: string, error: string) => ({
  status,
  body: { ok: false as const, reason, error },
});
const ok = <T extends object>(data: T) => ({ status: 200, body: { ok: true as const, ...data } });

export async function readDefinedSchedules(actor: ActorScope, query: unknown) {
  if (!assertActiveActor(actor).ok) return failure(403, "forbidden", "Necesitas una cuenta activa.");
  const filter = filters.safeParse(query);
  if (!filter.success) return failure(400, "invalid-schedule-filter", "Revisa los filtros del horario.");
  const db = getAdminFirestore(),
    groups = db.collection("groups");
  const { groupId, cursor, day } = filter.data;
  if (!groupId) {
    const query = groups.where("status", "in", defined.options).orderBy(FieldPath.documentId());
    const page = await (cursor ? query.startAfter(cursor) : query).limit(size + 1).get();
    const items = page.docs.slice(0, size);
    const entries = items.flatMap((row) => {
      const group = groupSummary.safeParse(row.data());
      return group.success ? [{ id: row.id, ...group.data }] : [];
    });
    return ok({ groups: entries, nextCursor: page.size > size ? items[items.length - 1].id : null });
  }

  return db.runTransaction(
    async (tx) => {
      const group = groupRecord.safeParse((await tx.get(groups.doc(groupId))).data());
      if (!group.success || !canReadGroupSchedule(actor, group.data).ok) {
        return failure(404, "schedule-not-found", "No hay un horario definido para ese grupo.");
      }
      const snapshot = await tx.get(
        db.collection("assignments").where("groupId", "==", groupId).where("status", "==", "active").limit(501),
      );
      const slots = z.array(slot).safeParse(snapshot.docs.map((doc) => doc.data()));
      if (snapshot.size > 500 || !slots.success)
        return failure(409, "invalid-schedule-record", "No se pudo verificar el horario definido.");

      const matches = slots.data.filter((row) => day === undefined || row.dayOfWeek === day);
      const rows = await projectScheduleRows(tx, db, group.data.careerId, matches);
      return ok({ group: { id: groupId, name: group.data.name, status: group.data.status }, rows });
    },
    { readOnly: true },
  );
}
