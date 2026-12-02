import "server-only";

import { z } from "zod";
import {
  canReadCareer,
  canReadGroupSchedule,
  canReadTeacher,
  type ActorScope,
} from "@/domain/auth/authorization-policy";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { resolveScheduleMeta } from "./defined-schedules";
import { projectScheduleRows, scheduleId, scheduleName, scheduleSlot } from "./schedule-projection";

const input = z
  .object({
    careerId: scheduleId,
    kind: z.enum(["group", "teacher", "classroom"]),
    resourceId: scheduleId,
    day: z
      .string()
      .regex(/^[1-6]$/)
      .transform(Number)
      .optional(),
  })
  .strict();
const record = z.object({
  name: scheduleName,
  careerId: scheduleId,
  status: z.enum(["draft", "review"]),
});
const field = { group: "groupId", teacher: "teacherId", classroom: "classroomId" } as const;
const failure = (status: number, reason: string, error: string) => ({
  status,
  body: { ok: false as const, reason, error },
});

export async function readWorkSchedules(actor: ActorScope, query: unknown) {
  const parsed = input.safeParse(query);
  if (!parsed.success) return failure(400, "invalid-schedule-filter", "Revisa los filtros del horario de trabajo.");
  const { careerId, kind, resourceId, day } = parsed.data;
  if (!canReadCareer(actor, careerId).ok || (kind === "teacher" && !canReadTeacher(actor, resourceId).ok))
    return failure(403, "forbidden-schedule-scope", "No tienes acceso a ese horario de trabajo.");

  const db = getAdminFirestore(),
    groups = db.collection("groups");
  return db.runTransaction(
    async (tx) => {
      const visibleGroup = (data: unknown) => {
        const group = record.safeParse(data);
        return group.success && group.data.careerId === careerId && canReadGroupSchedule(actor, group.data).ok
          ? group.data
          : null;
      };
      const selectedRaw = kind === "group" ? (await tx.get(groups.doc(resourceId))).data() : undefined;
      const selected = kind === "group" ? visibleGroup(selectedRaw) : null;
      if (kind === "group" && !selected)
        return failure(404, "working-group-not-found", "No hay un horario de trabajo para ese grupo en esta carrera.");

      let assignments = db
        .collection("assignments")
        .where("careerId", "==", careerId)
        .where(field[kind], "==", resourceId)
        .where("status", "==", "active");
      if (day !== undefined) assignments = assignments.where("dayOfWeek", "==", day);
      const matches = await tx.get(assignments.limit(501));
      if (matches.size > 500)
        return failure(
          409,
          "work-schedule-limit",
          "Hay demasiados resultados. Consulta un solo día o el horario de un grupo.",
        );

      const parents = new Map<string, NonNullable<ReturnType<typeof visibleGroup>>>();
      if (selected) parents.set(resourceId, selected);
      else {
        const ids = new Set(
          matches.docs.flatMap((doc) => {
            const result = scheduleId.safeParse(doc.get("groupId"));
            return result.success ? [result.data] : [];
          }),
        );
        if (ids.size) {
          const docs = await tx.getAll(...[...ids].map((key) => groups.doc(key)));
          for (const doc of docs) {
            const group = visibleGroup(doc.data());
            if (group) parents.set(doc.id, group);
          }
        }
      }
      const slots = [];
      for (const doc of matches.docs) {
        const groupId = doc.get("groupId");
        const group = parents.get(groupId);
        if (!group) continue;
        const slot = scheduleSlot.safeParse(doc.data());
        if (!slot.success)
          return failure(409, "invalid-work-schedule", "No se pudo verificar una asignación del horario.");
        slots.push({ ...slot.data, group: { id: groupId as string, name: group.name, status: group.status } });
      }
      const [rows, meta] = await Promise.all([
        projectScheduleRows(tx, db, careerId, slots),
        resolveScheduleMeta(tx, db, careerId, selectedRaw),
      ]);
      return {
        status: 200,
        body: {
          ok: true as const,
          ...(selected ? { group: { id: resourceId, name: selected.name, status: selected.status } } : {}),
          meta,
          rows,
        },
      };
    },
    { readOnly: true },
  );
}
