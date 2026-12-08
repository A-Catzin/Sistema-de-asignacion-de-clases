import "server-only";

import {
  assertActiveActor,
  type ActorScope,
  type GroupStatus,
  type Modality,
  type Shift
} from "@/domain/auth/authorization-policy";
import {
  evaluateIncompleteData,
  type IncompleteAssignmentInput,
  type IncompleteDataResult,
  type IncompleteGroupInput,
  type IncompleteGroupSubjectInput,
  type IncompleteSubjectInput,
  type IncompleteTeacherInput
} from "@/domain/reports/incomplete-data";
import { type ScheduleModule } from "@/domain/schedules/schedule-catalog";
import { readActiveCycleId } from "@/application/cycles/active-cycle";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { getDocsById, queryWhereIn } from "@/infrastructure/firebase/query-utils";
import { isAdminRole } from "@/lib/auth/session-policy";

export type IncompleteDataFailure = {
  ok: false;
  status: 401 | 403;
  reason: string;
  error: string;
};

export async function getIncompleteData(
  actor: ActorScope
): Promise<({ ok: true } & IncompleteDataResult) | IncompleteDataFailure> {
  const authz = assertActiveActor(actor);
  if (!authz.ok) {
    return {
      ok: false,
      status: authz.reason === "unauthenticated-or-inactive" ? 401 : 403,
      reason: authz.reason,
      error: "No autorizado para consultar datos incompletos."
    };
  }

  const db = getAdminFirestore();
  const isAdmin = isAdminRole(actor!.role);
  const allowedCareerIds = new Set(actor!.careerIds);
  const allowedTeacherIds = new Set(actor!.teacherIds);
  // Groups, group subjects and teaching load are checked for the active cycle only;
  // past cycles would add noise and grow the reads with every cycle.
  const activeCycleId = await readActiveCycleId(db);

  type DocLike = { id: string; data: () => Record<string, unknown> };
  let teacherDocs: DocLike[];
  let teacherProfileDocs: DocLike[];
  let subjectDocs: DocLike[];
  let subjectReqDocs: DocLike[];
  let careerDocs: DocLike[];
  let groupDocs: DocLike[];
  let groupSubjectDocs: DocLike[];
  let assignmentDocs: DocLike[];
  let blockDocs: DocLike[];
  let coordCareerDocs: DocLike[];
  let coordinatorDocs: DocLike[];

  if (isAdmin) {
    const [
      teachersSnap,
      teacherProfilesSnap,
      subjectsSnap,
      subjectReqsSnap,
      careersSnap,
      groupsSnap,
      assignmentsSnap,
      blocksSnap,
      coordCareersSnap,
      coordinatorsSnap
    ] = await Promise.all([
      db.collection("teachers").get(),
      db.collection("teacherAvailableProfiles").get(),
      db.collection("subjects").get(),
      db.collection("subjectRequirements").get(),
      db.collection("careers").get(),
      activeCycleId
        ? db.collection("groups").where("cycleId", "==", activeCycleId).get().then((snap) => snap.docs)
        : [],
      activeCycleId
        ? db
            .collection("assignments")
            .where("cycleId", "==", activeCycleId)
            .where("status", "==", "active")
            .get()
            .then((snap) => snap.docs)
        : [],
      db.collection("scheduleBlocks").get(),
      db.collection("coordinatorCareers").get(),
      db.collection("coordinators").get()
    ]);

    teacherDocs = teachersSnap.docs;
    teacherProfileDocs = teacherProfilesSnap.docs;
    subjectDocs = subjectsSnap.docs;
    subjectReqDocs = subjectReqsSnap.docs;
    careerDocs = careersSnap.docs;
    groupDocs = groupsSnap;
    groupSubjectDocs = await queryWhereIn(
      db.collection("groupSubjects"),
      "groupId",
      groupsSnap.map((doc) => doc.id)
    );
    assignmentDocs = assignmentsSnap;
    blockDocs = blocksSnap.docs;
    coordCareerDocs = coordCareersSnap.docs;
    coordinatorDocs = coordinatorsSnap.docs;
  } else {
    const scopedCareerIds = actor!.careerIds;
    const scopedTeacherIds = actor!.teacherIds;

    const [
      scopedTeachers,
      scopedTeacherProfiles,
      scopedSubjects,
      scopedCareers,
      scopedGroups,
      coordCareersSnap,
      coordinatorsSnap
    ] = await Promise.all([
      getDocsById(db, "teachers", scopedTeacherIds),
      queryWhereIn(db.collection("teacherAvailableProfiles"), "teacherId", scopedTeacherIds),
      queryWhereIn(db.collection("subjects"), "careerId", scopedCareerIds),
      getDocsById(db, "careers", scopedCareerIds),
      activeCycleId
        ? queryWhereIn(db.collection("groups"), "careerId", scopedCareerIds, (q) =>
            q.where("cycleId", "==", activeCycleId)
          )
        : [],
      db.collection("coordinatorCareers").get(),
      db.collection("coordinators").get()
    ]);

    const scopedSubjectIds = scopedSubjects.map((doc) => doc.id);
    const scopedGroupIds = scopedGroups.map((doc) => doc.id);

    const [scopedSubjectReqs, scopedGroupSubjects, byTeacherAsg, byGroupAsg] = await Promise.all([
      queryWhereIn(db.collection("subjectRequirements"), "subjectId", scopedSubjectIds),
      queryWhereIn(db.collection("groupSubjects"), "groupId", scopedGroupIds),
      activeCycleId
        ? queryWhereIn(db.collection("assignments"), "teacherId", scopedTeacherIds, (q) =>
            q.where("cycleId", "==", activeCycleId).where("status", "==", "active")
          )
        : [],
      queryWhereIn(db.collection("assignments"), "groupId", scopedGroupIds, (q) =>
        q.where("status", "==", "active")
      )
    ]);

    const mergedAsg = new Map<string, DocLike>();
    for (const doc of [...byTeacherAsg, ...byGroupAsg]) {
      mergedAsg.set(doc.id, doc);
    }
    assignmentDocs = [...mergedAsg.values()];

    const blockIds = new Set<string>();
    const extraTeacherIds = new Set<string>();
    const loadedTeacherIds = new Set(scopedTeachers.map((doc) => doc.id));
    for (const doc of assignmentDocs) {
      const data = doc.data();
      if (typeof data.scheduleBlockId === "string" && data.scheduleBlockId) {
        blockIds.add(data.scheduleBlockId);
      }
      if (
        typeof data.teacherId === "string" &&
        data.teacherId &&
        !loadedTeacherIds.has(data.teacherId)
      ) {
        extraTeacherIds.add(data.teacherId);
      }
    }

    const [scopedBlocks, extraTeachers, extraTeacherProfiles] = await Promise.all([
      getDocsById(db, "scheduleBlocks", [...blockIds]),
      getDocsById(db, "teachers", [...extraTeacherIds]),
      queryWhereIn(db.collection("teacherAvailableProfiles"), "teacherId", [...extraTeacherIds])
    ]);

    teacherDocs = [...scopedTeachers, ...extraTeachers];
    teacherProfileDocs = [...scopedTeacherProfiles, ...extraTeacherProfiles];
    subjectDocs = scopedSubjects;
    subjectReqDocs = scopedSubjectReqs;
    careerDocs = scopedCareers;
    groupDocs = scopedGroups;
    groupSubjectDocs = scopedGroupSubjects;
    blockDocs = scopedBlocks;
    coordCareerDocs = coordCareersSnap.docs;
    coordinatorDocs = coordinatorsSnap.docs;
  }

  const coordinatorNameById = new Map<string, string>(
    coordinatorDocs.map((doc) => [doc.id, String(doc.data().name ?? doc.id)])
  );

  const careerCoordinatorByCareerId = new Map<string, { id: string; name: string }>();
  for (const doc of coordCareerDocs) {
    const careerId = String(doc.data().careerId ?? "");
    const coordinatorId = String(doc.data().coordinatorId ?? "");
    if (!careerId || !coordinatorId) continue;
    careerCoordinatorByCareerId.set(careerId, {
      id: coordinatorId,
      name: coordinatorNameById.get(coordinatorId) ?? coordinatorId
    });
  }

  const careerLabelById = new Map<string, string>(
    careerDocs.map((doc) => {
      const data = doc.data();
      return [doc.id, String(data.code ?? data.name ?? doc.id)];
    })
  );

  const teacherProfilesById = new Map<string, string[]>();
  for (const doc of teacherProfileDocs) {
    const teacherId = String(doc.data().teacherId ?? "");
    const profileCode = String(doc.data().profileCode ?? "");
    if (!teacherId || !profileCode) continue;
    const list = teacherProfilesById.get(teacherId) ?? [];
    list.push(profileCode);
    teacherProfilesById.set(teacherId, list);
  }

  const subjectReqsById = new Map<string, string[]>();
  for (const doc of subjectReqDocs) {
    const subjectId = String(doc.data().subjectId ?? "");
    const profileCode = String(doc.data().profileCode ?? "");
    if (!subjectId || !profileCode) continue;
    const list = subjectReqsById.get(subjectId) ?? [];
    list.push(profileCode);
    subjectReqsById.set(subjectId, list);
  }

  const activeAssignedByTeacherId = new Map<string, number>();
  for (const doc of assignmentDocs) {
    const data = doc.data();
    const teacherId = typeof data.teacherId === "string" ? data.teacherId : "";
    const hours = Number(data.assignedHoursHundredths ?? 0);
    if (!teacherId || !Number.isFinite(hours) || hours <= 0) continue;
    activeAssignedByTeacherId.set(
      teacherId,
      (activeAssignedByTeacherId.get(teacherId) ?? 0) + hours
    );
  }

  const teacherMap = new Map<string, Record<string, unknown>>(
    teacherDocs.map((doc) => [doc.id, doc.data()])
  );
  const teachers: IncompleteTeacherInput[] = teacherDocs
    .filter((doc) => isAdmin || allowedTeacherIds.has(doc.id))
    .map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        name: String(data.name ?? doc.id),
        email: typeof data.email === "string" && data.email.trim() ? data.email : null,
        maxHoursHundredths: Number(data.maxHoursHundredths ?? 0),
        activeAssignedHoursHundredths: activeAssignedByTeacherId.get(doc.id) ?? 0,
        active: data.active === true,
        responsibleCoordinatorId:
          typeof data.responsibleCoordinatorId === "string" && data.responsibleCoordinatorId
            ? data.responsibleCoordinatorId
            : null,
        availableProfileCodes: teacherProfilesById.get(doc.id) ?? []
      };
    });

  const subjectMap = new Map<string, Record<string, unknown>>(
    subjectDocs.map((doc) => [doc.id, doc.data()])
  );
  const subjects: IncompleteSubjectInput[] = subjectDocs
    .filter((doc) => isAdmin || allowedCareerIds.has(String(doc.data().careerId ?? "")))
    .map((doc) => {
      const data = doc.data();
      const careerId = String(data.careerId ?? "");
      return {
        id: doc.id,
        careerId,
        careerLabel: careerLabelById.get(careerId),
        quarter: Number(data.quarter ?? 0),
        name: String(data.name ?? doc.id),
        normalizedName: String(data.normalizedName ?? data.name ?? doc.id),
        defaultHoursHundredths: Number(data.defaultHoursHundredths ?? 0),
        active: data.active === true,
        requiredProfileCodes: subjectReqsById.get(doc.id) ?? []
      };
    });

  const groupSubjectsByGroupId = new Map<string, IncompleteGroupSubjectInput[]>();
  const groupSubjectMap = new Map<string, Record<string, unknown>>();
  for (const doc of groupSubjectDocs) {
    const data = doc.data();
    groupSubjectMap.set(doc.id, data);
    if (data.status !== "active") continue;
    const groupId = String(data.groupId ?? "");
    const subjectId = String(data.subjectId ?? "");
    if (!groupId) continue;
    const subject = subjectMap.get(subjectId);
    const list = groupSubjectsByGroupId.get(groupId) ?? [];
    list.push({
      id: doc.id,
      subjectName: String(subject?.name ?? data.subjectCode ?? "Materia"),
      requiredProfileCode:
        typeof data.requiredProfileCode === "string" ? data.requiredProfileCode : null,
      catalogRequiredProfileCodes: subjectReqsById.get(subjectId) ?? []
    });
    groupSubjectsByGroupId.set(groupId, list);
  }

  const groupMap = new Map<string, Record<string, unknown>>(
    groupDocs.map((doc) => [doc.id, doc.data()])
  );
  const groups: IncompleteGroupInput[] = groupDocs
    .filter((doc) => isAdmin || allowedCareerIds.has(String(doc.data().careerId ?? "")))
    .map((doc) => {
      const data = doc.data();
      const careerId = String(data.careerId ?? "");
      return {
        id: doc.id,
        careerId,
        careerLabel: careerLabelById.get(careerId),
        name: String(data.name ?? doc.id),
        quarter: Number(data.quarter ?? 0),
        modality: String(data.modality ?? "escolarizado") as Modality,
        shift: String(data.shift ?? "matutino") as Shift,
        status: String(data.status ?? "draft") as GroupStatus,
        classroomId:
          typeof data.classroomId === "string" && data.classroomId ? data.classroomId : null,
        groupSubjects: groupSubjectsByGroupId.get(doc.id) ?? []
      };
    });

  const blockMap = new Map<string, Record<string, unknown>>(
    blockDocs.map((doc) => [doc.id, doc.data()])
  );

  const assignments: IncompleteAssignmentInput[] = assignmentDocs
    .filter((doc) => {
      const data = doc.data();
      const group = groupMap.get(String(data.groupId ?? ""));
      const careerId = String(group?.careerId ?? data.careerId ?? "");
      return isAdmin || allowedCareerIds.has(careerId);
    })
    .map((doc) => {
      const data = doc.data();
      const groupId = String(data.groupId ?? "");
      const group = groupMap.get(groupId);
      const careerId = String(group?.careerId ?? data.careerId ?? "");
      const teacherId = typeof data.teacherId === "string" ? data.teacherId : null;
      const teacher = teacherId ? teacherMap.get(teacherId) : undefined;
      const subjectId = String(data.subjectId ?? "");
      const subject = subjectMap.get(subjectId);
      const groupSubject = groupSubjectMap.get(`${groupId}__${subjectId}`);
      const blockId = typeof data.scheduleBlockId === "string" ? data.scheduleBlockId : null;
      const block = blockId ? blockMap.get(blockId) : undefined;
      const effectiveClassroomId =
        typeof data.classroomId === "string" && data.classroomId
          ? data.classroomId
          : typeof group?.classroomId === "string" && group.classroomId
            ? group.classroomId
            : null;

      return {
        id: doc.id,
        groupId,
        groupName: String(group?.name ?? groupId),
        groupModality:
          typeof group?.modality === "string" ? (group.modality as Modality) : undefined,
        careerId,
        careerLabel: careerLabelById.get(careerId),
        quarter: Number(group?.quarter ?? 0),
        teacherId,
        teacherName: teacher ? String(teacher.name ?? teacherId) : null,
        teacherActive: teacher?.active === true,
        teacherMaxHoursHundredths: Number(teacher?.maxHoursHundredths ?? 0),
        teacherActiveAssignedHoursHundredths: teacherId
          ? (activeAssignedByTeacherId.get(teacherId) ?? 0)
          : 0,
        teacherProfileCodes: teacherId ? (teacherProfilesById.get(teacherId) ?? []) : [],
        subjectName: String(subject?.name ?? data.subjectCode ?? "Materia"),
        groupSubjectRequiredProfileCode:
          typeof groupSubject?.requiredProfileCode === "string"
            ? groupSubject.requiredProfileCode
            : null,
        requiredProfileCodes: subjectReqsById.get(subjectId) ?? [],
        scheduleBlockId: blockId,
        dayOfWeek:
          typeof data.dayOfWeek === "number"
            ? data.dayOfWeek
            : typeof block?.dayOfWeek === "number"
              ? block.dayOfWeek
              : null,
        startMinute:
          typeof data.startMinute === "number"
            ? data.startMinute
            : typeof block?.startMinute === "number"
              ? block.startMinute
              : null,
        endMinute:
          typeof data.endMinute === "number"
            ? data.endMinute
            : typeof block?.endMinute === "number"
              ? block.endMinute
              : null,
        module: Number(data.module ?? block?.module ?? 0) as ScheduleModule,
        effectiveClassroomId
      };
    });

  const evaluated = evaluateIncompleteData({
    teachers,
    subjects,
    groups,
    assignments,
    careerCoordinatorByCareerId,
    coordinatorNameById
  });

  return { ok: true, ...evaluated };
}
