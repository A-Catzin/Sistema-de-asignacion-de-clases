import "server-only";

import { FieldPath } from "firebase-admin/firestore";
import { z } from "zod";
import { canReadGroupSchedule, assertActiveActor, type ActorScope } from "@/domain/auth/authorization-policy";
import { isValidIsoCalendarDate } from "@/domain/schedules/schedule-catalog";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";

const id = z.string().regex(/^[a-z\d][a-z\d_-]{0,119}$/i);
const name = z.string().trim().min(1).max(300);
const defined = z.enum(["final", "archived"]);
const groupRecord = z.object({ careerId: id, name, status: defined });
const groupSummary = groupRecord.omit({ careerId: true });
const slot = z
  .object({
    subjectId: id,
    subjectCode: name,
    teacherName: name,
    classroomId: id.nullable(),
    dayOfWeek: z.number().int().min(1).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
    module: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    moduleDates: z.array(z.string().refine(isValidIsoCalendarDate)).max(366),
  })
  .refine((row) => row.startMinute < row.endMinute);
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
      const byId = async (collection: string, ids: Iterable<string>) => {
        const refs = [...new Set(ids)].map((key) => db.collection(collection).doc(key));
        const docs = refs.length ? await tx.getAll(...refs) : [];
        return new Map(docs.map((doc) => [doc.id, doc]));
      };
      const [subjects, classrooms] = await Promise.all([
        byId(
          "subjects",
          matches.map((row) => row.subjectId),
        ),
        byId(
          "classrooms",
          matches.flatMap((row) => (row.classroomId ? [row.classroomId] : [])),
        ),
      ]);
      const rows = matches
        .map(({ subjectId, classroomId, ...row }) => {
          const subject = subjects.get(subjectId);
          const title = subject?.get("careerId") === group.data.careerId ? name.safeParse(subject.get("name")) : null;
          const room = classroomId ? name.safeParse(classrooms.get(classroomId)?.get("name")) : null;
          return {
            ...row,
            subjectName: title?.success ? title.data : row.subjectCode,
            classroomName: room?.success ? room.data : null,
          };
        })
        .sort(
          (a, b) =>
            a.dayOfWeek - b.dayOfWeek ||
            a.startMinute - b.startMinute ||
            a.module - b.module ||
            a.subjectCode.localeCompare(b.subjectCode),
        );
      return ok({ group: { id: groupId, name: group.data.name, status: group.data.status }, rows });
    },
    { readOnly: true },
  );
}
