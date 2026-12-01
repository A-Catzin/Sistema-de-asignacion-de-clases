import "server-only";
import { randomUUID } from "node:crypto";
import type { DocumentData } from "firebase-admin/firestore";
import { z } from "zod";
import { isTeacherCompatibleWithRequirements } from "@/domain/academic/academic-offer";
import { canMutateAssignment, canReadCareer, type ActorScope } from "@/domain/auth/authorization-policy";
import { buildAuditRecord } from "@/domain/audit/audit-catalog";
import {
  blocksConflictInTemplate,
  isValidModuleForModality,
  resolveEffectiveModuleDates,
  validateBlockSelectionForGroup,
} from "@/domain/schedules/schedule-catalog";
import { queueAuditEventInTransaction } from "@/infrastructure/audit/audit-store";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";

const id = z.string().regex(/^[a-z\d][a-z\d_-]{0,119}$/i);
const hours = z.number().int().min(1).max(9900);
const base = z.object({ groupId: id });
const fields = base.extend({
  subjectId: id,
  teacherId: id,
  scheduleBlockId: id,
  assignedHoursHundredths: hours,
  classroomId: id.nullable().default(null),
  specialDates: z.array(z.string().max(10)).max(366).default([]),
});
const command = z.discriminatedUnion("action", [
  fields.extend({ action: z.literal("create") }).strict(),
  fields.extend({ action: z.literal("update"), assignmentId: id }).strict(),
  base.extend({ action: z.literal("cancel"), assignmentId: id }).strict(),
]);
const mode = z.enum(["sabatino", "escolarizado", "modular", "virtual_modular", "maestrias"]);
const common = z.object({ modality: mode, shift: z.enum(["matutino", "vespertino"]) });
const liveGroup = common.extend({
  careerId: id,
  cycleId: id,
  classroomId: id.nullable(),
  status: z.enum(["draft", "review", "final", "archived"]),
});
const slot = z
  .object({
    dayOfWeek: z.number().int().min(1).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
    module: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  })
  .refine((s) => s.startMinute < s.endMinute);
const blockData = common.extend({
  active: z.boolean(),
  templateId: id,
  isCustom: z.boolean(),
  createdByUid: id.nullable().default(null),
});
type Actor = NonNullable<ActorScope>;
const fail = (status: number, error: string) => ({ status, body: { ok: false as const, error } });
const denied = () => fail(403, "Sin permiso para modificar asignaciones de este grupo o docente.");

export async function mutateAssignment(actor: Actor, raw: unknown) {
  const parsed = command.safeParse(raw);
  if (!parsed.success)
    return fail(400, "Revisa los campos de la asignación. Las horas deben ser positivas y no superar 99.");
  const input = parsed.data,
    db = getAdminFirestore();
  const ref =
    input.action === "create"
      ? db.collection("assignments").doc()
      : db.collection("assignments").doc(input.assignmentId);
  const groupRef = db.collection("groups").doc(input.groupId);
  const correlationId = randomUUID();
  try {
    return await db.runTransaction(async (tx) => {
    const read = async (collection: string, key: string) => (await tx.get(db.collection(collection).doc(key))).data();
    const group = liveGroup.safeParse((await tx.get(groupRef)).data());
    if (!group.success) return fail(404, "Grupo no disponible.");
    const g = group.data;
    if (
      !canMutateAssignment(actor, input.action === "create" ? "add" : input.action === "update" ? "edit" : "cancel", {
        careerId: g.careerId,
        groupStatus: g.status,
        teacherId: input.action === "cancel" ? undefined : input.teacherId,
      }).ok
    )
      return denied();
    const previous = input.action === "create" ? null : await read("assignments", ref.id);
    if (input.action !== "create" && (!previous || previous.groupId !== input.groupId))
      return fail(404, "No se encontró esa asignación en el grupo.");
    if (previous && actor.role === "coordinator" && !actor.teacherIds.includes(previous.teacherId)) return denied();
    if (previous && previous.status !== "active") return fail(409, "La asignación ya no está activa.");

    // Revision-only guards serialize old and new resources. Occupancy always comes from active rows,
    // so AC26 cancellations in the group deletion transaction cannot leave stale reservations.
    const guards = new Set<string>(["group_" + input.groupId]);
    const reserve = (teacher: string, room: string | null) => {
      guards.add("teacher_" + teacher);
      if (room) guards.add("classroom_" + room);
    };
    if (previous) reserve(previous.teacherId, previous.classroomId);
    const now = new Date().toISOString();
    let next: DocumentData;
    let maxHours = 0;
    if (input.action === "cancel") {
      next = { ...previous, status: "cancelled", cancelledAtIso: now, updatedAtIso: now, updatedByUid: actor.uid };
    } else {
      const memberId = input.groupId + "__" + input.subjectId;
      const room = input.classroomId ?? g.classroomId;
      const [teacher, member, subject, career, block, cycle, classroom] = await Promise.all([
        read("teachers", input.teacherId),
        read("groupSubjects", memberId),
        read("subjects", input.subjectId),
        read("careers", g.careerId),
        read("scheduleBlocks", input.scheduleBlockId),
        read("academicCycles", g.cycleId),
        room ? read("classrooms", room) : null,
      ]);
      const selected = blockData.safeParse(block),
        interval = slot.safeParse(block);
      if (!selected.success || !interval.success || !isValidModuleForModality(g.modality, interval.data.module))
        return fail(409, "Bloque inválido para el grupo.");
      if (
        !cycle ||
        teacher?.active !== true ||
        typeof teacher.name !== "string" ||
        typeof subject?.code !== "string" ||
        !Number.isSafeInteger(teacher.maxHoursHundredths) ||
        member?.status !== "active" ||
        member.groupId !== input.groupId ||
        member.subjectId !== input.subjectId ||
        subject?.active !== true ||
        subject.careerId !== g.careerId ||
        career?.active !== true ||
        (room && classroom?.active !== true)
      ) {
        return fail(409, "La carrera, la materia, el docente o el aula no están disponibles.");
      }
      maxHours = teacher.maxHoursHundredths;
      const template = common
        .extend({ active: z.boolean() })
        .safeParse(await read("scheduleTemplates", selected.data.templateId));
      if (
        !template.success ||
        template.data.modality !== g.modality ||
        template.data.shift !== g.shift ||
        !validateBlockSelectionForGroup({ actor, template: template.data, block: selected.data, group: g }).ok
      )
        return fail(403, "Bloque inactivo, ajeno o incompatible con el turno y la modalidad.");
      const related = (collection: string, field: string, key: string) =>
        tx.get(db.collection(collection).where(field, "==", key));
      const [required, available] = await Promise.all([
        related("subjectRequirements", "subjectId", input.subjectId),
        related("teacherAvailableProfiles", "teacherId", input.teacherId),
      ]);
      if (
        !isTeacherCompatibleWithRequirements({
          teacherProfileCodes: available.docs.map((d) => d.get("profileCode")),
          subjectRequiredProfileCodes: required.docs.map((d) => d.get("profileCode")),
          groupSubjectRequiredProfileCode: member.requiredProfileCode,
        })
      ) {
        return fail(409, "El docente no cumple el perfil requerido para la materia.");
      }
      if (!interval.data.module && input.specialDates.length)
        return fail(400, "Las fechas especiales solo aplican a módulos 1 y 2.");
      let dates;
      try {
        dates = resolveEffectiveModuleDates({
          module: interval.data.module,
          specialCaseDatesOverride: input.specialDates,
          cycleModuleDates: { module1Dates: cycle.module1Dates ?? [], module2Dates: cycle.module2Dates ?? [] },
        });
      } catch {
        return fail(400, "Las fechas del módulo no son válidas.");
      }
      reserve(input.teacherId, room);
      next = {
        id: ref.id,
        groupId: input.groupId,
        careerId: g.careerId,
        cycleId: g.cycleId,
        groupSubjectId: memberId,
        subjectId: input.subjectId,
        teacherId: input.teacherId,
        teacherName: teacher.name,
        subjectCode: member.subjectCode ?? subject.code,
        scheduleBlockId: input.scheduleBlockId,
        classroomId: room,
        explicitClassroomId: input.classroomId,
        assignedHoursHundredths: input.assignedHoursHundredths,
        ...interval.data,
        moduleDates: dates.dates,
        moduleDateSource: dates.source,
        status: "active",
        createdAtIso: previous?.createdAtIso ?? now,
        createdByUid: previous?.createdByUid ?? actor.uid,
        updatedAtIso: now,
        updatedByUid: actor.uid,
      };
    }
    const locks = [...guards].sort().map((key) => db.collection("consistencyGuards").doc(key));
    await tx.getAll(...locks);
    let overlappingModuleDates = false;
    if (input.action !== "cancel") {
      const active = db.collection("assignments").where("status", "==", "active");
      const snapshots = await Promise.all([
        tx.get(active.where("teacherId", "==", next.teacherId)),
        tx.get(active.where("groupId", "==", next.groupId)),
        ...(next.classroomId ? [tx.get(active.where("classroomId", "==", next.classroomId))] : []),
      ]);
      let total = next.assignedHoursHundredths;
      const candidateSlot = slot.parse(next);
      const candidateDates = new Set<string>(next.moduleDates);
      const peers = new Map(snapshots.flatMap((s) => s.docs).map((d) => [d.id, d.data()]));
      for (const [key, row] of peers) {
        if (key === ref.id) continue;
        if (row.groupSubjectId === next.groupSubjectId && row.scheduleBlockId === next.scheduleBlockId)
          return fail(409, "La materia ya ocupa ese bloque.");
        const other = slot.safeParse(row);
        if (!other.success || !hours.safeParse(row.assignedHoursHundredths).success)
          return fail(409, "Hay una asignación activa que no se pudo validar.");
        if (blocksConflictInTemplate(other.data, candidateSlot))
          return fail(409, "Hay un cruce de docente, grupo o aula en ese horario.");
        if (
          candidateSlot.module > 0 &&
          other.data.module > 0 &&
          candidateSlot.module !== other.data.module &&
          blocksConflictInTemplate({ ...other.data, module: candidateSlot.module }, candidateSlot) &&
          Array.isArray(row.moduleDates) &&
          row.moduleDates.some((date) => candidateDates.has(date))
        ) {
          overlappingModuleDates = true;
        }
        if (row.teacherId === next.teacherId) total += row.assignedHoursHundredths;
      }
      if (total > maxHours) return fail(409, "Las horas superan el máximo del docente.");
    }
    for (const lock of locks) tx.set(lock, { revision: correlationId });
    if (input.action === "create") tx.create(ref, next);
    else tx.set(ref, next);
    queueAuditEventInTransaction(
      tx,
      buildAuditRecord({
        id: randomUUID(),
        correlationId,
        actorUid: actor.uid,
        actorRole: actor.role,
        entityType: "assignment",
        entityId: ref.id,
        eventType:
          input.action === "create"
            ? "assignment.create"
            : input.action === "update"
              ? "assignment.update"
              : "assignment.cancel",
        before: previous ?? null,
        after: next,
      }),
    );
    return {
      status: input.action === "create" ? 201 : 200,
      body: {
        ok: true as const,
        assignment: next,
        ...(overlappingModuleDates && {
          warning: "Asignación guardada. Hay un cruce de horario entre módulos en una fecha común.",
        }),
      },
    };
  }, { maxAttempts: 8 });
  } catch (err: unknown) {
    const code = (err as { code?: unknown })?.code;
    const msg = err instanceof Error ? err.message : String(err);
    if (
      code === 10 ||
      code === 4 ||
      /ABORTED|DEADLINE_EXCEEDED|contention|max attempts|lock timeout/i.test(msg)
    ) {
      return fail(409, "Conflicto de concurrencia al guardar la asignación. Intenta de nuevo.");
    }
    throw err;
  }
}

export async function listGroupAssignments(actor: Actor, groupId: string) {
  const db = getAdminFirestore();
  const group = (await db.collection("groups").doc(groupId).get()).data();
  if (!group || !canReadCareer(actor, group.careerId).ok) return [];
  const snapshot = await db.collection("assignments").where("groupId", "==", groupId).get();
  return snapshot.docs
    .map((d) => ({ ...d.data(), id: d.id }) as DocumentData)
    .sort((a, b) => String(a.createdAtIso).localeCompare(String(b.createdAtIso)));
}
