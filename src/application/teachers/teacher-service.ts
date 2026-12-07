import "server-only";

import { randomUUID } from "node:crypto";
import type { Firestore, Transaction } from "firebase-admin/firestore";
import { z } from "zod";
import {
  isValidProfileCode,
  normalizeTextKey,
  uniqueValidProfileCodes
} from "@/domain/academic/academic-offer";
import { buildAuditRecord } from "@/domain/audit/audit-catalog";
import {
  assertActiveActor,
  canCreateTeacher,
  canManageUsersAndAdminCatalogs,
  canUpdateTeacher,
  type ActorScope
} from "@/domain/auth/authorization-policy";
import {
  canSetTeacherMaxHours,
  computeTeacherLoadSummary,
  teacherMaxHoursToHundredths,
  type AssignedCoordinatorSummary,
  type AssignmentLoadInput,
  type TeacherSummary
} from "@/domain/teachers/teacher-catalog";
import { queueAuditEventInTransaction } from "@/infrastructure/audit/audit-store";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { getDocsById, queryWhereIn } from "@/infrastructure/firebase/query-utils";
import { isAdminRole } from "@/lib/auth/session-policy";

export type TeacherFailure = {
  ok: false;
  status: 400 | 401 | 403 | 404 | 409;
  reason: string;
  error: string;
};

export type CoordinatorOption = Readonly<{
  id: string;
  name: string;
  active: boolean;
}>;

type StoredTeacherDoc = Readonly<{
  id: string;
  name: string;
  normalizedName: string;
  email: string | null;
  notes: string | null;
  maxHoursHundredths: number;
  active: boolean;
  responsibleCoordinatorId: string | null;
  createdAtIso: string;
  updatedAtIso: string;
}>;

const upsertTeacherInputSchema = z.object({
  id: z.string().trim().min(1).optional(),
  name: z
    .string()
    .trim()
    .min(2, "Escribe el nombre del docente.")
    .max(160, "El nombre del docente no puede superar 160 caracteres."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Escribe un correo electrónico válido.")
    .optional()
    .or(z.literal(""))
    .nullable(),
  notes: z
    .string()
    .trim()
    .max(500, "Las notas no pueden superar 500 caracteres.")
    .optional()
    .or(z.literal(""))
    .nullable(),
  maxHours: z.coerce
    .number()
    .min(0, "Las horas máximas no pueden ser negativas.")
    .max(99, "Las horas máximas no pueden exceder 99.")
    .default(20),
  active: z.boolean().default(true),
  responsibleCoordinatorId: z
    .string()
    .trim()
    .optional()
    .or(z.literal(""))
    .nullable(),
  coordinatorIds: z.array(z.string().trim().min(1)).optional(),
  availableProfileCodes: z.array(z.string()).default([])
});

const operationalTeacherPatchSchema = z
  .object({
    maxHours: z.coerce
      .number()
      .min(0, "Las horas máximas no pueden ser negativas.")
      .max(99, "Las horas máximas no pueden exceder 99.")
      .optional(),
    availableProfileCodes: z.array(z.string()).optional()
  })
  .refine((data) => data.maxHours !== undefined || data.availableProfileCodes !== undefined, {
    message: "Indica las horas máximas o los perfiles disponibles a actualizar."
  });

function authzFailure(reason: string): TeacherFailure {
  return {
    ok: false,
    status: reason === "unauthenticated-or-inactive" ? 401 : 403,
    reason,
    error: "No tienes permiso para realizar esta operación sobre docentes."
  };
}

function teacherNameKey(normalizedName: string): string {
  return Buffer.from(JSON.stringify([normalizedName])).toString("base64url");
}

async function readActiveCycleId(db: Firestore, tx?: Transaction): Promise<string | null> {
  const lock = db.collection("systemLocks").doc("activeAcademicCycle");
  const pointer = await (tx ? tx.get(lock) : lock.get());
  const cycleId: unknown = pointer.get("cycleId");
  if (typeof cycleId !== "string" || !cycleId) return null;

  const ref = db.collection("academicCycles").doc(cycleId);
  const cycle = await (tx ? tx.get(ref) : ref.get());
  return cycle.get("status") === "active" && cycle.get("active") === true ? cycleId : null;
}

function activeAssignmentsForCycle(db: Firestore, cycleId: string) {
  return db.collection("assignments").where("cycleId", "==", cycleId).where("status", "==", "active");
}

async function readActiveTeacherAssignmentHours(db: Firestore, tx: Transaction, teacherId: string): Promise<number> {
  const cycleId = await readActiveCycleId(db, tx);
  if (!cycleId) return 0;
  const snapshot = await tx.get(activeAssignmentsForCycle(db, cycleId).where("teacherId", "==", teacherId));
  return sumActiveTeacherAssignmentHours(snapshot.docs);
}

function sumActiveTeacherAssignmentHours(docs: ReadonlyArray<{ data: () => Record<string, unknown> }>): number {
  let sum = 0;
  for (const doc of docs) {
    const data = doc.data();
    if (data.status === "active") {
      const hours = Number(data.assignedHoursHundredths ?? 0);
      if (Number.isFinite(hours) && hours > 0) {
        sum += hours;
      }
    }
  }
  return sum;
}

export async function listCoordinatorOptions(
  actor: ActorScope
): Promise<{ ok: true; coordinators: CoordinatorOption[] } | TeacherFailure> {
  const authz = canManageUsersAndAdminCatalogs(actor);
  if (!authz.ok) return authzFailure(authz.reason);

  const snapshot = await getAdminFirestore().collection("coordinators").get();
  const coordinators: CoordinatorOption[] = snapshot.docs
    .map((doc) => {
      const data = doc.data() as { name?: unknown; active?: unknown };
      return {
        id: doc.id,
        name: String(data.name ?? doc.id),
        active: data.active === true
      };
    })
    .filter((item) => item.active)
    .sort((a, b) => a.name.localeCompare(b.name));

  return { ok: true, coordinators };
}

export async function listTeachers(
  actor: ActorScope
): Promise<{ ok: true; teachers: TeacherSummary[] } | TeacherFailure> {
  const authz = assertActiveActor(actor);
  if (!authz.ok) return authzFailure(authz.reason);

  if (actor!.role === "coordinator" && actor!.teacherIds.length === 0) {
    return { ok: true, teachers: [] };
  }

  const db = getAdminFirestore();
  const isAdmin = isAdminRole(actor!.role);
  const cycleId = await readActiveCycleId(db);

  let teacherDocs: Array<{ id: string; data: () => Record<string, unknown> }>;
  let profileDocs: Array<{ id: string; data: () => Record<string, unknown> }>;
  let coordTeacherDocs: Array<{ id: string; data: () => Record<string, unknown> }>;
  let coordinatorDocs: Array<{ id: string; data: () => Record<string, unknown> }>;
  let coordCareerDocs: Array<{ id: string; data: () => Record<string, unknown> }>;
  let groupDocs: Array<{ id: string; data: () => Record<string, unknown> }>;
  let activeAssignmentDocs: Array<{ id: string; data: () => Record<string, unknown> }>;

  if (isAdmin) {
    const [
      teachersSnap,
      profilesSnap,
      coordTeachersSnap,
      coordinatorsSnap,
      coordCareersSnap,
      groupsSnap,
      activeAssignmentsSnap
    ] = await Promise.all([
      db.collection("teachers").get(),
      db.collection("teacherAvailableProfiles").get(),
      db.collection("coordinatorTeachers").get(),
      db.collection("coordinators").get(),
      db.collection("coordinatorCareers").get(),
      db.collection("groups").get(),
      cycleId ? activeAssignmentsForCycle(db, cycleId).get() : null
    ]);

    teacherDocs = teachersSnap.docs;
    profileDocs = profilesSnap.docs;
    coordTeacherDocs = coordTeachersSnap.docs;
    coordinatorDocs = coordinatorsSnap.docs;
    coordCareerDocs = coordCareersSnap.docs;
    groupDocs = groupsSnap.docs;
    activeAssignmentDocs = activeAssignmentsSnap?.docs ?? [];
  } else {
    const scopedTeacherIds = actor!.teacherIds;
    const [
      scopedTeachers,
      scopedProfiles,
      scopedCoordTeachers,
      coordinatorsSnap,
      coordCareersSnap,
      scopedAssignments
    ] = await Promise.all([
      getDocsById(db, "teachers", scopedTeacherIds),
      queryWhereIn(db.collection("teacherAvailableProfiles"), "teacherId", scopedTeacherIds),
      queryWhereIn(db.collection("coordinatorTeachers"), "teacherId", scopedTeacherIds),
      db.collection("coordinators").get(),
      db.collection("coordinatorCareers").get(),
      cycleId
        ? queryWhereIn(db.collection("assignments"), "teacherId", scopedTeacherIds, (query) =>
            query.where("cycleId", "==", cycleId).where("status", "==", "active")
          )
        : []
    ]);

    const referencedGroupIds = scopedAssignments
      .map((doc) => {
        const gId = doc.data().groupId;
        return typeof gId === "string" ? gId : "";
      })
      .filter(Boolean);

    groupDocs = await getDocsById(db, "groups", referencedGroupIds);
    teacherDocs = scopedTeachers;
    profileDocs = scopedProfiles;
    coordTeacherDocs = scopedCoordTeachers;
    coordinatorDocs = coordinatorsSnap.docs;
    coordCareerDocs = coordCareersSnap.docs;
    activeAssignmentDocs = scopedAssignments;
  }

  const allowedTeacherIds = new Set(actor!.teacherIds);
  const visibleTeacherDocs = teacherDocs
    .map((doc) => doc.data() as StoredTeacherDoc)
    .filter((teacher) => isAdmin || allowedTeacherIds.has(teacher.id));

  if (visibleTeacherDocs.length === 0) {
    return { ok: true, teachers: [] };
  }

  const visibleIdSet = new Set(visibleTeacherDocs.map((item) => item.id));

  const profilesByTeacher = new Map<string, string[]>();
  for (const doc of profileDocs) {
    const data = doc.data() as { teacherId?: unknown; profileCode?: unknown };
    if (typeof data.teacherId !== "string" || typeof data.profileCode !== "string") continue;
    if (!visibleIdSet.has(data.teacherId)) continue;
    const list = profilesByTeacher.get(data.teacherId) ?? [];
    list.push(data.profileCode);
    profilesByTeacher.set(data.teacherId, list);
  }

  const coordinatorMetaById = new Map<string, { name: string; active: boolean }>();
  const coordinatorNameById = new Map<string, string>();
  for (const doc of coordinatorDocs) {
    const data = doc.data() as { name?: unknown; active?: unknown };
    const name = String(data.name ?? doc.id);
    coordinatorMetaById.set(doc.id, { name, active: data.active === true });
    coordinatorNameById.set(doc.id, name);
  }

  const coordIdsByTeacher = new Map<string, Set<string>>();
  for (const doc of coordTeacherDocs) {
    const data = doc.data() as { coordinatorId?: unknown; teacherId?: unknown };
    if (typeof data.coordinatorId !== "string" || typeof data.teacherId !== "string") continue;
    if (!visibleIdSet.has(data.teacherId)) continue;
    const set = coordIdsByTeacher.get(data.teacherId) ?? new Set<string>();
    set.add(data.coordinatorId);
    coordIdsByTeacher.set(data.teacherId, set);
  }

  const careerCoordinatorByCareerId = new Map<string, string>();
  for (const doc of coordCareerDocs) {
    const data = doc.data() as { coordinatorId?: unknown; careerId?: unknown };
    if (typeof data.coordinatorId === "string" && typeof data.careerId === "string") {
      careerCoordinatorByCareerId.set(data.careerId, data.coordinatorId);
    }
  }

  const groupCareerByGroupId = new Map<string, string>();
  for (const doc of groupDocs) {
    const data = doc.data() as { careerId?: unknown };
    if (typeof data.careerId === "string" && data.careerId) {
      groupCareerByGroupId.set(doc.id, data.careerId);
    }
  }

  const activeAssignments: AssignmentLoadInput[] = [];
  for (const doc of activeAssignmentDocs) {
    const data = doc.data() as {
      teacherId?: unknown;
      status?: unknown;
      assignedHoursHundredths?: unknown;
      careerId?: unknown;
      groupId?: unknown;
      cycleId?: unknown;
    };
    if (typeof data.teacherId !== "string" || !visibleIdSet.has(data.teacherId)) continue;
    activeAssignments.push({
      teacherId: data.teacherId,
      status: String(data.status ?? ""),
      assignedHoursHundredths: Number(data.assignedHoursHundredths ?? 0),
      careerId: typeof data.careerId === "string" ? data.careerId : null,
      groupId: typeof data.groupId === "string" ? data.groupId : null,
      cycleId: typeof data.cycleId === "string" ? data.cycleId : null
    });
  }

  const viewerCoordinatorId = actor!.role === "coordinator" ? (actor!.coordinatorId ?? actor!.uid) : null;

  const teachers: TeacherSummary[] = visibleTeacherDocs
    .map((teacher) => {
      const coordSet = new Set(coordIdsByTeacher.get(teacher.id) ?? []);
      if (teacher.responsibleCoordinatorId) {
        coordSet.add(teacher.responsibleCoordinatorId);
      }

      const coordinators: AssignedCoordinatorSummary[] = [...coordSet]
        .map((coordId) => {
          const meta = coordinatorMetaById.get(coordId);
          return {
            id: coordId,
            name: meta?.name ?? coordId,
            active: meta?.active ?? false,
            isResponsible: teacher.responsibleCoordinatorId === coordId
          };
        })
        .sort((a, b) => Number(b.isResponsible) - Number(a.isResponsible) || a.name.localeCompare(b.name));

      const load = computeTeacherLoadSummary({
        teacherId: teacher.id,
        cycleId,
        assignments: activeAssignments,
        groupCareerByGroupId,
        careerCoordinatorByCareerId,
        coordinatorNameById,
        viewerCoordinatorId
      });

      return {
        ...teacher,
        assignedHoursHundredths: load.assignedHoursHundredths,
        availableHoursHundredths: Math.max(0, teacher.maxHoursHundredths - load.assignedHoursHundredths),
        availableProfileCodes: [...new Set(profilesByTeacher.get(teacher.id) ?? [])].sort(),
        coordinators,
        loadBreakdown: load.loadBreakdown
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return { ok: true, teachers };
}

export async function upsertTeacher(
  actor: ActorScope,
  rawInput: unknown,
  correlationId: string = randomUUID(),
  options?: Readonly<{ deduplicateExisting?: boolean }>
): Promise<{ ok: true; created: boolean; linkedExisting?: boolean; teacher: TeacherSummary } | TeacherFailure> {
  const activeAuthz = assertActiveActor(actor);
  if (!activeAuthz.ok) return authzFailure(activeAuthz.reason);

  const parsed = upsertTeacherInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      reason: "validation-error",
      error: parsed.error.issues.map((issue) => issue.message).join(" ")
    };
  }

  const actorIsAdmin = isAdminRole(actor!.role);
  if (parsed.data.id) {
    const adminAuthz = canManageUsersAndAdminCatalogs(actor);
    if (!adminAuthz.ok) return authzFailure(adminAuthz.reason);
  } else {
    const createAuthz = canCreateTeacher(actor);
    if (!createAuthz.ok) return authzFailure(createAuthz.reason);
  }

  for (const rawCode of parsed.data.availableProfileCodes) {
    if (rawCode.trim() && !isValidProfileCode(rawCode)) {
      return {
        ok: false,
        status: 400,
        reason: "invalid-profile-code",
        error: "Uno o más códigos de perfil disponibles no tienen formato válido."
      };
    }
  }

  const availableProfileCodes = uniqueValidProfileCodes(parsed.data.availableProfileCodes).sort();
  const normalizedName = normalizeTextKey(parsed.data.name);
  const normalizedEmail = parsed.data.email?.trim().toLowerCase() || null;
  const selfCoordinatorId = !actorIsAdmin ? (actor!.coordinatorId ?? actor!.uid) : null;

  const maxHoursHundredths = actorIsAdmin
    ? teacherMaxHoursToHundredths(parsed.data.maxHours)
    : teacherMaxHoursToHundredths(20);
  const responsibleCoordinatorId = actorIsAdmin
    ? parsed.data.responsibleCoordinatorId?.trim() || null
    : selfCoordinatorId;
  const hasExplicitCoordinatorLinks = actorIsAdmin
    ? parsed.data.coordinatorIds !== undefined
    : true;
  const requestedCoordinatorSet = new Set(
    actorIsAdmin
      ? parsed.data.coordinatorIds ?? []
      : selfCoordinatorId
        ? [selfCoordinatorId]
        : []
  );
  if (responsibleCoordinatorId) {
    requestedCoordinatorSet.add(responsibleCoordinatorId);
  }

  const shouldDeduplicate = !parsed.data.id && (!actorIsAdmin || options?.deduplicateExisting === true);
  const teacherId = parsed.data.id ?? randomUUID();
  const newNameLockId = teacherNameKey(normalizedName);
  const db = getAdminFirestore();
  const teacherRef = db.collection("teachers").doc(teacherId);
  const newNameLockRef = db.collection("teacherNames").doc(newNameLockId);

  let preMatchedTeacherIdByEmail: string | null = null;
  if (shouldDeduplicate && normalizedEmail) {
    const emailSnap = await db
      .collection("teachers")
      .where("email", "==", normalizedEmail)
      .limit(1)
      .get();
    if (!emailSnap.empty) {
      preMatchedTeacherIdByEmail = emailSnap.docs[0].id;
    }
  }

  const txResult = await db.runTransaction(async (tx) => {
    const existingTeacherSnap = parsed.data.id ? await tx.get(teacherRef) : null;
    if (parsed.data.id && !existingTeacherSnap?.exists) {
      return {
        ok: false as const,
        status: 404 as const,
        reason: "teacher-not-found",
        error: "El docente seleccionado no existe."
      };
    }

    const nameLockSnap = await tx.get(newNameLockRef);
    const nameMatchedTeacherId =
      nameLockSnap.exists && typeof nameLockSnap.data()?.teacherId === "string"
        ? String(nameLockSnap.data()?.teacherId)
        : null;

    if (!shouldDeduplicate && nameMatchedTeacherId && nameMatchedTeacherId !== teacherId) {
      return {
        ok: false as const,
        status: 409 as const,
        reason: "teacher-already-exists",
        error: "Ya existe otro docente registrado con ese nombre."
      };
    }

    const profileSnaps = await Promise.all(
      availableProfileCodes.map((code) => tx.get(db.collection("teacherProfiles").doc(code)))
    );
    if (profileSnaps.some((snap) => !snap.exists)) {
      return {
        ok: false as const,
        status: 400 as const,
        reason: "profile-not-found",
        error: "Uno o más perfiles seleccionados no existen."
      };
    }

    // Deduplication path for coordinator creates or CSV bulk imports: reuse existing teacher,
    // link coordinator, and add-only merge profiles without overwriting general fields or maxHours.
    const dedupeCandidateId = shouldDeduplicate
      ? nameMatchedTeacherId ?? preMatchedTeacherIdByEmail
      : null;

    if (dedupeCandidateId) {
      const candidateRef = db.collection("teachers").doc(dedupeCandidateId);
      const [candidateSnap, existingProfilesSnap, existingCoordLinksSnap] = await Promise.all([
        tx.get(candidateRef),
        tx.get(db.collection("teacherAvailableProfiles").where("teacherId", "==", dedupeCandidateId)),
        tx.get(db.collection("coordinatorTeachers").where("teacherId", "==", dedupeCandidateId))
      ]);

      if (candidateSnap.exists) {
        const existingTeacher = candidateSnap.data() as StoredTeacherDoc;
        const previousProfiles = existingProfilesSnap.docs
          .map((doc) => String(doc.data().profileCode ?? ""))
          .filter(Boolean)
          .sort();
        const previousCoordIds = existingCoordLinksSnap.docs
          .map((doc) => String(doc.data().coordinatorId ?? ""))
          .filter(Boolean)
          .sort();

        const coordIdsToAdd = actorIsAdmin
          ? [...requestedCoordinatorSet].filter((id) => !previousCoordIds.includes(id))
          : selfCoordinatorId && !previousCoordIds.includes(selfCoordinatorId)
            ? [selfCoordinatorId]
            : [];

        if (coordIdsToAdd.length > 0) {
          const coordSnaps = await Promise.all(
            coordIdsToAdd.map((coordId) => tx.get(db.collection("coordinators").doc(coordId)))
          );
          if (coordSnaps.some((snap) => !snap.exists || snap.data()?.active !== true)) {
            return {
              ok: false as const,
              status: 400 as const,
              reason: "coordinator-not-found",
              error: "Uno o más coordinadores seleccionados no existen o están inactivos."
            };
          }
        }

        const prevProfileSet = new Set(previousProfiles);
        const profilesToAdd = availableProfileCodes.filter((code) => !prevProfileSet.has(code));
        const nowIso = new Date().toISOString();

        for (const code of profilesToAdd) {
          tx.set(db.collection("teacherAvailableProfiles").doc(`${dedupeCandidateId}__${code}`), {
            teacherId: dedupeCandidateId,
            profileCode: code,
            createdAtIso: nowIso
          });
        }
        for (const coordId of coordIdsToAdd) {
          tx.set(db.collection("coordinatorTeachers").doc(`${coordId}__${dedupeCandidateId}`), {
            coordinatorId: coordId,
            teacherId: dedupeCandidateId,
            createdAtIso: nowIso
          });
        }

        if (profilesToAdd.length > 0 || coordIdsToAdd.length > 0) {
          const mergedProfiles = [...new Set([...previousProfiles, ...profilesToAdd])].sort();
          const mergedCoordIds = [...new Set([...previousCoordIds, ...coordIdsToAdd])].sort();
          tx.update(candidateRef, { updatedAtIso: nowIso });
          queueAuditEventInTransaction(
            tx,
            buildAuditRecord({
              id: randomUUID(),
              eventType: "teacher.upsert",
              entityType: "teacher",
              entityId: dedupeCandidateId,
              actorUid: actor!.uid,
              actorRole: actor!.role,
              correlationId,
              occurredAtIso: nowIso,
              before: {
                ...existingTeacher,
                availableProfileCodes: previousProfiles,
                coordinatorIds: previousCoordIds
              },
              after: {
                ...existingTeacher,
                updatedAtIso: nowIso,
                availableProfileCodes: mergedProfiles,
                coordinatorIds: mergedCoordIds
              }
            })
          );
        }

        return {
          ok: true as const,
          created: false,
          linkedExisting: true,
          teacherId: dedupeCandidateId
        };
      }
    }

    const [existingProfilesSnap, existingCoordLinksSnap, activeAssignedHoursHundredths] = await Promise.all([
      parsed.data.id
        ? tx.get(db.collection("teacherAvailableProfiles").where("teacherId", "==", teacherId))
        : Promise.resolve(null),
      parsed.data.id
        ? tx.get(db.collection("coordinatorTeachers").where("teacherId", "==", teacherId))
        : Promise.resolve(null),
      parsed.data.id ? readActiveTeacherAssignmentHours(db, tx, teacherId) : 0
    ]);

    const previousCoordIds = existingCoordLinksSnap
      ? existingCoordLinksSnap.docs
          .map((doc) => String(doc.data().coordinatorId ?? ""))
          .filter(Boolean)
          .sort()
      : [];

    const effectiveCoordIdSet = hasExplicitCoordinatorLinks
      ? requestedCoordinatorSet
      : new Set([...previousCoordIds, ...(responsibleCoordinatorId ? [responsibleCoordinatorId] : [])]);
    const effectiveCoordinatorIds = [...effectiveCoordIdSet].sort();

    const coordSnaps = await Promise.all(
      effectiveCoordinatorIds.map((coordId) => tx.get(db.collection("coordinators").doc(coordId)))
    );
    if (coordSnaps.some((snap) => !snap.exists || snap.data()?.active !== true)) {
      return {
        ok: false as const,
        status: 400 as const,
        reason: "coordinator-not-found",
        error: "Uno o más coordinadores seleccionados no existen o están inactivos."
      };
    }

    if (!canSetTeacherMaxHours(maxHoursHundredths, activeAssignedHoursHundredths)) {
      return {
        ok: false as const,
        status: 409 as const,
        reason: "max-hours-below-assigned",
        error: "Las horas máximas no pueden quedar por debajo de las horas activas ya asignadas."
      };
    }

    const previousTeacher = existingTeacherSnap?.exists
      ? (existingTeacherSnap.data() as StoredTeacherDoc)
      : null;
    const previousProfiles = existingProfilesSnap
      ? existingProfilesSnap.docs
          .map((doc) => String(doc.data().profileCode ?? ""))
          .filter(Boolean)
          .sort()
      : [];

    const nowIso = new Date().toISOString();
    const storedTeacher: StoredTeacherDoc = {
      id: teacherId,
      name: parsed.data.name,
      normalizedName,
      email: normalizedEmail,
      notes: parsed.data.notes?.trim() || null,
      maxHoursHundredths,
      active: actorIsAdmin ? parsed.data.active : true,
      responsibleCoordinatorId,
      createdAtIso: previousTeacher?.createdAtIso ?? nowIso,
      updatedAtIso: nowIso
    };

    if (previousTeacher) {
      const oldNameLockId = teacherNameKey(previousTeacher.normalizedName);
      if (oldNameLockId !== newNameLockId) {
        tx.delete(db.collection("teacherNames").doc(oldNameLockId));
      }
    }

    tx.set(newNameLockRef, { teacherId });
    tx.set(teacherRef, storedTeacher);

    const nextProfileSet = new Set(availableProfileCodes);
    const prevProfileSet = new Set(previousProfiles);
    for (const doc of existingProfilesSnap?.docs ?? []) {
      const code = String(doc.data().profileCode ?? "");
      if (!nextProfileSet.has(code)) {
        tx.delete(doc.ref);
      }
    }
    for (const code of availableProfileCodes) {
      if (!prevProfileSet.has(code)) {
        tx.create(db.collection("teacherAvailableProfiles").doc(`${teacherId}__${code}`), {
          teacherId,
          profileCode: code,
          createdAtIso: nowIso
        });
      }
    }

    const nextCoordSet = new Set(effectiveCoordinatorIds);
    const prevCoordSet = new Set(previousCoordIds);
    for (const doc of existingCoordLinksSnap?.docs ?? []) {
      const coordId = String(doc.data().coordinatorId ?? "");
      if (!nextCoordSet.has(coordId)) {
        tx.delete(doc.ref);
      }
    }
    for (const coordId of effectiveCoordinatorIds) {
      if (!prevCoordSet.has(coordId)) {
        tx.set(db.collection("coordinatorTeachers").doc(`${coordId}__${teacherId}`), {
          coordinatorId: coordId,
          teacherId,
          createdAtIso: nowIso
        });
      }
    }

    queueAuditEventInTransaction(
      tx,
      buildAuditRecord({
        id: randomUUID(),
        eventType: "teacher.upsert",
        entityType: "teacher",
        entityId: teacherId,
        actorUid: actor!.uid,
        actorRole: actor!.role,
        correlationId,
        occurredAtIso: nowIso,
        before: previousTeacher
          ? {
              ...previousTeacher,
              availableProfileCodes: previousProfiles,
              coordinatorIds: previousCoordIds
            }
          : null,
        after: {
          ...storedTeacher,
          availableProfileCodes,
          coordinatorIds: effectiveCoordinatorIds
        }
      })
    );

    return { ok: true as const, created: !previousTeacher, linkedExisting: false, teacherId };
  });

  if (!txResult.ok) return txResult;

  const effectiveActor: ActorScope =
    actor && !actorIsAdmin
      ? { ...actor, teacherIds: [...new Set([...actor.teacherIds, txResult.teacherId])] }
      : actor;

  const refreshed = await listTeachers(effectiveActor);
  if (!refreshed.ok) return refreshed;
  const saved = refreshed.teachers.find((item) => item.id === txResult.teacherId);
  if (!saved) {
    return {
      ok: false,
      status: 404,
      reason: "teacher-not-found",
      error: "No se pudo recuperar el docente guardado."
    };
  }

  return {
    ok: true,
    created: txResult.created,
    linkedExisting: txResult.linkedExisting,
    teacher: saved
  };
}

export async function updateTeacherOperationalFields(
  actor: ActorScope,
  teacherId: string,
  rawInput: unknown,
  correlationId: string = randomUUID()
): Promise<{ ok: true; teacher: TeacherSummary } | TeacherFailure> {
  const authz = canUpdateTeacher(actor, { teacherId, changesGeneralFields: false });
  if (!authz.ok) return authzFailure(authz.reason);

  const parsed = operationalTeacherPatchSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      reason: "validation-error",
      error: parsed.error.issues.map((issue) => issue.message).join(" ")
    };
  }

  if (parsed.data.maxHours !== undefined && !isAdminRole(actor?.role)) {
    return authzFailure("forbidden-role");
  }

  let nextProfileCodes: string[] | undefined;
  if (parsed.data.availableProfileCodes !== undefined) {
    for (const rawCode of parsed.data.availableProfileCodes) {
      if (rawCode.trim() && !isValidProfileCode(rawCode)) {
        return {
          ok: false,
          status: 400,
          reason: "invalid-profile-code",
          error: "Uno o más códigos de perfil disponibles no tienen formato válido."
        };
      }
    }
    nextProfileCodes = uniqueValidProfileCodes(parsed.data.availableProfileCodes).sort();
  }

  const nextMaxHoursHundredths =
    parsed.data.maxHours !== undefined
      ? teacherMaxHoursToHundredths(parsed.data.maxHours)
      : undefined;

  const db = getAdminFirestore();
  const teacherRef = db.collection("teachers").doc(teacherId);

  const txResult = await db.runTransaction(async (tx) => {
    const teacherSnap = await tx.get(teacherRef);
    if (!teacherSnap.exists) {
      return {
        ok: false as const,
        status: 404 as const,
        reason: "teacher-not-found",
        error: "El docente seleccionado no existe."
      };
    }

    const profileSnaps = nextProfileCodes
      ? await Promise.all(
          nextProfileCodes.map((code) => tx.get(db.collection("teacherProfiles").doc(code)))
        )
      : [];
    if (profileSnaps.some((snap) => !snap.exists)) {
      return {
        ok: false as const,
        status: 400 as const,
        reason: "profile-not-found",
        error: "Uno o más perfiles seleccionados no existen."
      };
    }

    const [existingProfilesSnap, activeAssignedHoursHundredths] = await Promise.all([
      tx.get(db.collection("teacherAvailableProfiles").where("teacherId", "==", teacherId)),
      nextMaxHoursHundredths !== undefined ? readActiveTeacherAssignmentHours(db, tx, teacherId) : 0
    ]);

    const previousTeacher = teacherSnap.data() as StoredTeacherDoc;
    const previousProfiles = existingProfilesSnap.docs
      .map((doc) => String(doc.data().profileCode ?? ""))
      .filter(Boolean)
      .sort();

    const effectiveMaxHoursHundredths = nextMaxHoursHundredths ?? previousTeacher.maxHoursHundredths;
    if (nextMaxHoursHundredths !== undefined) {
      if (!canSetTeacherMaxHours(effectiveMaxHoursHundredths, activeAssignedHoursHundredths)) {
        return {
          ok: false as const,
          status: 409 as const,
          reason: "max-hours-below-assigned",
          error: "Las horas máximas no pueden quedar por debajo de las horas activas ya asignadas."
        };
      }
    }

    const nowIso = new Date().toISOString();
    const updatedTeacher: StoredTeacherDoc = {
      ...previousTeacher,
      maxHoursHundredths: effectiveMaxHoursHundredths,
      updatedAtIso: nowIso
    };

    tx.set(teacherRef, updatedTeacher);

    const finalProfiles = nextProfileCodes ?? previousProfiles;
    if (nextProfileCodes !== undefined) {
      const nextSet = new Set(nextProfileCodes);
      const prevSet = new Set(previousProfiles);
      for (const doc of existingProfilesSnap.docs) {
        const code = String(doc.data().profileCode ?? "");
        if (!nextSet.has(code)) {
          tx.delete(doc.ref);
        }
      }
      for (const code of nextProfileCodes) {
        if (!prevSet.has(code)) {
          tx.create(db.collection("teacherAvailableProfiles").doc(`${teacherId}__${code}`), {
            teacherId,
            profileCode: code,
            createdAtIso: nowIso
          });
        }
      }
    }

    const eventType =
      nextMaxHoursHundredths === undefined && nextProfileCodes !== undefined
        ? "teacher.profiles.replace"
        : "teacher.upsert";

    queueAuditEventInTransaction(
      tx,
      buildAuditRecord({
        id: randomUUID(),
        eventType,
        entityType: "teacher",
        entityId: teacherId,
        actorUid: actor!.uid,
        actorRole: actor!.role,
        correlationId,
        occurredAtIso: nowIso,
        before: {
          ...previousTeacher,
          availableProfileCodes: previousProfiles
        },
        after: {
          ...updatedTeacher,
          availableProfileCodes: finalProfiles
        }
      })
    );

    return { ok: true as const };
  });

  if (!txResult.ok) return txResult;

  const refreshed = await listTeachers(actor);
  if (!refreshed.ok) return refreshed;
  const saved = refreshed.teachers.find((item) => item.id === teacherId);
  if (!saved) {
    return {
      ok: false,
      status: 404,
      reason: "teacher-not-found",
      error: "No se pudo recuperar el docente actualizado."
    };
  }

  return { ok: true, teacher: saved };
}
