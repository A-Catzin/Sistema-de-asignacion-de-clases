import "server-only";

import { FieldPath, type Firestore, type Transaction } from "firebase-admin/firestore";
import { z } from "zod";
import { canReadGroupSchedule, assertActiveActor, type ActorScope } from "@/domain/auth/authorization-policy";
import { isValidIsoCalendarDate } from "@/domain/schedules/schedule-catalog";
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
const modalitySchema = z.enum(["escolarizado", "modular", "sabatino", "virtual_modular", "maestrias"]);
const shiftSchema = z.enum(["matutino", "vespertino"]);
const dateListSchema = z.array(z.string().refine(isValidIsoCalendarDate)).max(366);

export type ScheduleMeta = {
  careerName: string | null;
  cycleName: string | null;
  quarter: number | null;
  modality: z.infer<typeof modalitySchema> | null;
  shift: z.infer<typeof shiftSchema> | null;
  classroomName: string | null;
  module1Dates: string[];
  module2Dates: string[];
};

const optionalGroupMeta = z.object({
  quarter: z.number().int().min(1).max(20).optional(),
  modality: modalitySchema.optional(),
  shift: shiftSchema.optional(),
  classroomId: id.nullable().optional(),
  cycleId: id.optional(),
});

export async function resolveScheduleMeta(
  tx: Transaction,
  db: Firestore,
  careerId: string,
  rawGroup?: unknown,
): Promise<ScheduleMeta> {
  const parsed = rawGroup && typeof rawGroup === "object" ? optionalGroupMeta.safeParse(rawGroup) : null;
  const metaData = parsed?.success ? parsed.data : {};

  const [careerDoc, classroomDoc, cycleDoc] = await Promise.all([
    tx.get(db.collection("careers").doc(careerId)),
    metaData.classroomId ? tx.get(db.collection("classrooms").doc(metaData.classroomId)) : Promise.resolve(null),
    metaData.cycleId ? tx.get(db.collection("academicCycles").doc(metaData.cycleId)) : Promise.resolve(null),
  ]);

  const careerName = name.safeParse(careerDoc.get("name"));
  const classroomName = classroomDoc ? name.safeParse(classroomDoc.get("name")) : null;
  const cycleName = cycleDoc ? name.safeParse(cycleDoc.get("name")) : null;
  const module1Dates = cycleDoc ? dateListSchema.safeParse(cycleDoc.get("module1Dates")) : null;
  const module2Dates = cycleDoc ? dateListSchema.safeParse(cycleDoc.get("module2Dates")) : null;

  return {
    careerName: careerName.success ? careerName.data : null,
    cycleName: cycleName?.success ? cycleName.data : null,
    quarter: metaData.quarter ?? null,
    modality: metaData.modality ?? null,
    shift: metaData.shift ?? null,
    classroomName: classroomName?.success ? classroomName.data : null,
    module1Dates: module1Dates?.success ? module1Dates.data : [],
    module2Dates: module2Dates?.success ? module2Dates.data : [],
  };
}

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
      const rawGroup = (await tx.get(groups.doc(groupId))).data();
      const group = groupRecord.safeParse(rawGroup);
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
      const [rows, meta] = await Promise.all([
        projectScheduleRows(tx, db, group.data.careerId, matches),
        resolveScheduleMeta(tx, db, group.data.careerId, rawGroup),
      ]);
      return ok({ group: { id: groupId, name: group.data.name, status: group.data.status }, meta, rows });
    },
    { readOnly: true },
  );
}
