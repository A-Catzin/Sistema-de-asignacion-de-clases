import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { listCareers, listSubjects, listTeacherProfiles, upsertCareer, upsertSubjectWithRequirements } from "@/application/academic/offer-service";
import { executePlanningCommand } from "@/application/groups/planning-service";
import { listClassrooms, upsertClassroom } from "@/application/schedules/schedule-service";
import { listTeachers, upsertTeacher } from "@/application/teachers/teacher-service";
import { normalizeCareerCode, normalizeSubjectCode, normalizeTextKey } from "@/domain/academic/academic-offer";
import {
  assertActiveActor,
  canAccessModule,
  canCreateSubject,
  canCreateTeacher,
  canManageUsersAndAdminCatalogs,
  canMutateGroup,
  canReadCareer,
  canReadGroupSchedule,
  canReadTeacher,
  validateModalityShift,
  type ActorScope,
  type GroupStatus,
  type Modality,
  type Shift
} from "@/domain/auth/authorization-policy";
import type { AppModuleKey } from "@/domain/auth/module-access";
import { parseCsvRecords, serializeCsv, type ParsedCsvRow } from "@/domain/reports/csv";
import {
  formatMinutesToHhMm,
  MODALITIES,
  SHIFTS,
  WEEKDAYS
} from "@/domain/schedules/schedule-catalog";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { getDocsById, queryWhereIn } from "@/infrastructure/firebase/query-utils";
import { isAdminRole } from "@/lib/auth/session-policy";

const CSV_IMPORT_KINDS = ["careers", "teachers", "subjects", "groups", "classrooms"] as const;
export type CsvImportKind = (typeof CSV_IMPORT_KINDS)[number];
export type CsvExportKind =
  | CsvImportKind
  | "teacher-schedule"
  | "group-schedule";

export type CsvFailure = Readonly<{
  ok: false;
  status: 400 | 401 | 403 | 404 | 409;
  reason: string;
  error: string;
}>;

export type CsvExportSuccess = Readonly<{
  ok: true;
  filename: string;
  csv: string;
}>;

export type CsvImportSummary = Readonly<{
  kind: CsvImportKind;
  totalRows: number;
  createdCount: number;
  skippedOrLinkedCount: number;
  errorCount: number;
  errors: readonly { line: number; message: string }[];
}>;

export type CsvImportSuccess = Readonly<{
  ok: true;
  summary: CsvImportSummary;
}>;

const importPayloadSchema = z.object({
  kind: z.enum(CSV_IMPORT_KINDS),
  csvText: z
    .string()
    .min(1, "Sube un archivo CSV con contenido.")
    .max(1_000_000, "El archivo CSV supera el tamaño máximo de 1 MB.")
});

const EXPORT_MODULE_MAP: Record<CsvExportKind, readonly AppModuleKey[]> = {
  careers: ["carreras"],
  teachers: ["docentes", "asignaciones", "reportes"],
  subjects: ["carreras", "grupos", "asignaciones", "reportes"],
  groups: ["grupos", "asignaciones", "reportes"],
  classrooms: ["aulas", "reportes"],
  "teacher-schedule": ["docentes", "asignaciones", "horarios", "reportes"],
  "group-schedule": ["grupos", "asignaciones", "horarios", "reportes"]
};

const STATUS_LABELS: Record<GroupStatus, string> = {
  draft: "Borrador",
  review: "En revisión",
  final: "Finalizado",
  archived: "Archivado"
};

const MODALITY_LABELS = new Map<string, string>(MODALITIES.map((m) => [m.value, m.label]));
const SHIFT_LABELS = new Map<string, string>(SHIFTS.map((s) => [s.value, s.label]));
const WEEKDAY_LABELS = new Map<number, string>(WEEKDAYS.map((w) => [w.value, w.label]));

function fail(
  status: 400 | 401 | 403 | 404 | 409,
  reason: string,
  error: string
): CsvFailure {
  return { ok: false, status, reason, error };
}

function hasAnyModuleAccess(actor: ActorScope, modules: readonly AppModuleKey[]): boolean {
  return modules.some((moduleKey) => canAccessModule(actor, moduleKey).ok);
}

function formatHours(hundredths: number): string {
  const value = hundredths / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

function safeSlug(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .toLowerCase();
}

function firstCell(values: Readonly<Record<string, string>>, keys: readonly string[]): string {
  for (const key of keys) {
    const val = values[key];
    if (typeof val === "string" && val.trim() !== "") {
      return val.trim();
    }
  }
  return "";
}

export function splitTokens(raw: string): string[] {
  if (!raw.trim()) return [];
  return raw
    .split(/[|,]/g)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function normalizeLookup(raw: string): string {
  return normalizeTextKey(raw)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function resolveModalityAndShift(
  rawModality: string,
  rawShift: string
): { modality: Modality; shift: Shift } | null {
  const modKey = normalizeLookup(rawModality);
  const shiftKey = normalizeLookup(rawShift);

  let modality: Modality | null = null;
  let inferredShift: Shift | null = null;

  if (modKey === "ESCOLARIZADO") {
    modality = "escolarizado";
  } else if (modKey === "SABATINO" || modKey === "MODULAR MANANA" || modKey === "MODULAR MATUTINO") {
    modality = "sabatino";
    inferredShift = "matutino";
  } else if (modKey === "MODULAR" || modKey === "MODULAR VESPERTINO" || modKey === "MODULAR TARDE") {
    modality = "modular";
    inferredShift = "vespertino";
  } else if (
    modKey === "VIRTUAL_MODULAR" ||
    modKey === "VIRTUAL MODULAR" ||
    modKey === "MODULAR VIRTUAL"
  ) {
    modality = "virtual_modular";
    inferredShift = "matutino";
  } else if (modKey === "MAESTRIAS" || modKey === "MAESTRIA" || modKey === "POSGRADO") {
    modality = "maestrias";
    inferredShift = "vespertino";
  }

  if (!modality) return null;

  let shift: Shift | null = null;
  if (shiftKey === "MATUTINO" || shiftKey === "MANANA") {
    shift = "matutino";
  } else if (shiftKey === "VESPERTINO" || shiftKey === "TARDE") {
    shift = "vespertino";
  } else if (!shiftKey && inferredShift) {
    shift = inferredShift;
  }

  if (!shift || !validateModalityShift(modality, shift)) {
    return null;
  }

  return { modality, shift };
}

function buildTemplateExport(kind: CsvImportKind): CsvExportSuccess {
  switch (kind) {
    case "careers":
      return {
        ok: true,
        filename: "plantilla-carreras.csv",
        csv: serializeCsv(["Código", "Nombre"], [["ISC", "Ingeniería en Sistemas Computacionales"]])
      };
    case "teachers":
      return {
        ok: true,
        filename: "plantilla-docentes.csv",
        csv: serializeCsv(
          ["Nombre", "Correo", "HorasMaximas", "Especialidades", "Notas"],
          [["Dra. María López", "maria.lopez@playacar.edu.mx", "20", "ING_SIS|MAT", "Disponible turno matutino"]]
        )
      };
    case "subjects":
      return {
        ok: true,
        filename: "plantilla-materias.csv",
        csv: serializeCsv(
          ["Carrera", "Clave", "Materia", "Cuatrimestre", "HorasSemanales", "PerfilesRequeridos"],
          [["ISC", "ISC12", "Seguridad Informática", "6", "4.5", "ING_SIS"]]
        )
      };
    case "groups":
      return {
        ok: true,
        filename: "plantilla-grupos.csv",
        csv: serializeCsv(
          ["Carrera", "Grupo", "Cuatrimestre", "Modalidad", "Turno", "Aula", "Ciclo", "Materias"],
          [["ISC", "ISC-4A Matutino", "4", "escolarizado", "matutino", "Aula A-101", "", "ISC06|ISC07"]]
        )
      };
    case "classrooms":
      return {
        ok: true,
        filename: "plantilla-aulas.csv",
        csv: serializeCsv(
          ["Aula", "Tipo", "Capacidad"],
          [["Aula D-102", "General", "35"]]
        )
      };
  }
}

export async function exportCsvByKind(
  actor: ActorScope,
  params: Readonly<{
    kind: string;
    template?: boolean;
    careerId?: string;
    cycleId?: string;
    teacherId?: string;
    groupId?: string;
  }>
): Promise<CsvExportSuccess | CsvFailure> {
  const activeAuthz = assertActiveActor(actor);
  if (!activeAuthz.ok) {
    return fail(
      activeAuthz.reason === "unauthenticated-or-inactive" ? 401 : 403,
      activeAuthz.reason,
      "No autorizado para exportar CSV."
    );
  }

  const kind = params.kind as CsvExportKind;
  if (!(kind in EXPORT_MODULE_MAP)) {
    return fail(400, "invalid-export-kind", "Tipo de exportación CSV no válido.");
  }

  if (!hasAnyModuleAccess(actor, EXPORT_MODULE_MAP[kind])) {
    return fail(403, "module-blocked", "No tienes acceso al módulo solicitado.");
  }

  if (params.template) {
    if (kind === "teacher-schedule" || kind === "group-schedule") {
      return fail(400, "invalid-template-kind", "Ese tipo de exportación no tiene plantilla de carga.");
    }
    if (kind === "careers" && !canManageUsersAndAdminCatalogs(actor).ok) {
      return fail(403, "forbidden-role", "Solo Administración puede cargar carreras.");
    }
    return buildTemplateExport(kind);
  }

  if (kind === "careers") {
    return fail(400, "invalid-export-kind", "Este tipo solo tiene plantilla de carga.");
  }

  const today = new Date().toISOString().slice(0, 10);
  const db = getAdminFirestore();

  if (kind === "teachers") {
    const [teachersRes, profilesRes] = await Promise.all([
      listTeachers(actor),
      listTeacherProfiles(actor)
    ]);
    if (!teachersRes.ok) return fail(teachersRes.status, teachersRes.reason, teachersRes.error);
    const profileNameByCode = new Map(
      profilesRes.ok ? profilesRes.profiles.map((p) => [p.code, p.name]) : []
    );

    const rows = teachersRes.teachers.map((t) => [
      t.name,
      t.email ?? "",
      formatHours(t.assignedHoursHundredths),
      formatHours(t.maxHoursHundredths),
      formatHours(t.availableHoursHundredths),
      t.availableProfileCodes.map((code) => profileNameByCode.get(code) ?? code).join(" | "),
      t.active ? "Activo" : "Inactivo"
    ]);

    return {
      ok: true,
      filename: `docentes-${today}.csv`,
      csv: serializeCsv(
        [
          "Nombre",
          "Correo",
          "HorasAsignadas",
          "HorasMaximas",
          "HorasDisponibles",
          "Especialidades",
          "Estado"
        ],
        rows
      )
    };
  }

  if (kind === "subjects") {
    const careerFilter = params.careerId?.trim() || undefined;
    if (careerFilter && !canReadCareer(actor, careerFilter).ok) {
      return fail(403, "forbidden-scope", "No tienes permiso para exportar materias de esa carrera.");
    }

    const careersRes = await listCareers(actor);
    if (!careersRes.ok) return fail(careersRes.status, careersRes.reason, careersRes.error);
    const scopedCareers = careerFilter
      ? careersRes.careers.filter((c) => c.id === careerFilter)
      : careersRes.careers;
    const careerById = new Map(scopedCareers.map((c) => [c.id, c]));

    const subjectLists = await Promise.all(
      scopedCareers.map((c) => listSubjects(actor, { careerId: c.id }))
    );

    const rows: Array<Array<string | number>> = [];
    for (const res of subjectLists) {
      if (!res.ok) continue;
      for (const s of res.subjects) {
        const career = careerById.get(s.careerId);
        rows.push([
          career?.code ?? "",
          career?.name ?? "",
          s.code,
          s.name,
          s.quarter,
          formatHours(s.defaultHoursHundredths),
          s.requiredProfileCodes.join("|"),
          s.active ? "Activa" : "Inactiva"
        ]);
      }
    }

    const careerSlug = careerFilter && careerById.get(careerFilter)?.code
      ? `-${safeSlug(careerById.get(careerFilter)!.code)}`
      : "";

    return {
      ok: true,
      filename: `materias${careerSlug}-${today}.csv`,
      csv: serializeCsv(
        [
          "Carrera",
          "NombreCarrera",
          "Clave",
          "Materia",
          "Cuatrimestre",
          "HorasSemanales",
          "PerfilesRequeridos",
          "Estado"
        ],
        rows
      )
    };
  }

  if (kind === "groups") {
    const careerFilter = params.careerId?.trim() || undefined;
    const cycleFilter = params.cycleId?.trim() || undefined;
    if (careerFilter && !canReadCareer(actor, careerFilter).ok) {
      return fail(403, "forbidden-scope", "No tienes permiso para exportar grupos de esa carrera.");
    }

    const actorIsAdmin = isAdminRole(actor!.role);
    const targetCareerIds = careerFilter
      ? [careerFilter]
      : actorIsAdmin
        ? null
        : [...actor!.careerIds];

    const [groupDocs, cyclesSnap, careersSnap, classroomsSnap] = await Promise.all([
      targetCareerIds === null
        ? db.collection("groups").get().then((s) => s.docs)
        : targetCareerIds.length > 0
          ? queryWhereIn(db.collection("groups"), "careerId", targetCareerIds)
          : Promise.resolve([]),
      db.collection("academicCycles").get(),
      db.collection("careers").get(),
      db.collection("classrooms").get()
    ]);

    const cycleById = new Map(
      cyclesSnap.docs.map((d) => [d.id, String(d.get("code") ?? d.get("name") ?? "")])
    );
    const careerById = new Map(
      careersSnap.docs.map((d) => [d.id, String(d.get("code") ?? d.get("name") ?? "")])
    );
    const roomById = new Map(
      classroomsSnap.docs.map((d) => [d.id, String(d.get("name") ?? "")])
    );

    const rows = groupDocs
      .map((doc) => doc.data())
      .filter((data) => {
        if (data.deleted === true) return false;
        if (cycleFilter && String(data.cycleId ?? "") !== cycleFilter) return false;
        return ["draft", "review", "final", "archived"].includes(String(data.status ?? ""));
      })
      .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? ""), "es"))
      .map((data) => [
        cycleById.get(String(data.cycleId ?? "")) ?? "",
        careerById.get(String(data.careerId ?? "")) ?? "",
        String(data.name ?? ""),
        Number(data.quarter ?? 1),
        MODALITY_LABELS.get(String(data.modality ?? "")) ?? String(data.modality ?? ""),
        SHIFT_LABELS.get(String(data.shift ?? "")) ?? String(data.shift ?? ""),
        typeof data.classroomId === "string" ? (roomById.get(data.classroomId) ?? "") : "",
        STATUS_LABELS[data.status as GroupStatus] ?? String(data.status ?? "")
      ]);

    return {
      ok: true,
      filename: `grupos-${today}.csv`,
      csv: serializeCsv(
        ["Ciclo", "Carrera", "Grupo", "Cuatrimestre", "Modalidad", "Turno", "Aula", "Estado"],
        rows
      )
    };
  }

  if (kind === "classrooms") {
    const roomsRes = await listClassrooms(actor, { includeInactive: isAdminRole(actor!.role) });
    if (!roomsRes.ok) return fail(roomsRes.status, roomsRes.reason, roomsRes.error);

    const rows = roomsRes.classrooms.map((r) => [
      r.name,
      r.kind ?? "",
      r.capacity ?? "",
      r.active ? "Activa" : "Inactiva"
    ]);

    return {
      ok: true,
      filename: `aulas-${today}.csv`,
      csv: serializeCsv(["Aula", "Tipo", "Capacidad", "Estado"], rows)
    };
  }

  if (kind === "teacher-schedule") {
    const teacherId = params.teacherId?.trim() || "";
    if (!teacherId) {
      return fail(400, "missing-teacher-id", "Indica el docente cuyo horario deseas exportar.");
    }
    const teacherAuthz = canReadTeacher(actor, teacherId);
    if (!teacherAuthz.ok) {
      return fail(403, teacherAuthz.reason, "No tienes permiso para exportar el horario de ese docente.");
    }

    const [teacherSnap, assignmentSnap] = await Promise.all([
      db.collection("teachers").doc(teacherId).get(),
      db.collection("assignments").where("teacherId", "==", teacherId).get()
    ]);
    if (!teacherSnap.exists) {
      return fail(404, "teacher-not-found", "El docente solicitado no existe.");
    }

    const teacherName = String(teacherSnap.data()?.name ?? "Docente");
    const activeAssignments = assignmentSnap.docs
      .map((doc) => doc.data())
      .filter((data) => data.status === "active");

    const groupIds = [...new Set(activeAssignments.map((d) => String(d.groupId ?? "")).filter(Boolean))];
    const subjectIds = [...new Set(activeAssignments.map((d) => String(d.subjectId ?? "")).filter(Boolean))];
    const classroomIds = [
      ...new Set(
        activeAssignments
          .map((d) => (typeof d.classroomId === "string" ? d.classroomId : ""))
          .filter(Boolean)
      )
    ];

    const [groupDocs, subjectDocs, classroomDocs, careersSnap, cyclesSnap] = await Promise.all([
      getDocsById(db, "groups", groupIds),
      getDocsById(db, "subjects", subjectIds),
      getDocsById(db, "classrooms", classroomIds),
      db.collection("careers").get(),
      db.collection("academicCycles").get()
    ]);

    const groupById = new Map(groupDocs.map((d) => [d.id, d.data()]));
    const subjectById = new Map(subjectDocs.map((d) => [d.id, d.data()]));
    const classroomById = new Map(classroomDocs.map((d) => [d.id, String(d.data().name ?? "")]));
    const careerById = new Map(
      careersSnap.docs.map((d) => [d.id, String(d.get("code") ?? d.get("name") ?? "")])
    );
    const cycleById = new Map(
      cyclesSnap.docs.map((d) => [d.id, String(d.get("code") ?? d.get("name") ?? "")])
    );

    const actorIsAdmin = isAdminRole(actor!.role);
    const ownCareers = new Set(actor!.careerIds);

    const sorted = activeAssignments
      .filter((data) => {
        const g = groupById.get(String(data.groupId ?? ""));
        return Boolean(g && g.deleted !== true);
      })
      .sort(
        (a, b) =>
          Number(a.dayOfWeek ?? 1) - Number(b.dayOfWeek ?? 1) ||
          Number(a.module ?? 0) - Number(b.module ?? 0) ||
          Number(a.startMinute ?? 0) - Number(b.startMinute ?? 0)
      );

    const rows = sorted.map((data) => {
      const group = groupById.get(String(data.groupId ?? ""))!;
      const groupCareerId = String(group.careerId ?? "");
      const isOwn = actorIsAdmin || ownCareers.has(groupCareerId);
      const subject = subjectById.get(String(data.subjectId ?? ""));
      const startMin = Number(data.startMinute ?? 0);
      const endMin = Number(data.endMinute ?? 0);
      const mod = Number(data.module ?? 0);
      const roomId = typeof data.classroomId === "string" ? data.classroomId : "";

      return [
        teacherName,
        cycleById.get(String(group.cycleId ?? "")) ?? "",
        careerById.get(groupCareerId) ?? "",
        String(group.name ?? "Grupo"),
        STATUS_LABELS[group.status as GroupStatus] ?? String(group.status ?? ""),
        MODALITY_LABELS.get(String(group.modality ?? "")) ?? String(group.modality ?? ""),
        SHIFT_LABELS.get(String(group.shift ?? "")) ?? String(group.shift ?? ""),
        String(data.subjectCode ?? subject?.code ?? ""),
        String(subject?.name ?? data.subjectCode ?? "Materia"),
        WEEKDAY_LABELS.get(Number(data.dayOfWeek ?? 1)) ?? String(data.dayOfWeek ?? ""),
        mod > 0 ? `Módulo ${mod}` : "Único",
        `${formatMinutesToHhMm(startMin)}-${formatMinutesToHhMm(endMin)}`,
        formatHours(Number(data.assignedHoursHundredths ?? 0)),
        roomId ? (classroomById.get(roomId) ?? "") : "",
        isOwn ? "Propia" : "Otra coordinación"
      ];
    });

    return {
      ok: true,
      filename: `horario-docente-${safeSlug(teacherName) || "docente"}-${today}.csv`,
      csv: serializeCsv(
        [
          "Docente",
          "Ciclo",
          "Carrera",
          "Grupo",
          "EstadoGrupo",
          "Modalidad",
          "Turno",
          "ClaveMateria",
          "Materia",
          "Dia",
          "Modulo",
          "Horario",
          "Horas",
          "Aula",
          "Alcance"
        ],
        rows
      )
    };
  }

  // kind === "group-schedule"
  const groupId = params.groupId?.trim() || "";
  if (!groupId) {
    return fail(400, "missing-group-id", "Indica el grupo cuyo horario deseas exportar.");
  }

  const groupSnap = await db.collection("groups").doc(groupId).get();
  const groupData = groupSnap.data();
  if (!groupSnap.exists || !groupData || groupData.deleted === true) {
    return fail(404, "group-not-found", "El grupo solicitado no existe.");
  }

  const groupStatus = groupData.status as GroupStatus;
  const groupCareerId = String(groupData.careerId ?? "");
  const groupAuthz = canReadGroupSchedule(actor, { careerId: groupCareerId, status: groupStatus });
  if (!groupAuthz.ok) {
    return fail(403, groupAuthz.reason, "No tienes permiso para exportar el horario de este grupo.");
  }

  const assignmentSnap = await db.collection("assignments").where("groupId", "==", groupId).get();
  const activeAssignments = assignmentSnap.docs
    .map((doc) => doc.data())
    .filter((data) => data.status === "active");

  const subjectIds = [...new Set(activeAssignments.map((d) => String(d.subjectId ?? "")).filter(Boolean))];
  const teacherIds = [...new Set(activeAssignments.map((d) => String(d.teacherId ?? "")).filter(Boolean))];
  const classroomIds = [
    ...new Set(
      [
        typeof groupData.classroomId === "string" ? groupData.classroomId : "",
        ...activeAssignments.map((d) => (typeof d.classroomId === "string" ? d.classroomId : ""))
      ].filter(Boolean)
    )
  ];

  const [subjectDocs, teacherDocs, classroomDocs, careerSnap, cycleSnap] = await Promise.all([
    getDocsById(db, "subjects", subjectIds),
    getDocsById(db, "teachers", teacherIds),
    getDocsById(db, "classrooms", classroomIds),
    groupCareerId ? db.collection("careers").doc(groupCareerId).get() : Promise.resolve(null),
    typeof groupData.cycleId === "string" && groupData.cycleId
      ? db.collection("academicCycles").doc(groupData.cycleId).get()
      : Promise.resolve(null)
  ]);

  const subjectById = new Map(subjectDocs.map((d) => [d.id, d.data()]));
  const teacherById = new Map(teacherDocs.map((d) => [d.id, String(d.data().name ?? "")]));
  const classroomById = new Map(classroomDocs.map((d) => [d.id, String(d.data().name ?? "")]));
  const careerCode = String(careerSnap?.get("code") ?? careerSnap?.get("name") ?? "");
  const cycleCode = String(cycleSnap?.get("code") ?? cycleSnap?.get("name") ?? "");
  const groupName = String(groupData.name ?? "Grupo");

  const sorted = activeAssignments.sort(
    (a, b) =>
      Number(a.dayOfWeek ?? 1) - Number(b.dayOfWeek ?? 1) ||
      Number(a.module ?? 0) - Number(b.module ?? 0) ||
      Number(a.startMinute ?? 0) - Number(b.startMinute ?? 0)
  );

  const rows = sorted.map((data) => {
    const subject = subjectById.get(String(data.subjectId ?? ""));
    const teacherId = String(data.teacherId ?? "");
    const roomId =
      typeof data.classroomId === "string" && data.classroomId
        ? data.classroomId
        : typeof groupData.classroomId === "string"
          ? groupData.classroomId
          : "";
    const mod = Number(data.module ?? 0);
    return [
      cycleCode,
      careerCode,
      groupName,
      STATUS_LABELS[groupStatus] ?? String(groupStatus),
      MODALITY_LABELS.get(String(groupData.modality ?? "")) ?? String(groupData.modality ?? ""),
      SHIFT_LABELS.get(String(groupData.shift ?? "")) ?? String(groupData.shift ?? ""),
      String(data.subjectCode ?? subject?.code ?? ""),
      String(subject?.name ?? data.subjectCode ?? "Materia"),
      teacherById.get(teacherId) ?? String(data.teacherName ?? ""),
      WEEKDAY_LABELS.get(Number(data.dayOfWeek ?? 1)) ?? String(data.dayOfWeek ?? ""),
      mod > 0 ? `Módulo ${mod}` : "Único",
      `${formatMinutesToHhMm(Number(data.startMinute ?? 0))}-${formatMinutesToHhMm(Number(data.endMinute ?? 0))}`,
      formatHours(Number(data.assignedHoursHundredths ?? 0)),
      roomId ? (classroomById.get(roomId) ?? "") : ""
    ];
  });

  return {
    ok: true,
    filename: `horario-grupo-${safeSlug(groupName) || "grupo"}-${today}.csv`,
    csv: serializeCsv(
      [
        "Ciclo",
        "Carrera",
        "Grupo",
        "EstadoGrupo",
        "Modalidad",
        "Turno",
        "ClaveMateria",
        "Materia",
        "Docente",
        "Dia",
        "Modulo",
        "Horario",
        "Horas",
        "Aula"
      ],
      rows
    )
  };
}

export async function importCsvByKind(
  actor: ActorScope,
  rawInput: unknown,
  correlationId: string = randomUUID()
): Promise<CsvImportSuccess | CsvFailure> {
  const activeAuthz = assertActiveActor(actor);
  if (!activeAuthz.ok) {
    return fail(
      activeAuthz.reason === "unauthenticated-or-inactive" ? 401 : 403,
      activeAuthz.reason,
      "No autorizado para importar CSV."
    );
  }

  const parsedPayload = importPayloadSchema.safeParse(rawInput);
  if (!parsedPayload.success) {
    return fail(
      400,
      "validation-error",
      parsedPayload.error.issues.map((i) => i.message).join(" ")
    );
  }

  const { kind, csvText } = parsedPayload.data;

  const denied = validateCatalogImportAccess(actor, kind);
  if (denied) return denied;
  const parsedCsv = parseCsvRecords(csvText, 500);
  if (!parsedCsv.ok) {
    return fail(400, "invalid-csv", parsedCsv.error);
  }

  return importCatalogRows(actor, kind, parsedCsv.rows, correlationId);
}

export function validateCatalogImportAccess(actor: ActorScope, kind: CsvImportKind): CsvFailure | null {
  if (!assertActiveActor(actor).ok) return fail(401, "unauthenticated-or-inactive", "No autorizado para importar.");
  // Enforce module access and role policy per entity.
  if (kind === "careers") {
    if (!canAccessModule(actor, "carreras").ok) {
      return fail(403, "module-blocked", "No tienes acceso al módulo de carreras y materias.");
    }
    const adminAuthz = canManageUsersAndAdminCatalogs(actor);
    if (!adminAuthz.ok) {
      return fail(403, adminAuthz.reason, "Solo Administración puede cargar o crear carreras.");
    }
  } else if (kind === "classrooms") {
    if (!canAccessModule(actor, "aulas").ok) {
      return fail(403, "module-blocked", "No tienes acceso al módulo de aulas.");
    }
    const adminAuthz = canManageUsersAndAdminCatalogs(actor);
    if (!adminAuthz.ok) {
      return fail(403, adminAuthz.reason, "Solo Administración puede cargar o crear aulas.");
    }
  } else if (kind === "teachers") {
    if (!canAccessModule(actor, "docentes").ok) {
      return fail(403, "module-blocked", "No tienes acceso al módulo de docentes.");
    }
    const teacherAuthz = canCreateTeacher(actor);
    if (!teacherAuthz.ok) {
      return fail(403, teacherAuthz.reason, "No tienes permiso para cargar docentes.");
    }
  } else if (kind === "subjects") {
    if (!canAccessModule(actor, "carreras").ok) {
      return fail(403, "module-blocked", "No tienes acceso al módulo de carreras y materias.");
    }
  } else if (kind === "groups") {
    if (!canAccessModule(actor, "grupos").ok) {
      return fail(403, "module-blocked", "No tienes acceso al módulo de grupos.");
    }
  }

  return null;
}

export async function importCatalogRows(
  actor: ActorScope, kind: CsvImportKind, rows: readonly ParsedCsvRow[], correlationId: string = randomUUID()
): Promise<CsvImportSuccess | CsvFailure> {
  const denied = validateCatalogImportAccess(actor, kind);
  if (denied) return denied;
  const db = getAdminFirestore();
  const errors: Array<{ line: number; message: string }> = [];
  let createdCount = 0;
  let skippedOrLinkedCount = 0;

  if (kind === "careers") {
    const catalog = await listCareers(actor);
    if (!catalog.ok) return fail(catalog.status, catalog.reason, catalog.error);
    const activeByCode = new Map(catalog.careers.map((career) => [normalizeCareerCode(career.code), career.active]));

    for (const row of rows) {
      const code = normalizeCareerCode(firstCell(row.values, ["codigo", "clavecarrera", "codigodeprueba"]));
      const name = firstCell(row.values, ["nombre", "carrera", "carreraenorigen"]);
      if (!code || !name) {
        errors.push({ line: row.lineNumber, message: "Faltan campos obligatorios (Código y Nombre)." });
        continue;
      }
      if (activeByCode.has(code)) {
        if (activeByCode.get(code)) skippedOrLinkedCount += 1;
        else errors.push({ line: row.lineNumber, message: `La carrera "${code}" está inactiva. Revísala antes de importar sus materias.` });
        continue;
      }
      const result = await upsertCareer(actor, { code, name, active: true }, `${correlationId}-L${row.lineNumber}`);
      if (result.ok) {
        activeByCode.set(code, true);
        createdCount += 1;
      } else if (result.reason === "career-code-exists") {
        skippedOrLinkedCount += 1;
      } else {
        errors.push({ line: row.lineNumber, message: result.error });
      }
    }

    return {
      ok: true,
      summary: { kind, totalRows: rows.length, createdCount, skippedOrLinkedCount, errorCount: errors.length, errors }
    };
  }

  if (kind === "teachers") {
    const profilesRes = await listTeacherProfiles(actor);
    const profileByLookup = new Map<string, string>();
    if (profilesRes.ok) {
      for (const p of profilesRes.profiles) {
        if (!p.active) continue;
        profileByLookup.set(p.code.toUpperCase(), p.code);
        profileByLookup.set(normalizeLookup(p.name), p.code);
      }
    }

    let currentActor = actor!;
    const actorIsAdmin = isAdminRole(currentActor.role);

    for (const row of rows) {
      const name = firstCell(row.values, ["nombre", "docente", "nombrecompleto"]);
      if (!name || name.length < 2) {
        errors.push({ line: row.lineNumber, message: "Falta el nombre del docente (mínimo 2 caracteres)." });
        continue;
      }

      const email = firstCell(row.values, ["correo", "email", "correoelectronico"]);
      const notes = firstCell(row.values, ["notas", "observaciones"]);
      const rawMaxHours = firstCell(row.values, ["horasmaximas", "horas", "tope", "maxhours"]);
      const parsedHours = rawMaxHours ? Number(rawMaxHours.replace(",", ".")) : 20;
      if (actorIsAdmin && rawMaxHours && (!Number.isFinite(parsedHours) || parsedHours < 0 || parsedHours > 99)) {
        errors.push({ line: row.lineNumber, message: `Horas máximas inválidas (${rawMaxHours}).` });
        continue;
      }

      const rawProfiles = splitTokens(
        firstCell(row.values, ["especialidades", "perfiles", "perfilesdisponibles"])
      );
      const resolvedProfiles: string[] = [];
      let unknownProfile: string | null = null;
      for (const token of rawProfiles) {
        const matched =
          profileByLookup.get(token.toUpperCase()) ?? profileByLookup.get(normalizeLookup(token));
        if (!matched) {
          unknownProfile = token;
          break;
        }
        resolvedProfiles.push(matched);
      }
      if (unknownProfile) {
        errors.push({
          line: row.lineNumber,
          message: `Especialidad/perfil no encontrado: "${unknownProfile}".`
        });
        continue;
      }

      const res = await upsertTeacher(
        currentActor,
        {
          name,
          email: email || "",
          notes: notes || "",
          maxHours: actorIsAdmin ? parsedHours : 20,
          active: true,
          availableProfileCodes: resolvedProfiles
        },
        `${correlationId}-L${row.lineNumber}`,
        { deduplicateExisting: true }
      );

      if (!res.ok) {
        errors.push({ line: row.lineNumber, message: res.error });
        continue;
      }

      if (!actorIsAdmin) {
        currentActor = {
          ...currentActor,
          teacherIds: [...new Set([...currentActor.teacherIds, res.teacher.id])]
        };
      }

      if (res.created) createdCount += 1;
      else skippedOrLinkedCount += 1;
    }

    return {
      ok: true,
      summary: {
        kind,
        totalRows: rows.length,
        createdCount,
        skippedOrLinkedCount,
        errorCount: errors.length,
        errors
      }
    };
  }

  if (kind === "subjects") {
    const [careersSnap, profilesRes, existingSubjectsSnap] = await Promise.all([
      db.collection("careers").get(),
      listTeacherProfiles(actor),
      db.collection("subjects").get()
    ]);

    const careerByLookup = new Map<string, { id: string; code: string; name: string; active: boolean }>();
    for (const doc of careersSnap.docs) {
      const data = doc.data();
      const entry = {
        id: doc.id,
        code: String(data.code ?? ""),
        name: String(data.name ?? ""),
        active: data.active === true
      };
      if (entry.code) careerByLookup.set(entry.code.toUpperCase(), entry);
      if (entry.name) careerByLookup.set(normalizeLookup(entry.name), entry);
    }

    const profileByLookup = new Map<string, string>();
    if (profilesRes.ok) {
      for (const p of profilesRes.profiles) {
        if (!p.active) continue;
        profileByLookup.set(p.code.toUpperCase(), p.code);
        profileByLookup.set(normalizeLookup(p.name), p.code);
      }
    }

    const existingCodeSet = new Set<string>();
    const existingNameSet = new Set<string>();
    for (const doc of existingSubjectsSnap.docs) {
      const data = doc.data();
      const cid = String(data.careerId ?? "");
      const scode = String(data.code ?? "").toUpperCase();
      const q = Number(data.quarter ?? 0);
      const normName = String(data.normalizedName ?? normalizeTextKey(String(data.name ?? "")));
      if (cid && scode) existingCodeSet.add(`${cid}__${scode}`);
      if (cid && q && normName) existingNameSet.add(`${cid}__${q}__${normName}`);
    }

    for (const row of rows) {
      const rawCareer = firstCell(row.values, ["carrera", "codigocarrera", "clavecarrera"]);
      const rawCode = firstCell(row.values, ["clave", "codigo", "clavemateria"]);
      const name = firstCell(row.values, ["materia", "nombre", "nombremateria"]);
      const rawQuarter = firstCell(row.values, ["cuatrimestre", "cuatri", "semestre"]);
      const rawHours = firstCell(row.values, ["horassemanales", "horas", "horasdefault"]);

      if (!rawCareer || !rawCode || !name) {
        errors.push({
          line: row.lineNumber,
          message: "Faltan campos obligatorios (Carrera, Clave y Materia)."
        });
        continue;
      }

      const career =
        careerByLookup.get(rawCareer.toUpperCase()) ?? careerByLookup.get(normalizeLookup(rawCareer));
      if (!career || !career.active) {
        errors.push({ line: row.lineNumber, message: `Carrera no encontrada o inactiva: "${rawCareer}".` });
        continue;
      }

      if (!canCreateSubject(actor, career.id).ok) {
        errors.push({
          line: row.lineNumber,
          message: `No tienes permiso para cargar materias en la carrera "${career.code || rawCareer}".`
        });
        continue;
      }

      const quarter = Number(rawQuarter || "1");
      const hours = Number((rawHours || "3").replace(",", "."));
      if (!Number.isInteger(quarter) || quarter < 1 || quarter > 12) {
        errors.push({ line: row.lineNumber, message: `Cuatrimestre inválido (${rawQuarter}).` });
        continue;
      }
      if (!Number.isFinite(hours) || hours <= 0 || hours > 99) {
        errors.push({ line: row.lineNumber, message: `Horas semanales inválidas (${rawHours}).` });
        continue;
      }

      const normalizedCode = normalizeSubjectCode(rawCode);
      const normName = normalizeTextKey(name);
      if (
        existingCodeSet.has(`${career.id}__${normalizedCode}`) ||
        existingNameSet.has(`${career.id}__${quarter}__${normName}`)
      ) {
        skippedOrLinkedCount += 1;
        continue;
      }

      const rawProfiles = splitTokens(
        firstCell(row.values, ["perfilesrequeridos", "perfiles", "especialidades"])
      );
      const resolvedProfiles: string[] = [];
      let unknownProfile: string | null = null;
      for (const token of rawProfiles) {
        const matched =
          profileByLookup.get(token.toUpperCase()) ?? profileByLookup.get(normalizeLookup(token));
        if (!matched) {
          unknownProfile = token;
          break;
        }
        resolvedProfiles.push(matched);
      }
      if (unknownProfile) {
        errors.push({
          line: row.lineNumber,
          message: `Perfil requerido no encontrado: "${unknownProfile}".`
        });
        continue;
      }

      const res = await upsertSubjectWithRequirements(
        actor,
        {
          careerId: career.id,
          code: normalizedCode,
          name,
          quarter,
          defaultHours: hours,
          active: true,
          requiredProfileCodes: resolvedProfiles
        },
        `${correlationId}-L${row.lineNumber}`
      );

      if (!res.ok) {
        if (res.status === 409) {
          skippedOrLinkedCount += 1;
        } else {
          errors.push({ line: row.lineNumber, message: res.error });
        }
        continue;
      }

      existingCodeSet.add(`${career.id}__${normalizedCode}`);
      existingNameSet.add(`${career.id}__${quarter}__${normName}`);
      createdCount += 1;
    }

    return {
      ok: true,
      summary: {
        kind,
        totalRows: rows.length,
        createdCount,
        skippedOrLinkedCount,
        errorCount: errors.length,
        errors
      }
    };
  }

  if (kind === "groups") {
    const [careersSnap, cyclesSnap, classroomsSnap, subjectsSnap, groupsSnap] = await Promise.all([
      db.collection("careers").get(),
      db.collection("academicCycles").get(),
      db.collection("classrooms").get(),
      db.collection("subjects").get(),
      db.collection("groups").get()
    ]);

    const careerByLookup = new Map<string, { id: string; code: string; active: boolean }>();
    for (const doc of careersSnap.docs) {
      const data = doc.data();
      const entry = {
        id: doc.id,
        code: String(data.code ?? ""),
        active: data.active === true
      };
      if (entry.code) careerByLookup.set(entry.code.toUpperCase(), entry);
      if (typeof data.name === "string" && data.name) {
        careerByLookup.set(normalizeLookup(data.name), entry);
      }
    }

    let activeCycleId: string | null = null;
    const cycleByLookup = new Map<string, { id: string; active: boolean }>();
    for (const doc of cyclesSnap.docs) {
      const data = doc.data();
      const isActive = data.status === "active" && data.active === true;
      if (isActive && !activeCycleId) activeCycleId = doc.id;
      const entry = { id: doc.id, active: isActive };
      if (typeof data.code === "string" && data.code) {
        cycleByLookup.set(data.code.toUpperCase(), entry);
      }
      if (typeof data.name === "string" && data.name) {
        cycleByLookup.set(normalizeLookup(data.name), entry);
      }
    }

    const classroomByLookup = new Map<string, string>();
    for (const doc of classroomsSnap.docs) {
      const data = doc.data();
      if (data.active !== true) continue;
      if (typeof data.name === "string" && data.name) {
        classroomByLookup.set(normalizeLookup(data.name), doc.id);
      }
    }

    const subjectByCareerAndCode = new Map<string, { id: string; defaultHoursHundredths: number }>();
    for (const doc of subjectsSnap.docs) {
      const data = doc.data();
      if (data.active !== true) continue;
      const cid = String(data.careerId ?? "");
      const code = String(data.code ?? "").toUpperCase();
      if (cid && code) {
        subjectByCareerAndCode.set(`${cid}__${code}`, {
          id: doc.id,
          defaultHoursHundredths: Number(data.defaultHoursHundredths ?? 300)
        });
      }
    }

    const existingGroupKeys = new Set<string>();
    for (const doc of groupsSnap.docs) {
      const data = doc.data();
      if (data.deleted === true) continue;
      const key = `${String(data.cycleId ?? "")}__${String(data.careerId ?? "")}__${normalizeTextKey(String(data.name ?? ""))}`;
      existingGroupKeys.add(key);
    }

    for (const row of rows) {
      const rawCareer = firstCell(row.values, ["carrera", "codigocarrera"]);
      const groupName = firstCell(row.values, ["grupo", "nombre", "nombregrupo"]);
      const rawQuarter = firstCell(row.values, ["cuatrimestre", "cuatri", "semestre"]);
      const rawModality = firstCell(row.values, ["modalidad"]);
      const rawShift = firstCell(row.values, ["turno"]);
      const rawRoom = firstCell(row.values, ["aula", "salon"]);
      const rawCycle = firstCell(row.values, ["ciclo", "cicloescolar"]);
      const rawSubjects = splitTokens(firstCell(row.values, ["materias", "clavesmaterias"]));

      if (!rawCareer || !groupName || !rawModality) {
        errors.push({
          line: row.lineNumber,
          message: "Faltan campos obligatorios (Carrera, Grupo y Modalidad)."
        });
        continue;
      }

      const career =
        careerByLookup.get(rawCareer.toUpperCase()) ?? careerByLookup.get(normalizeLookup(rawCareer));
      if (!career || !career.active) {
        errors.push({ line: row.lineNumber, message: `Carrera no encontrada o inactiva: "${rawCareer}".` });
        continue;
      }

      if (!canMutateGroup(actor, "create", { careerId: career.id }).ok) {
        errors.push({
          line: row.lineNumber,
          message: `No tienes permiso para crear grupos en la carrera "${career.code || rawCareer}".`
        });
        continue;
      }

      let targetCycleId = activeCycleId;
      if (rawCycle) {
        const matchedCycle =
          cycleByLookup.get(rawCycle.toUpperCase()) ?? cycleByLookup.get(normalizeLookup(rawCycle));
        if (!matchedCycle || !matchedCycle.active) {
          errors.push({ line: row.lineNumber, message: `Ciclo no encontrado o inactivo: "${rawCycle}".` });
          continue;
        }
        targetCycleId = matchedCycle.id;
      }
      if (!targetCycleId) {
        errors.push({ line: row.lineNumber, message: "No hay un ciclo escolar activo en el sistema." });
        continue;
      }

      const quarter = Number(rawQuarter || "1");
      if (!Number.isInteger(quarter) || quarter < 1 || quarter > 12) {
        errors.push({ line: row.lineNumber, message: `Cuatrimestre inválido (${rawQuarter}).` });
        continue;
      }

      const modShift = resolveModalityAndShift(rawModality, rawShift);
      if (!modShift) {
        errors.push({
          line: row.lineNumber,
          message: `Combinación de modalidad/turno inválida ("${rawModality}" / "${rawShift}").`
        });
        continue;
      }

      let classroomId: string | null = null;
      if (rawRoom && normalizeLookup(rawRoom) !== "VIRTUAL") {
        const matchedRoomId = classroomByLookup.get(normalizeLookup(rawRoom));
        if (!matchedRoomId) {
          errors.push({ line: row.lineNumber, message: `Aula no encontrada o inactiva: "${rawRoom}".` });
          continue;
        }
        classroomId = matchedRoomId;
      }

      const subjectsPayload: Array<{ subjectId: string; plannedHoursHundredths: number }> = [];
      let missingSubjectCode: string | null = null;
      for (const codeToken of rawSubjects) {
        const match = subjectByCareerAndCode.get(`${career.id}__${codeToken.toUpperCase()}`);
        if (!match) {
          missingSubjectCode = codeToken;
          break;
        }
        if (!subjectsPayload.some((s) => s.subjectId === match.id)) {
          subjectsPayload.push({
            subjectId: match.id,
            plannedHoursHundredths: match.defaultHoursHundredths
          });
        }
      }
      if (missingSubjectCode) {
        errors.push({
          line: row.lineNumber,
          message: `Materia "${missingSubjectCode}" no existe en la carrera "${career.code}".`
        });
        continue;
      }

      const dedupeKey = `${targetCycleId}__${career.id}__${normalizeTextKey(groupName)}`;
      if (existingGroupKeys.has(dedupeKey)) {
        skippedOrLinkedCount += 1;
        continue;
      }

      const cmdRes = await executePlanningCommand(
        actor!,
        {
          action: "create-group",
          name: groupName,
          cycleId: targetCycleId,
          careerId: career.id,
          quarter,
          classroomId,
          modality: modShift.modality,
          shift: modShift.shift,
          subjects: subjectsPayload
        },
        randomUUID()
      );

      if (cmdRes.body.ok !== true) {
        errors.push({ line: row.lineNumber, message: cmdRes.body.error });
        continue;
      }

      existingGroupKeys.add(dedupeKey);
      createdCount += 1;
    }

    return {
      ok: true,
      summary: {
        kind,
        totalRows: rows.length,
        createdCount,
        skippedOrLinkedCount,
        errorCount: errors.length,
        errors
      }
    };
  }

  // kind === "classrooms" (Admin/Superadmin only, already enforced above).
  const existingRoomsSnap = await db.collection("classrooms").get();
  const existingRoomKeys = new Set<string>(
    existingRoomsSnap.docs.map((doc) =>
      String(doc.data().normalizedName ?? normalizeTextKey(String(doc.data().name ?? "")))
    )
  );

  for (const row of rows) {
    const name = firstCell(row.values, ["aula", "nombre", "salon"]);
    if (!name || name.length < 2) {
      errors.push({ line: row.lineNumber, message: "Falta el nombre del aula (mínimo 2 caracteres)." });
      continue;
    }

    const normName = normalizeTextKey(name);
    if (existingRoomKeys.has(normName)) {
      skippedOrLinkedCount += 1;
      continue;
    }

    const roomKind = firstCell(row.values, ["tipo", "categoria"]);
    const rawCap = firstCell(row.values, ["capacidad", "cupo"]);
    let capacity: number | null = null;
    if (rawCap) {
      const capNum = Number(rawCap);
      if (!Number.isInteger(capNum) || capNum < 0 || capNum > 5000) {
        errors.push({ line: row.lineNumber, message: `Capacidad inválida (${rawCap}).` });
        continue;
      }
      capacity = capNum;
    }

    const res = await upsertClassroom(
      actor,
      {
        name,
        kind: roomKind || "",
        capacity,
        active: true
      },
      `${correlationId}-L${row.lineNumber}`
    );

    if (!res.ok) {
      if (res.status === 409) {
        skippedOrLinkedCount += 1;
      } else {
        errors.push({ line: row.lineNumber, message: res.error });
      }
      continue;
    }

    existingRoomKeys.add(normName);
    createdCount += 1;
  }

  return {
    ok: true,
    summary: {
      kind,
      totalRows: rows.length,
      createdCount,
      skippedOrLinkedCount,
      errorCount: errors.length,
      errors
    }
  };
}
