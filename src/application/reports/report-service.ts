import "server-only";

import {
  assertActiveActor,
  canReadCareer,
  type ActorScope
} from "@/domain/auth/authorization-policy";
import { type ReportRow } from "@/domain/reports/csv";
import {
  formatMinutesToHhMm,
  WEEKDAYS
} from "@/domain/schedules/schedule-catalog";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { isAdminRole } from "@/lib/auth/session-policy";

export type ReportGroupOption = Readonly<{
  id: string;
  name: string;
  careerCode: string;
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
  options?: Readonly<{ groupId?: string }>
): Promise<{ ok: true; rows: ReportRow[]; groups: ReportGroupOption[] } | ReportFailure> {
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

  if (actor!.role === "coordinator" && actor!.careerIds.length === 0) {
    return { ok: true, rows: [], groups: [] };
  }

  const assignmentsQuery = groupIdFilter
    ? db
        .collection("assignments")
        .where("groupId", "==", groupIdFilter)
        .where("status", "==", "active")
    : db.collection("assignments").where("status", "==", "active");

  const [
    assignmentsSnap,
    groupsSnap,
    cyclesSnap,
    careersSnap,
    subjectsSnap,
    teachersSnap,
    blocksSnap,
    classroomsSnap
  ] = await Promise.all([
    assignmentsQuery.get(),
    db.collection("groups").get(),
    db.collection("academicCycles").get(),
    db.collection("careers").get(),
    db.collection("subjects").get(),
    db.collection("teachers").get(),
    db.collection("scheduleBlocks").get(),
    db.collection("classrooms").get()
  ]);

  const allowedCareers = new Set(actor!.careerIds);
  const groupMap = new Map<string, Record<string, unknown>>();
  for (const doc of groupsSnap.docs) {
    groupMap.set(doc.id, doc.data());
  }
  const cycleMap = new Map<string, Record<string, unknown>>(
    cyclesSnap.docs.map((doc) => [doc.id, doc.data()])
  );
  const careerMap = new Map<string, Record<string, unknown>>(
    careersSnap.docs.map((doc) => [doc.id, doc.data()])
  );
  const subjectMap = new Map<string, Record<string, unknown>>(
    subjectsSnap.docs.map((doc) => [doc.id, doc.data()])
  );
  const teacherMap = new Map<string, Record<string, unknown>>(
    teachersSnap.docs.map((doc) => [doc.id, doc.data()])
  );
  const blockMap = new Map<string, Record<string, unknown>>(
    blocksSnap.docs.map((doc) => [doc.id, doc.data()])
  );
  const classroomMap = new Map<string, Record<string, unknown>>(
    classroomsSnap.docs.map((doc) => [doc.id, doc.data()])
  );

  const groups: ReportGroupOption[] = groupsSnap.docs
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

  const sortedAssignments = assignmentsSnap.docs
    .map((doc) => ({ id: doc.id, data: doc.data() }))
    .filter(({ data }) => {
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

  return { ok: true, rows, groups };
}
