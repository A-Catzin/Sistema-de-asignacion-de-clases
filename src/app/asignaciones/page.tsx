import Link from "next/link";
import { redirect } from "next/navigation";
import { listCareers, listSubjects, listTeacherProfiles } from "@/application/academic/offer-service";
import { listClassrooms, listScheduleBlocks, listScheduleTemplates } from "@/application/schedules/schedule-service";
import { listTeachers } from "@/application/teachers/teacher-service";
import type { GroupStatus, Modality, Shift } from "@/domain/auth/authorization-policy";
import {
  InteractiveAssignmentsBoard,
  type BoardAssignment,
  type BoardBlock,
  type BoardGroup,
  type BoardGroupSubject,
  type BoardSubject,
  type BoardTeacher,
} from "@/features/assignments/interactive-assignments-board";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { getDocsById, queryWhereIn } from "@/infrastructure/firebase/query-utils";
import { requireModuleAccess } from "@/lib/auth/server-scope";
import { isAdminRole } from "@/lib/auth/session-policy";

export const dynamic = "force-dynamic";

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function AssignmentsWorkspacePage({ searchParams }: { searchParams: Search }) {
  const scope = await requireModuleAccess("asignaciones");
  if (!scope.ok) {
    if (scope.status === 403 && scope.reason === "module-blocked") redirect("/dashboard?notice=module-blocked");
    redirect(scope.status === 401 && scope.reason === "missing-session" ? "/login" : "/api/auth/clear");
  }

  const { actor } = scope;
  const params = await searchParams;
  const value = (key: string) => (typeof params[key] === "string" ? params[key] : "");

  const [careersRes, teachersRes, profilesRes, roomsRes, templatesRes, blocksRes] = await Promise.all([
    listCareers(actor),
    listTeachers(actor),
    listTeacherProfiles(actor),
    listClassrooms(actor, { includeInactive: false }),
    listScheduleTemplates(actor, { includeInactive: false }),
    listScheduleBlocks(actor, { includeInactive: false }),
  ]);

  if (
    !careersRes.ok ||
    !teachersRes.ok ||
    !profilesRes.ok ||
    !roomsRes.ok ||
    !templatesRes.ok ||
    !blocksRes.ok
  ) {
    throw new Error("No se pudieron consultar los catálogos de asignación.");
  }

  const careers = careersRes.careers.filter((c) => c.active).map((c) => ({
    id: c.id,
    code: c.code,
    name: c.name,
  }));
  const careerIds = careers.map((c) => c.id);
  const ownCareerIdSet = new Set(careerIds);

  const teachers: BoardTeacher[] = teachersRes.teachers
    .filter((t) => t.active)
    .map((t) => ({
      id: t.id,
      name: t.name,
      email: t.email,
      assignedHoursHundredths: t.assignedHoursHundredths,
      maxHoursHundredths: t.maxHoursHundredths,
      availableHoursHundredths: t.availableHoursHundredths,
      profileCodes: [...t.availableProfileCodes],
    }));
  const visibleTeacherIds = teachers.map((t) => t.id);
  const visibleTeacherIdSet = new Set(visibleTeacherIds);

  const db = getAdminFirestore();
  const [
    cyclesSnap,
    allCareersSnap,
    groupDocs,
    ownAssignmentDocs,
    teacherAssignmentDocs,
    subjectsByCareer,
  ] = await Promise.all([
    db.collection("academicCycles").get(),
    db.collection("careers").get(),
    careerIds.length ? queryWhereIn(db.collection("groups"), "careerId", careerIds) : Promise.resolve([]),
    careerIds.length
      ? queryWhereIn(db.collection("assignments"), "careerId", careerIds)
      : Promise.resolve([]),
    visibleTeacherIds.length
      ? queryWhereIn(db.collection("assignments"), "teacherId", visibleTeacherIds)
      : Promise.resolve([]),
    Promise.all(careerIds.map((careerId) => listSubjects(actor, { careerId }))),
  ]);

  const cycleNameById = new Map<string, string>(
    cyclesSnap.docs.map((doc) => [doc.id, String(doc.get("name") ?? doc.get("code") ?? doc.id)]),
  );
  const allCareersById = new Map<string, { code: string; name: string }>(
    allCareersSnap.docs.map((doc) => [
      doc.id,
      {
        code: String(doc.get("code") ?? ""),
        name: String(doc.get("name") ?? doc.id),
      },
    ]),
  );
  const classroomNameById = new Map<string, string>(roomsRes.classrooms.map((r) => [r.id, r.name]));

  const subjects: BoardSubject[] = subjectsByCareer.flatMap((res) =>
    res.ok
      ? res.subjects
          .filter((s) => s.active)
          .map((s) => ({
            id: s.id,
            careerId: s.careerId,
            code: s.code,
            name: s.name,
            defaultHoursHundredths: s.defaultHoursHundredths,
            requiredProfileCodes: [...s.requiredProfileCodes],
          }))
      : [],
  );
  const subjectById = new Map(subjects.map((s) => [s.id, s]));

  const groups: BoardGroup[] = groupDocs
    .flatMap((doc) => {
      const data = doc.data();
      if (data.deleted === true) return [];
      const status = data.status as GroupStatus;
      if (!["draft", "review", "final", "archived"].includes(status)) return [];
      const classroomId = typeof data.classroomId === "string" && data.classroomId ? data.classroomId : null;
      return [
        {
          id: doc.id,
          name: String(data.name ?? doc.id),
          careerId: String(data.careerId ?? ""),
          cycleName: typeof data.cycleId === "string" ? (cycleNameById.get(data.cycleId) ?? null) : null,
          quarter: Number(data.quarter ?? 1),
          modality: (data.modality as Modality) ?? "escolarizado",
          shift: (data.shift as Shift) ?? "matutino",
          status,
          classroomId,
          classroomName: classroomId ? (classroomNameById.get(classroomId) ?? null) : null,
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));

  const groupById = new Map(groups.map((g) => [g.id, g]));
  const groupIds = groups.map((g) => g.id);

  // Deduplicate active assignments across own careers + all visible teachers (for clash-free general view).
  const activeAssignmentDocsMap = new Map<string, (typeof ownAssignmentDocs)[number]>();
  for (const doc of [...ownAssignmentDocs, ...teacherAssignmentDocs]) {
    if (doc.data().status === "active") {
      activeAssignmentDocsMap.set(doc.id, doc);
    }
  }
  const activeAssignmentDocs = [...activeAssignmentDocsMap.values()];

  const missingGroupIds = [
    ...new Set(
      activeAssignmentDocs
        .map((doc) => String(doc.data().groupId ?? ""))
        .filter((id) => id && !groupById.has(id)),
    ),
  ];
  const missingSubjectIds = [
    ...new Set(
      activeAssignmentDocs
        .map((doc) => String(doc.data().subjectId ?? ""))
        .filter((id) => id && !subjectById.has(id)),
    ),
  ];

  const [groupSubjectDocs, extraGroupDocs, extraSubjectDocs] = await Promise.all([
    groupIds.length ? queryWhereIn(db.collection("groupSubjects"), "groupId", groupIds) : Promise.resolve([]),
    missingGroupIds.length ? getDocsById(db, "groups", missingGroupIds) : Promise.resolve([]),
    missingSubjectIds.length ? getDocsById(db, "subjects", missingSubjectIds) : Promise.resolve([]),
  ]);

  const allGroupsById = new Map<string, BoardGroup>(groupById);
  for (const doc of extraGroupDocs) {
    const data = doc.data();
    if (data.deleted === true) continue;
    const status = data.status as GroupStatus;
    if (!["draft", "review", "final", "archived"].includes(status)) continue;
    const classroomId = typeof data.classroomId === "string" && data.classroomId ? data.classroomId : null;
    allGroupsById.set(doc.id, {
      id: doc.id,
      name: String(data.name ?? doc.id),
      careerId: String(data.careerId ?? ""),
      cycleName: typeof data.cycleId === "string" ? (cycleNameById.get(data.cycleId) ?? null) : null,
      quarter: Number(data.quarter ?? 1),
      modality: (data.modality as Modality) ?? "escolarizado",
      shift: (data.shift as Shift) ?? "matutino",
      status,
      classroomId,
      classroomName: classroomId ? (classroomNameById.get(classroomId) ?? null) : null,
    });
  }

  const allSubjectsById = new Map<string, { code: string; name: string }>(
    subjects.map((s) => [s.id, { code: s.code, name: s.name }]),
  );
  for (const doc of extraSubjectDocs) {
    const data = doc.data();
    allSubjectsById.set(doc.id, {
      code: String(data.code ?? ""),
      name: String(data.name ?? data.code ?? "Materia"),
    });
  }

  const groupSubjects: BoardGroupSubject[] = groupSubjectDocs.flatMap((doc) => {
    const data = doc.data();
    if (data.status !== "active" || !groupById.has(String(data.groupId ?? ""))) return [];
    return [
      {
        groupId: String(data.groupId),
        subjectId: String(data.subjectId),
        subjectCode: String(data.subjectCode ?? ""),
        plannedHoursHundredths: Number(data.plannedHoursHundredths ?? 0),
        requiredProfileCode:
          typeof data.requiredProfileCode === "string" && data.requiredProfileCode
            ? data.requiredProfileCode
            : null,
      },
    ];
  });

  const actorIsAdmin = isAdminRole(actor.role);
  let foreignReadOnlyCounter = 0;

  const assignments: BoardAssignment[] = activeAssignmentDocs.flatMap((doc): BoardAssignment[] => {
    const data = doc.data();
    const group = allGroupsById.get(String(data.groupId ?? ""));
    if (!group) return [];
    const teacherId = String(data.teacherId ?? "");
    const isOwnCareer = actorIsAdmin || ownCareerIdSet.has(group.careerId);
    if (!isOwnCareer && !visibleTeacherIdSet.has(teacherId)) return [];

    const subjectId = String(data.subjectId ?? "");
    const subjectMeta = allSubjectsById.get(subjectId);
    const careerMeta = allCareersById.get(group.careerId);
    const classroomId = typeof data.classroomId === "string" && data.classroomId ? data.classroomId : null;
    const explicitClassroomId =
      typeof data.explicitClassroomId === "string" && data.explicitClassroomId
        ? data.explicitClassroomId
        : null;
    const classroomName = classroomId ? (classroomNameById.get(classroomId) ?? null) : null;

    if (!isOwnCareer) {
      foreignReadOnlyCounter += 1;
      return [
        {
          id: `ocupado-${foreignReadOnlyCounter}`,
          isOwnCareer: false,
          careerCode: careerMeta?.code ?? "",
          careerName: careerMeta?.name ?? "",
          groupId: "",
          groupName: group.name,
          groupStatus: group.status,
          groupModality: group.modality,
          groupShift: group.shift,
          careerId: "",
          subjectId: "",
          subjectCode: String(data.subjectCode ?? subjectMeta?.code ?? ""),
          subjectName: subjectMeta?.name ?? String(data.subjectCode ?? "Materia"),
          teacherId,
          teacherName: String(data.teacherName ?? ""),
          scheduleBlockId: "",
          classroomId: null,
          explicitClassroomId: null,
          classroomName,
          dayOfWeek: Number(data.dayOfWeek ?? 1),
          startMinute: Number(data.startMinute ?? 480),
          endMinute: Number(data.endMinute ?? 570),
          module: (data.module === 1 || data.module === 2 ? data.module : 0) as 0 | 1 | 2,
          assignedHoursHundredths: Number(data.assignedHoursHundredths ?? 150),
        },
      ];
    }

    return [
      {
        id: doc.id,
        isOwnCareer: true,
        careerCode: careerMeta?.code ?? "",
        careerName: careerMeta?.name ?? "",
        groupId: group.id,
        groupName: group.name,
        groupStatus: group.status,
        groupModality: group.modality,
        groupShift: group.shift,
        careerId: group.careerId,
        subjectId,
        subjectCode: String(data.subjectCode ?? subjectMeta?.code ?? ""),
        subjectName: subjectMeta?.name ?? String(data.subjectCode ?? "Materia"),
        teacherId,
        teacherName: String(data.teacherName ?? ""),
        scheduleBlockId: String(data.scheduleBlockId ?? ""),
        classroomId,
        explicitClassroomId,
        classroomName,
        dayOfWeek: Number(data.dayOfWeek ?? 1),
        startMinute: Number(data.startMinute ?? 480),
        endMinute: Number(data.endMinute ?? 570),
        module: (data.module === 1 || data.module === 2 ? data.module : 0) as 0 | 1 | 2,
        assignedHoursHundredths: Number(data.assignedHoursHundredths ?? 150),
      },
    ];
  });

  const activeTemplateIds = new Set(templatesRes.templates.map((t) => t.id));
  const blocks: BoardBlock[] = blocksRes.blocks
    .filter((b) => activeTemplateIds.has(b.templateId))
    .map((b) => ({
      id: b.id,
      templateId: b.templateId,
      modality: b.modality,
      shift: b.shift,
      dayOfWeek: b.dayOfWeek,
      startMinute: b.startMinute,
      endMinute: b.endMinute,
      module: b.module,
      label: b.label,
    }));

  const requestedMode = value("mode") === "teachers" || value("teacher") ? "teachers" : "groups";
  const requestedGroup = value("group");
  const requestedTeacher = value("teacher");
  const requestedCareer = value("career");

  const initialCareerId = careers.some((c) => c.id === requestedCareer) ? requestedCareer : "";
  const initialSelectedId =
    requestedMode === "teachers"
      ? teachers.some((t) => t.id === requestedTeacher)
        ? requestedTeacher
        : null
      : groups.some((g) => g.id === requestedGroup)
        ? requestedGroup
        : null;

  return (
    <main id="main-content" tabIndex={-1} className="app-workspace">
      <header className="workspace-heading">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold text-ink">Asignación de docentes</h1>
          <p className="max-w-2xl text-sm text-muted">
            Elige Grupos o Docentes, abre su horario y haz clic en cualquier bloque ocupado o en blanco para asignar o modificar clases.
          </p>
        </div>
        <Link
          className="focus-ring rounded-md border border-line bg-card px-3.5 py-2 text-sm font-semibold text-ink hover:bg-brandSoft"
          href="/dashboard"
        >
          Volver al panel
        </Link>
      </header>

      <InteractiveAssignmentsBoard
        careers={careers}
        groups={groups}
        groupSubjects={groupSubjects}
        subjects={subjects}
        teachers={teachers}
        profiles={profilesRes.profiles.map((p) => ({ code: p.code, name: p.name }))}
        classrooms={roomsRes.classrooms.map((r) => ({ id: r.id, name: r.name }))}
        blocks={blocks}
        assignments={assignments}
        initialMode={requestedMode}
        initialSelectedId={initialSelectedId}
        initialCareerId={initialCareerId}
      />
    </main>
  );
}
