import "server-only";

import type { Firestore, Transaction } from "firebase-admin/firestore";
import { z } from "zod";
import { isValidIsoCalendarDate } from "@/domain/schedules/schedule-catalog";

export const scheduleId = z.string().regex(/^[a-z\d][a-z\d_-]{0,119}$/i);
export const scheduleName = z.string().trim().min(1).max(300);
export const scheduleSlot = z
  .object({
    subjectId: scheduleId,
    subjectCode: scheduleName,
    teacherName: scheduleName,
    classroomId: scheduleId.nullable(),
    dayOfWeek: z.number().int().min(1).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
    module: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    moduleDates: z.array(z.string().refine(isValidIsoCalendarDate)).max(366),
  })
  .refine((row) => row.startMinute < row.endMinute);

export async function projectScheduleRows<T extends z.infer<typeof scheduleSlot>>(
  tx: Transaction,
  db: Firestore,
  careerId: string,
  matches: T[],
) {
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
      const title = subject?.get("careerId") === careerId ? scheduleName.safeParse(subject.get("name")) : null;
      const room = classroomId ? scheduleName.safeParse(classrooms.get(classroomId)?.get("name")) : null;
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
  return rows;
}
