import "server-only";

import {
  assertActiveActor,
  canReadCareer,
  canReadTeacher,
  type ActorScope
} from "@/domain/auth/authorization-policy";
import { type ReportRow } from "@/domain/reports/csv";
import {
  formatMinutesToHhMm,
  WEEKDAYS
} from "@/domain/schedules/schedule-catalog";
import { readActiveCycleId } from "@/application/cycles/active-cycle";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { getDocsById, queryWhereIn } from "@/infrastructure/firebase/query-utils";
import { isAdminRole } from "@/lib/auth/session-policy";

export type ReportGroupOption = Readonly<{
  id: string;
  name: string;
  careerCode: string;
  status: string;
}>;

export type ReportTeacherOption = Readonly<{
  id: string;
  name: string;
}>;

export type ReportCycleOption = Readonly<{
  id: string;
  code: string;
  name: string;
  status: string;
}>;

export type ReportFailure = {
  ok: false;
  status: 401 | 403 | 404;
  reason: string;
  error: string;
};

const DAY_LABELS = new Map<number, string>(WEEKDAYS.map((day) => [day.value, day.short]));

function formatSlotTime(
  blockData: Record<string, unknown> | undefined,
  assignmentData: Record<string, unknown>
): { dayLabel: string; timeRange: string } {
  const dayNumber = Number(assignmentData.dayOfWeek ?? blockData?.dayOfWeek ?? 0);
  const dayLabel = DAY_LABELS.get(dayNumber) ?? (dayNumber > 0 ? String(dayNumber) : "");

  if (typeof blockData?.startsAt === "string" && typeof blockData?.endsAt === "string") {
    return { dayLabel, timeRange: `${blockData.startsAt}-${blockData.endsAt}` };
  }

  const startMinute = Number(assignmentData.startMinute);
  const endMinute = Number(assignmentData.endMinute);
  if (
    Number.isInteger(startMinute) &&
    Number.isInteger(endMinute) &&
    startMinute >= 0 &&
    startMinute < endMinute &&
    endMinute <= 1440
  ) {
    const startText = formatMinutesToHhMm(startMinute);
    const endText = endMinute === 1440 ? "24:00" : formatMinutesToHhMm(endMinute);
    return { dayLabel, timeRange: `${startText}-${endText}` };
  }

  return { dayLabel, timeRange: "" };
}

export async function getReportData(
  actor: ActorScope,
  options?: Readonly<{ groupId?: string; teacherId?: string; cycleId?: string }>
): Promise<
  | {
      ok: true;
      rows: ReportRow[];
      groups: ReportGroupOption[];
      teachers: ReportTeacherOption[];
      cycles: ReportCycleOption[];
      selectedCycleId: string | null;
    }
  | ReportFailure
> {
  const authz = assertActiveActor(actor);
  if (!authz.ok) {
    return {
      ok: false,
      status: authz.reason === "unauthenticated-or-inactive" ? 401 : 403,
      reason: authz.reason,
      error: "No autorizado para consultar reportes."
    };
  }

  const db = getAdminFirestore();
  const groupIdFilter = options?.groupId?.trim() || undefined;
  const teacherIdFilter = options?.teacherId?.trim() || undefined;
  const cycleIdFilter = options?.cycleId?.trim() || undefined;
  let targetGroupCycleId: string | undefined;

  if (groupIdFilter) {
    const targetGroupSnap = await db.collection("groups").doc(groupIdFilter).get();
    if (!targetGroupSnap.exists) {
      return {
        ok: false,
        status: 404,
        reason: "group-not-found",
        error: "El grupo solicitado no existe."
      };
    }
    const targetCareerId = String(targetGroupSnap.data()?.careerId ?? "");
    targetGroupCycleId = String(targetGroupSnap.data()?.cycleId ?? "") || undefined;
    const careerAuthz = canReadCareer(actor, targetCareerId);
    if (!careerAuthz.ok) {
      return {
        ok: false,
        status: 403,
        reason: careerAuthz.reason,
        error: "No tienes permiso para exportar o consultar este grupo."
      };
    }
  }

  if (teacherIdFilter) {
    const teacherAuthz = canReadTeacher(actor, teacherIdFilter);
    if (!teacherAuthz.ok) {
      return {
        ok: false,
        status: 403,
        reason: teacherAuthz.reason,
        error: "No tienes permiso para exportar o consultar ese docente."
      };
    }
    const targetTeacherSnap = await db.collection("teachers").doc(teacherIdFilter).get();
    if (!targetTeacherSnap.exists) {
      return {
        ok: false,
        status: 404,
        reason: "teacher-not-found",
        error: "El docente solicitado no existe."
      };
    }
  }

  // Reports read one cycle at a time: the requested one, the filtered group's,
  // or the active cycle. Reading every cycle would grow with the history.
  const cycleListDocs = (await db.collection("academicCycles").get()).docs;
  let selectedCycleId: string | null;
  if (cycleIdFilter) {
    if (!cycleListDocs.some((doc) => doc.id === cycleIdFilter)) {
      return {
        ok: false,
        status: 404,
        reason: "cycle-not-found",
        error: "El ciclo solicitado no existe."
      };
    }
    selectedCycleId = cycleIdFilter;
  } else {
    selectedCycleId = targetGroupCycleId ?? (await readActiveCycleId(db));
  }

  const cycles: ReportCycleOption[] = cycleListDocs
    .map((doc) => {
      const data = doc.data();
      return {
        id: doc.id,
        code: String(data.code ?? doc.id),
        name: String(data.name ?? data.code ?? doc.id),
        status: String(data.status ?? "")
      };
    })
    .sort((a, b) => b.code.localeCompare(a.code, "es"));

  if ((actor!.role === "coordinator" && actor!.careerIds.length === 0) || !selectedCycleId) {
    return { ok: true, rows: [], groups: [], teachers: [], cycles, selectedCycleId };
  }
  const cycleId = selectedCycleId;

  const isAdmin = isAdminRole(actor!.role);
  const allowedCareers = new Set(actor!.careerIds);

  type DocLike = { id: string; data: () => Record<string, unknown> };
  let assignmentDocs: DocLike[];
  let groupDocs: DocLike[];
  let careerDocs: DocLike[];
  let subjectDocs: DocLike[];
  let teacherDocs: DocLike[];
  let blockDocs: DocLike[];
  let classroomDocs: DocLike[];

  const groupsPromise: Promise<DocLike[]> = isAdmin
    ? db.collection("groups").where("cycleId", "==", cycleId).get().then((snap) => snap.docs)
    : queryWhereIn(db.collection("groups"), "careerId", actor!.careerIds, (q) =>
        q.where("cycleId", "==", cycleId)
      );

  if (groupIdFilter) {
    const [assignmentsSnap, scopedGroups] = await Promise.all([
      db
        .collection("assignments")
        .where("groupId", "==", groupIdFilter)
        .where("status", "==", "active")
        .get(),
      groupsPromise
    ]);
    assignmentDocs = assignmentsSnap.docs;
    groupDocs = scopedGroups;
  } else if (isAdmin) {
    const [assignmentsSnap, scopedGroups] = await Promise.all([
      db
        .collection("assignments")
        .where("cycleId", "==", cycleId)
        .where("status", "==", "active")
        .get(),
      groupsPromise
    ]);
    assignmentDocs = assignmentsSnap.docs;
    groupDocs = scopedGroups;
  } else {
    groupDocs = await groupsPromise;
    assignmentDocs = await queryWhereIn(
      db.collection("assignments"),
      "groupId",
      groupDocs.map((doc) => doc.id),
      (q) => q.where("status", "==", "active")
    );
  }

  const careerIds = new Set<string>();
  const subjectIds = new Set<string>();
  const teacherIds = new Set<string>(isAdmin ? [] : actor!.teacherIds);
  const blockIds = new Set<string>();
  const classroomIds = new Set<string>();

  for (const doc of groupDocs) {
    const data = doc.data();
    if (typeof data.careerId === "string" && data.careerId) careerIds.add(data.careerId);
    if (typeof data.classroomId === "string" && data.classroomId) classroomIds.add(data.classroomId);
  }

  for (const doc of assignmentDocs) {
    const data = doc.data();
    if (typeof data.careerId === "string" && data.careerId) careerIds.add(data.careerId);
    if (typeof data.subjectId === "string" && data.subjectId) subjectIds.add(data.subjectId);
    if (typeof data.teacherId === "string" && data.teacherId) teacherIds.add(data.teacherId);
    if (typeof data.scheduleBlockId === "string" && data.scheduleBlockId) {
      blockIds.add(data.scheduleBlockId);
    }
    if (typeof data.classroomId === "string" && data.classroomId) {
      classroomIds.add(data.classroomId);
    }
  }

  // Administrators filter by any teacher, so they still need the teacher catalog.
  const teachersPromise: Promise<DocLike[]> = isAdmin
    ? db.collection("teachers").get().then((snap) => snap.docs)
    : getDocsById(db, "teachers", [...teacherIds]);

  [careerDocs, subjectDocs, teacherDocs, blockDocs, classroomDocs] = await Promise.all([
    getDocsById(db, "careers", [...careerIds]),
    getDocsById(db, "subjects", [...subjectIds]),
    teachersPromise,
    getDocsById(db, "scheduleBlocks", [...blockIds]),
    getDocsById(db, "classrooms", [...classroomIds])
  ]);

  const groupMap = new Map<string, Record<string, unknown>>();
  for (const doc of groupDocs) {
    groupMap.set(doc.id, doc.data());
  }
  const cycleMap = new Map<string, Record<string, unknown>>(
    cycleListDocs.map((doc) => [doc.id, doc.data()])
  );
  const careerMap = new Map<string, Record<string, unknown>>(
    careerDocs.map((doc) => [doc.id, doc.data()])
  );
  const subjectMap = new Map<string, Record<string, unknown>>(
    subjectDocs.map((doc) => [doc.id, doc.data()])
  );
  const teacherMap = new Map<string, Record<string, unknown>>(
    teacherDocs.map((doc) => [doc.id, doc.data()])
  );
  const blockMap = new Map<string, Record<string, unknown>>(
    blockDocs.map((doc) => [doc.id, doc.data()])
  );
  const classroomMap = new Map<string, Record<string, unknown>>(
    classroomDocs.map((doc) => [doc.id, doc.data()])
  );

  const groups: ReportGroupOption[] = groupDocs
    .map((doc) => {
      const data = doc.data();
      const careerId = String(data.careerId ?? "");
      const status = String(data.status ?? "");
      if (!isAdminRole(actor!.role) && !allowedCareers.has(careerId)) {
        return null;
      }
      if (status === "archived") {
        return null;
      }
      const careerCode = String(careerMap.get(careerId)?.code ?? "");
      return {
        id: doc.id,
        name: String(data.name ?? doc.id),
        careerCode,
        status
      };
    })
    .filter((item): item is ReportGroupOption => item !== null)
    .sort((a, b) => a.name.localeCompare(b.name));

  const sortedAssignments = assignmentDocs
    .map((doc) => ({ id: doc.id, data: doc.data() }))
    .filter(({ data }) => {
      if (teacherIdFilter && String(data.teacherId ?? "") !== teacherIdFilter) return false;
      const groupId = String(data.groupId ?? "");
      const group = groupMap.get(groupId);
      if (!group) return false;
      const careerId = String(group.careerId ?? "");
      return isAdminRole(actor!.role) || allowedCareers.has(careerId);
    })
    .sort((a, b) => {
      const leftCreated = String(a.data.createdAtIso ?? "");
      const rightCreated = String(b.data.createdAtIso ?? "");
      return leftCreated.localeCompare(rightCreated) || a.id.localeCompare(b.id);
    });

  const rows: ReportRow[] = sortedAssignments.map(({ data }) => {
    const group = groupMap.get(String(data.groupId ?? ""))!;
    const cycle = cycleMap.get(String(group.cycleId ?? data.cycleId ?? ""));
    const career = careerMap.get(String(group.careerId ?? data.careerId ?? ""));
    const subject = subjectMap.get(String(data.subjectId ?? ""));
    const teacher = teacherMap.get(String(data.teacherId ?? ""));
    const block = blockMap.get(String(data.scheduleBlockId ?? ""));
    const effectiveClassroomId =
      typeof data.classroomId === "string" && data.classroomId
        ? data.classroomId
        : typeof group.classroomId === "string" && group.classroomId
          ? group.classroomId
          : null;
    const classroom = effectiveClassroomId ? classroomMap.get(effectiveClassroomId) : undefined;
    const { dayLabel, timeRange } = formatSlotTime(block, data);

    return {
      ciclo: String(cycle?.code ?? ""),
      carrera: String(career?.code ?? ""),
      grupo: String(group.name ?? ""),
      modalidad: String(group.modality ?? ""),
      turno: String(group.shift ?? ""),
      materia: String(subject?.name ?? data.subjectCode ?? ""),
      docente: String(teacher?.name ?? data.teacherName ?? ""),
      dia: dayLabel,
      hora: timeRange,
      aula: String(classroom?.name ?? "")
    };
  });

  const allowedTeacherIds = new Set(actor!.teacherIds);
  const teachers: ReportTeacherOption[] = teacherDocs
    .map((doc) => {
      const data = doc.data();
      if (data.active !== true) return null;
      if (!isAdmin && !allowedTeacherIds.has(doc.id)) return null;
      return { id: doc.id, name: String(data.name ?? doc.id) };
    })
    .filter((item): item is ReportTeacherOption => item !== null)
    .sort((a, b) => a.name.localeCompare(b.name, "es"));

  return { ok: true, rows, groups, teachers, cycles, selectedCycleId };
}
