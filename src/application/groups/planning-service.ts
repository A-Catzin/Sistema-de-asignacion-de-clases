import "server-only";

import { randomUUID } from "node:crypto";
import type { Transaction } from "firebase-admin/firestore";
import { z } from "zod";
import { isValidProfileCode, normalizeProfileCode } from "@/domain/academic/academic-offer";
import { buildAuditRecord, type AuditEventType } from "@/domain/audit/audit-catalog";
import {
  canManageUsersAndAdminCatalogs, canMutateGroup, canMutateGroupSubject, canReadCareer, validateModalityShift,
  type ActorScope, type GroupStatus
} from "@/domain/auth/authorization-policy";
import { checkGroupFinalization } from "@/domain/groups/group-finalization";
import { normalizeIsoDateList, validateCycleModuleSchedule } from "@/domain/schedules/schedule-catalog";
import { queueAuditEventInTransaction } from "@/infrastructure/audit/audit-store";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { isFirestoreContentionError, runTransactionWithEmulatorRetry } from "@/infrastructure/firebase/query-utils";

const documentId = z.string().regex(/^[a-z\d][a-z\d_-]{0,119}$/i);
const statuses = z.enum(["draft", "review", "final", "archived"]);
const name = z.string().trim().min(2).max(120);
const cycleInput = z.object({
  action: z.literal("create-cycle"), code: documentId, name,
  status: z.enum(["draft", "active"]).default("draft"),
  module1Dates: z.array(z.string().max(32)).max(366).default([]),
  module2Dates: z.array(z.string().max(32)).max(366).default([])
});
const groupInput = z.object({
  action: z.literal("create-group"), name, cycleId: documentId, careerId: documentId,
  cohortGroupId: documentId.nullable().optional(),
  quarter: z.number().int().min(1).max(12), classroomId: documentId.nullable().default(null),
  modality: z.enum(["escolarizado", "modular", "virtual_modular", "maestrias", "sabatino"]),
  shift: z.enum(["matutino", "vespertino"]),
  subjects: z.array(z.object({ subjectId: documentId, plannedHoursHundredths: z.number().int().min(0).max(9900) })).max(50)
});
const transitionInput = z.object({ action: z.literal("transition-group"), groupId: documentId, nextStatus: statuses });
const groupChanges = groupInput.pick({ name: true, cycleId: true, quarter: true, modality: true, shift: true })
  .partial().extend({ classroomId: documentId.nullable().optional() }).strict()
  .refine((changes) => Object.keys(changes).length > 0);
const updateGroupInput = z.object({ action: z.literal("update-group"), groupId: documentId, changes: groupChanges }).strict();
const subjectTarget = z.object({ groupId: documentId, subjectId: documentId });
const hoursInput = subjectTarget.extend({ action: z.literal("adjust-subject-hours"),
  plannedHoursHundredths: groupInput.shape.subjects.element.shape.plannedHoursHundredths }).strict();
const profileInput = subjectTarget.extend({ action: z.literal("set-subject-profile"),
  requiredProfileCode: z.string().max(120).refine(isValidProfileCode).transform(normalizeProfileCode).nullable() }).strict();
const deleteGroupInput = z.object({ action: z.literal("delete-group"), groupId: documentId }).strict();
const addInput = hoursInput.extend({ action: z.literal("add-group-subject") });
const removeInput = subjectTarget.extend({ action: z.literal("remove-group-subject") }).strict();
const command = z.discriminatedUnion("action", [cycleInput, groupInput, transitionInput, updateGroupInput, hoursInput, profileInput, deleteGroupInput, addInput, removeInput]);
const groupRecord = groupInput.omit({ action: true, subjects: true }).extend({ id: documentId, status: statuses });

const transitions: Record<GroupStatus, readonly GroupStatus[]> = {
  draft: ["review"], review: ["draft", "final"], final: ["archived"], archived: []
};

function failure(status: 400 | 403 | 404 | 409, reason: string, error: string) {
  return { status, body: { ok: false as const, reason, error } };
}

function success<T extends object>(status: 200 | 201, data: T) {
  return { status, body: { ok: true as const, ...data } };
}

const forbidden = () => failure(403, "forbidden", "No tienes permiso para realizar esta operación.");
const missingGroup = () => failure(404, "group-not-found", "El grupo no existe.");

function audit(tx: Transaction, actor: NonNullable<ActorScope>, eventType: AuditEventType,
  entityType: "academic_cycle" | "group" | "group_subject" | "cohort", id: string, before: Record<string, unknown> | null,
  after: Record<string, unknown> | null, correlationId: string) {
  queueAuditEventInTransaction(tx, buildAuditRecord({ id: randomUUID(), eventType, entityType,
    entityId: id, actorUid: actor.uid, actorRole: actor.role, before, after, correlationId }));
}

async function createCycle(actor: NonNullable<ActorScope>, input: z.infer<typeof cycleInput>, correlationId: string) {
  if (!canManageUsersAndAdminCatalogs(actor).ok) return forbidden();
  const dates = validateCycleModuleSchedule(input);
  if (!dates.ok) return failure(400, dates.reason, "Revisa las fechas de los módulos del ciclo.");
  const db = getAdminFirestore();
  const ref = db.collection("academicCycles").doc();
  const code = input.code.toUpperCase();
  const codeRef = db.collection("academicCycleCodes").doc(code);
  const activeRef = db.collection("systemLocks").doc("activeAcademicCycle");
  const cycle = { id: ref.id, code, name: input.name, status: input.status, active: input.status === "active",
    module1Dates: normalizeIsoDateList(input.module1Dates), module2Dates: normalizeIsoDateList(input.module2Dates) };
  return db.runTransaction(async (tx) => {
    if ((await tx.get(codeRef)).exists) return failure(409, "cycle-code-taken", "La clave del ciclo ya existe.");
    if (cycle.active) {
      const cycles = db.collection("academicCycles");
      const [lock, activeCycles, activeFlags] = await Promise.all([
        tx.get(activeRef),
        tx.get(cycles.where("status", "==", "active").limit(1)),
        tx.get(cycles.where("active", "==", true).limit(1))
      ]);
      if (lock.exists || !activeCycles.empty || !activeFlags.empty) return failure(409, "active-cycle-exists", "Ya existe un ciclo activo.");
      tx.create(activeRef, { cycleId: ref.id });
    }
    tx.create(codeRef, { cycleId: ref.id });
    tx.create(ref, cycle);
    audit(tx, actor, "cycle.upsert", "academic_cycle", ref.id, null, cycle, correlationId);
    return success(201, { cycle });
  });
}

function catalogMember(groupId: string, careerId: string, subject: { subjectId: string; plannedHoursHundredths: number },
  catalog: Record<string, unknown> | undefined) {
  if (catalog?.active !== true || catalog.careerId !== careerId || typeof catalog.code !== "string") return null;
  return { ...subject, id: `${groupId}__${subject.subjectId}`, groupId, subjectCode: catalog.code, status: "active" };
}

async function createGroup(actor: NonNullable<ActorScope>, input: z.infer<typeof groupInput>, correlationId: string) {
  if (!canMutateGroup(actor, "create", { careerId: input.careerId }).ok) return forbidden();
  if (!validateModalityShift(input.modality, input.shift)) {
    return failure(400, "invalid-modality-shift", "El turno no es válido para esa modalidad.");
  }
  const { careerId, cycleId, classroomId, subjects } = input;
  if (new Set(subjects.map((item) => item.subjectId)).size !== subjects.length) {
    return failure(400, "duplicate-subject", "No puedes repetir una materia dentro del grupo.");
  }
  const db = getAdminFirestore();
  const ref = db.collection("groups").doc();
  const group = { id: ref.id, name: input.name, careerId, cycleId, classroomId,
    quarter: input.quarter, modality: input.modality, shift: input.shift, status: "draft" as const,
    ...(input.cohortGroupId ? { cohortGroupId: input.cohortGroupId } : {}) };
  return db.runTransaction(async (tx) => {
    const [cycle, career, classroom, catalog] = await Promise.all([
      tx.get(db.collection("academicCycles").doc(cycleId)), tx.get(db.collection("careers").doc(careerId)),
      classroomId ? tx.get(db.collection("classrooms").doc(classroomId)) : null,
      Promise.all(subjects.map(({ subjectId }) => tx.get(db.collection("subjects").doc(subjectId))))
    ]);
    if (cycle.data()?.status !== "active" || cycle.data()?.active !== true) {
      return failure(409, "cycle-not-active", "El grupo requiere un ciclo activo.");
    }
    if (career.data()?.active !== true || (classroomId && classroom?.data()?.active !== true)) {
      return failure(400, "inactive-group-reference", "Elige una carrera y un aula activas.");
    }
    const cohortRef = input.cohortGroupId ? db.collection("cohorts").doc(input.cohortGroupId) : null;
    const cohort = cohortRef ? (await tx.get(cohortRef)).data() : null;
    if (cohortRef) {
      if (!cohort || cohort.status !== "active" || cohort.careerId !== careerId ||
          cohort.modality !== group.modality || cohort.shift !== group.shift) {
        return failure(409, "incompatible-cohort", "Elige una cohorte activa de la misma carrera, modalidad y turno.");
      }
      const previous = await tx.get(db.collection("groups").where("cohortGroupId", "==", cohortRef.id).limit(1));
      if (cohort.initialGroupId || !previous.empty)
        return failure(409, "cohort-initialized", "La cohorte ya tiene un grupo inicial.");
      const history = await tx.get(db.collection("cohortSubjectHistory").where("cohortGroupId", "==", cohortRef.id).limit(201));
      const alreadyTaken = new Set(history.docs.map(item => item.get("subjectId")));
      if (history.size > 200 || history.docs.some(item => !Number.isSafeInteger(item.get("quarter")) || item.get("quarter") >= group.quarter))
        return failure(409, "invalid-cohort-quarter", "El cuatrimestre del grupo debe ser posterior a las materias del historial.");
      if (subjects.some(subject => alreadyTaken.has(subject.subjectId)))
        return failure(409, "subject-already-taken", "La cohorte ya cursó una de las materias del grupo.");
    }
    const groupSubjects = [];
    for (const [index, subject] of subjects.entries()) {
      const member = catalogMember(ref.id, careerId, subject, catalog[index].data());
      if (!member) return failure(400, "invalid-group-subject", "Elige materias activas de la carrera del grupo.");
      groupSubjects.push(member);
    }
    if (cohortRef && cohort) {
      const changes = { initialGroupId: ref.id, currentQuarter: group.quarter };
      tx.update(cohortRef, changes);
      audit(tx, actor, "cohort.link_initial_group", "cohort", cohortRef.id,
        { initialGroupId: null, currentQuarter: cohort.currentQuarter ?? null }, changes, correlationId);
    }
    tx.create(ref, group);
    for (const subject of groupSubjects) tx.create(db.collection("groupSubjects").doc(subject.id), subject);
    audit(tx, actor, "group.create", "group", ref.id, null, { ...group, subjects: groupSubjects }, correlationId);
    return success(201, { group, subjects: groupSubjects });
  });
}

async function updateGroup(actor: NonNullable<ActorScope>, input: z.infer<typeof updateGroupInput>, correlationId: string) {
  const db = getAdminFirestore();
  const ref = db.collection("groups").doc(input.groupId);
  return db.runTransaction(async (tx) => {
    const current = groupRecord.safeParse((await tx.get(ref)).data());
    if (!current.success) return missingGroup();
    const group = current.data;
    if (!canMutateGroup(actor, "update-general", { careerId: group.careerId, currentStatus: group.status }).ok) return forbidden();
    if (group.status !== "draft" && group.status !== "review") {
      return failure(409, "group-closed", "El grupo ya no admite cambios.");
    }
    const updated = { ...group, ...input.changes };
    if (!validateModalityShift(updated.modality, updated.shift)) {
      return failure(400, "invalid-modality-shift", "El turno no es válido para esa modalidad.");
    }
    if (group.cohortGroupId && (updated.modality !== group.modality || updated.shift !== group.shift || updated.quarter !== group.quarter)) {
      return failure(409, "cohort-group-protected", "No puedes cambiar la modalidad, el turno ni el cuatrimestre de un grupo ligado a una cohorte.");
    }
    if (updated.cycleId !== group.cycleId) {
      const cycle = (await tx.get(db.collection("academicCycles").doc(updated.cycleId))).data();
      if (cycle?.status !== "active" || cycle.active !== true) {
        return failure(409, "cycle-not-active", "El grupo requiere un ciclo activo.");
      }
      const assignments = await tx.get(db.collection("assignments").where("groupId", "==", ref.id).limit(1));
      if (!assignments.empty) {
        return failure(409, "group-has-assignment-history", "El grupo tiene historial de asignaciones. Crea un grupo nuevo para el ciclo activo.");
      }
    }
    if (updated.classroomId && updated.classroomId !== group.classroomId) {
      const classroom = await tx.get(db.collection("classrooms").doc(updated.classroomId));
      if (classroom.data()?.active !== true) return failure(400, "inactive-group-reference", "Elige un aula activa.");
    }
    tx.update(ref, input.changes);
    audit(tx, actor, "group.update", "group", ref.id, group, updated, correlationId);
    return success(200, { group: updated });
  });
}

async function editGroupSubject(actor: NonNullable<ActorScope>, input: z.infer<typeof hoursInput> | z.infer<typeof profileInput>,
  correlationId: string) {
  const db = getAdminFirestore();
  const groupRef = db.collection("groups").doc(input.groupId);
  const subjectRef = db.collection("groupSubjects").doc(`${input.groupId}__${input.subjectId}`);
  return db.runTransaction(async (tx) => {
    const group = groupRecord.safeParse((await tx.get(groupRef)).data());
    if (!group.success) return missingGroup();
    const operation = input.action === "adjust-subject-hours" ? "adjust-hours" : "change-profile";
    if (!canMutateGroupSubject(actor, operation, { careerId: group.data.careerId, groupStatus: group.data.status }).ok) {
      return forbidden();
    }
    const subject = (await tx.get(subjectRef)).data();
    if (subject?.groupId !== groupRef.id || subject.subjectId !== input.subjectId || subject.status !== "active") {
      return failure(404, "group-subject-not-found", "La materia no está activa en el grupo.");
    }
    if (input.action === "set-subject-profile" && input.requiredProfileCode !== null) {
      const profile = await tx.get(db.collection("teacherProfiles").doc(input.requiredProfileCode));
      if (profile.data()?.active !== true) return failure(400, "invalid-required-profile", "Elige un perfil docente activo.");
    }
    const changes = input.action === "adjust-subject-hours"
      ? { plannedHoursHundredths: input.plannedHoursHundredths } : { requiredProfileCode: input.requiredProfileCode };
    const updated = { ...subject, ...changes };
    tx.update(subjectRef, { ...changes });
    audit(tx, actor, "group_subject.upsert", "group_subject", subjectRef.id, subject, updated, correlationId);
    return success(200, { subject: updated });
  });
}

async function changeMembership(actor: NonNullable<ActorScope>, input: z.infer<typeof addInput> | z.infer<typeof removeInput>,
  correlationId: string) {
  const db = getAdminFirestore();
  const group = db.collection("groups").doc(input.groupId);
  const ref = db.collection("groupSubjects").doc(`${group.id}__${input.subjectId}`);
  return runTransactionWithEmulatorRetry(db, async tx => {
    const raw = (await tx.get(group)).data();
    const parsed = groupRecord.safeParse(raw);
    if (!parsed.success) return missingGroup();
    const { careerId, status } = parsed.data;
    const add = input.action === "add-group-subject";
    if (!canMutateGroupSubject(actor, add ? "add" : "delete", { careerId, groupStatus: status }).ok) return forbidden();
    const previous = (await tx.get(ref)).data();
    if (previous && (previous.groupId !== group.id || previous.subjectId !== input.subjectId)) {
      return failure(409, "member-key-conflict", "No se pudo verificar la materia del grupo.");
    }
    let updated;
    if (add) {
      if (previous?.status === "active") return failure(409, "duplicate-subject", "La materia ya está en este grupo.");
      const catalog = await tx.get(db.collection("subjects").doc(input.subjectId));
      const member = catalogMember(group.id, careerId, { subjectId: input.subjectId, plannedHoursHundredths: input.plannedHoursHundredths }, catalog.data());
      if (!member) return failure(400, "invalid-group-subject", "Elige una materia activa de esta carrera.");
      const existing = await tx.get(db.collection("groupSubjects").where("groupId", "==", group.id).where("status", "==", "active").limit(50));
      if (existing.size >= 50) return failure(409, "group-subject-limit", "El grupo ya tiene 50 materias activas.");
      if (typeof raw?.cohortGroupId === "string" && raw.cohortGroupId.length > 0) {
        // Read the cohort doc so concurrent manual-history edits (which bump historyRevision) serialize with this write.
        await tx.get(db.collection("cohorts").doc(raw.cohortGroupId));
        const history = await tx.get(db.collection("cohortSubjectHistory").where("cohortGroupId", "==", raw.cohortGroupId)
          .where("subjectId", "==", input.subjectId).limit(1));
        if (!history.empty) return failure(409, "subject-already-taken", "La cohorte ya cursó esta materia.");
      }
      updated = { ...previous, ...member };
      tx.set(ref, updated);
    } else {
      if (previous?.status !== "active") return failure(404, "group-subject-not-found", "La materia no está activa en el grupo.");
      const assignments = await tx.get(db.collection("assignments").where("groupSubjectId", "==", ref.id).where("status", "==", "active").limit(1));
      if (!assignments.empty) return failure(409, "subject-has-assignments", "Cancela las asignaciones activas antes de retirar la materia.");
      updated = { ...previous, status: "inactive" };
      tx.update(ref, { status: "inactive" });
    }
    // Serialize changes to the membership set with other adds and finalization.
    tx.update(group, { membershipRevision: correlationId });
    audit(tx, actor, add ? "group_subject.upsert" : "group_subject.delete", "group_subject", ref.id, previous ?? null, updated, correlationId);
    return success(add ? 201 : 200, { subject: updated });
  });
}

async function transitionGroup(actor: NonNullable<ActorScope>, input: z.infer<typeof transitionInput>, correlationId: string) {
  const db = getAdminFirestore();
  const ref = db.collection("groups").doc(input.groupId);
  const { nextStatus } = input;
  return db.runTransaction(async (tx) => {
    const parsed = groupRecord.safeParse((await tx.get(ref)).data());
    if (!parsed.success) return missingGroup();
    const group = parsed.data;
    const operation = nextStatus === "final" ? "finalize" : nextStatus === "archived" ? "archive" : "transition-status";
    if (!canMutateGroup(actor, operation, { careerId: group.careerId, currentStatus: group.status, nextStatus }).ok) {
      return forbidden();
    }
    if (!transitions[group.status].includes(nextStatus)) {
      return failure(409, "invalid-group-transition", "No se permite ese cambio de estado.");
    }
    if (nextStatus === "final") {
      // T16 assignment writes must read the group in their transaction before changing these totals.
      const [subjects, assignments] = await Promise.all([
        tx.get(db.collection("groupSubjects").where("groupId", "==", ref.id)),
        tx.get(db.collection("assignments").where("groupId", "==", ref.id))
      ]);
      const activeHours = new Map<string, number>();
      for (const doc of assignments.docs) {
        const row = doc.data();
        if (row.status !== "active") continue;
        if (typeof row.groupSubjectId !== "string" || !Number.isSafeInteger(row.assignedHoursHundredths) || row.assignedHoursHundredths <= 0) {
          return failure(409, "invalid-assignment-hours", "Revisa las horas de las asignaciones activas.");
        }
        activeHours.set(row.groupSubjectId, (activeHours.get(row.groupSubjectId) ?? 0) + row.assignedHoursHundredths);
      }
      const result = checkGroupFinalization(group.modality, group.classroomId, subjects.docs
        .filter((doc) => doc.data().status === "active")
        .map((doc) => ({ groupSubjectId: doc.id, plannedHoursHundredths: doc.data().plannedHoursHundredths,
          activeHoursHundredths: activeHours.get(doc.id) ?? 0 })));
      if (!result.ok) return failure(409, result.reason, "El grupo todavía no cumple los requisitos de finalización.");
    }

    tx.update(ref, { status: nextStatus });
    const updated = { ...group, status: nextStatus };
    audit(tx, actor, "group.status.change", "group", ref.id, group, updated, correlationId);
    return success(200, { group: updated });
  });
}

// T16 writers must verify the live group inside their transaction. History has no mutation API.
async function deleteGroup(actor: NonNullable<ActorScope>, groupId: string, correlationId: string) {
  if (!canManageUsersAndAdminCatalogs(actor).ok) return forbidden();
  const db = getAdminFirestore();
  const groupRef = db.collection("groups").doc(groupId);
  const historyRef = db.collection("deletedGroupHistory").doc(groupId);
  const deletedAtIso = new Date().toISOString();
  return db.runTransaction(async (tx) => {
    const raw = (await tx.get(groupRef)).data();
    if (!raw) return missingGroup();
    const parsed = groupRecord.safeParse(raw);
    if (!parsed.success || parsed.data.id !== groupId) {
      return failure(409, "invalid-group-record", "No se pudo verificar el grupo para su eliminación.");
    }
    const group = parsed.data;
    let cohortStatus: string | undefined;
    if (raw.cohortGroupId != null) {
      const cohortId = documentId.safeParse(raw.cohortGroupId);
      if (cohortId.success) cohortStatus = (await tx.get(db.collection("cohorts").doc(cohortId.data))).data()?.status;
      if (!cohortStatus || !["active", "completed", "archived"].includes(cohortStatus)) {
        return failure(409, "unverified-cohort", "No se pudo verificar la cohorte vinculada.");
      }
    }
    if (!canMutateGroup(actor, "delete-physical", { careerId: group.careerId, linkedToActiveCohort: cohortStatus === "active" }).ok) {
      return failure(409, "group-linked-to-active-cohort", "No se puede eliminar un grupo vinculado a una cohorte activa.");
    }
    if ((await tx.get(historyRef)).exists) return failure(409, "history-exists", "Ya existe un historial para este grupo.");
    const [subjects, assignments] = await Promise.all([
      tx.get(db.collection("groupSubjects").where("groupId", "==", groupId).limit(501)),
      tx.get(db.collection("assignments").where("groupId", "==", groupId).limit(501))
    ]);
    const active = assignments.docs.filter(row => row.get("status") === "active");
    if (3 + subjects.size + assignments.size + active.length > 500) {
      return failure(409, "group-too-large", "El grupo excede el límite de baja atómica. No se realizaron cambios.");
    }
    const bySubject = new Map(subjects.docs.map(doc => [doc.id, doc.data()]));
    const teacherIds = new Set<string>();
    for (const assignment of assignments.docs) {
      const row = assignment.data();
      if (!["active", "cancelled"].includes(row.status) || !bySubject.has(row.groupSubjectId)
          || !documentId.safeParse(row.teacherId).success || !Number.isSafeInteger(row.assignedHoursHundredths)
          || row.assignedHoursHundredths <= 0) {
        return failure(409, "invalid-history-source", "Revisa las asignaciones antes de eliminar el grupo.");
      }
      teacherIds.add(row.teacherId);
    }
    const teachers = new Map(await Promise.all([...teacherIds].map(async id =>
      [id, (await tx.get(db.collection("teachers").doc(id))).data()?.name ?? null] as const)));
    tx.create(historyRef, { ...group, cohortGroupId: raw.cohortGroupId ?? null, deletedAtIso });
    for (const assignment of assignments.docs) {
      const row = assignment.data();
      const subject = bySubject.get(row.groupSubjectId)!;
      // Keep the original row and freeze the user-facing values before releasing active load.
      tx.create(historyRef.collection("assignments").doc(assignment.id), {
        id: assignment.id, teacherId: row.teacherId, teacherName: teachers.get(row.teacherId) ?? null,
        groupSubjectId: row.groupSubjectId, subjectId: subject.subjectId, subjectCode: subject.subjectCode ?? null,
        assignedHoursHundredths: row.assignedHoursHundredths, status: row.status,
        scheduleBlockId: row.scheduleBlockId ?? null, classroomId: row.classroomId ?? group.classroomId,
        module: row.module ?? null
      });
      if (row.status === "active") tx.update(assignment.ref, { status: "cancelled", cancelledAtIso: deletedAtIso, cancellationReason: "group-deleted" });
    }
    for (const subject of subjects.docs) tx.update(subject.ref, { status: "inactive" });
    tx.delete(groupRef);
    audit(tx, actor, "group.delete", "group", groupId, { ...group, cohortGroupId: raw.cohortGroupId ?? null,
      assignmentCount: assignments.size, releasedAssignmentCount: active.length }, null, correlationId);
    return success(200, { groupId, archivedAssignments: assignments.size });
  });
}

export async function readDeletedGroupHistory(actor: NonNullable<ActorScope>, groupId: string) {
  if (!documentId.safeParse(groupId).success) return failure(400, "invalid-group-id", "Identificador de grupo inválido.");
  const ref = getAdminFirestore().collection("deletedGroupHistory").doc(groupId);
  const group = (await ref.get()).data();
  if (!group) return missingGroup();
  if (!canReadCareer(actor, group.careerId).ok) return forbidden();
  const records = await ref.collection("assignments").get();
  return success(200, { group, assignments: records.docs.map(doc => doc.data()) });
}

export async function executePlanningCommand(actor: NonNullable<ActorScope>, body: unknown, correlationId = randomUUID()) {
  const parsed = command.safeParse(body);
  if (!parsed.success) return failure(400, "invalid-planning-input", "Revisa los datos de planificación.");
  try {
    if (parsed.data.action === "create-cycle") return await createCycle(actor, parsed.data, correlationId);
    if (parsed.data.action === "create-group") return await createGroup(actor, parsed.data, correlationId);
    if (parsed.data.action === "add-group-subject" || parsed.data.action === "remove-group-subject") return await changeMembership(actor, parsed.data, correlationId);
    if (parsed.data.action === "delete-group") return await deleteGroup(actor, parsed.data.groupId, correlationId);
    if (parsed.data.action === "update-group") return await updateGroup(actor, parsed.data, correlationId);
    if (parsed.data.action === "transition-group") return await transitionGroup(actor, parsed.data, correlationId);
    return await editGroupSubject(actor, parsed.data, correlationId);
  } catch (err: unknown) {
    if (isFirestoreContentionError(err)) {
      return failure(409, "conflict-contention", "Conflicto de concurrencia en planificación. Intenta de nuevo.");
    }
    throw err;
  }
}

export async function getPlanningGroup(actor: NonNullable<ActorScope>, groupId: unknown) {
  const id = documentId.safeParse(groupId);
  if (!id.success) return failure(400, "invalid-group-id", "Indica un identificador de grupo válido.");
  const db = getAdminFirestore();
  const group = groupRecord.safeParse((await db.collection("groups").doc(id.data).get()).data());
  if (!group.success) return missingGroup();
  // The university-wide read policy is for schedules, not this planning record.
  if (!canReadCareer(actor, group.data.careerId).ok) return forbidden();
  const subjects = await db.collection("groupSubjects").where("groupId", "==", id.data).get();
  return success(200, { group: group.data, subjects: subjects.docs.map((doc) => doc.data()) });
}
