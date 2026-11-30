import {
  hundredthsToHours,
  isTeacherCompatibleWithRequirements,
  uniqueValidProfileCodes
} from "@/domain/academic/academic-offer";
import {
  validateModalityShift,
  type GroupStatus,
  type Modality,
  type Shift
} from "@/domain/auth/authorization-policy";
import {
  blocksConflictInTemplate,
  type ScheduleModule
} from "@/domain/schedules/schedule-catalog";

export type IncompleteSeverity = "critico" | "advertencia" | "informativo";
export type IncompleteCategory = "docentes" | "materias" | "grupos" | "asignaciones";

export type IncompleteIssue = Readonly<{
  id: string;
  category: IncompleteCategory;
  type: string;
  severity: IncompleteSeverity;
  title: string;
  detail: string;
  entityName: string;
  href: string;
  careerId?: string;
  careerLabel?: string;
  coordinatorId?: string;
  coordinatorLabel?: string;
  groupId?: string;
  groupLabel?: string;
  quarter?: number;
}>;

export type IncompleteDataResult = Readonly<{
  issues: readonly IncompleteIssue[];
  summary: Record<IncompleteCategory, number>;
}>;

export type IncompleteTeacherInput = Readonly<{
  id: string;
  name: string;
  email: string | null;
  maxHoursHundredths: number;
  activeAssignedHoursHundredths: number;
  active: boolean;
  responsibleCoordinatorId: string | null;
  availableProfileCodes: readonly string[];
}>;

export type IncompleteSubjectInput = Readonly<{
  id: string;
  careerId: string;
  careerLabel?: string;
  quarter: number;
  name: string;
  normalizedName: string;
  defaultHoursHundredths: number;
  active: boolean;
  requiredProfileCodes: readonly string[];
}>;

export type IncompleteGroupSubjectInput = Readonly<{
  id: string;
  subjectName: string;
  requiredProfileCode?: string | null;
  catalogRequiredProfileCodes: readonly string[];
}>;

export type IncompleteGroupInput = Readonly<{
  id: string;
  careerId: string;
  careerLabel?: string;
  name: string;
  quarter: number;
  modality: Modality;
  shift: Shift;
  status: GroupStatus;
  classroomId: string | null;
  groupSubjects: readonly IncompleteGroupSubjectInput[];
}>;

export type IncompleteAssignmentInput = Readonly<{
  id: string;
  groupId: string;
  groupName: string;
  groupModality?: Modality;
  careerId: string;
  careerLabel?: string;
  quarter: number;
  teacherId: string | null;
  teacherName: string | null;
  teacherActive: boolean;
  teacherMaxHoursHundredths: number;
  teacherActiveAssignedHoursHundredths: number;
  teacherProfileCodes: readonly string[];
  subjectName: string;
  groupSubjectRequiredProfileCode?: string | null;
  requiredProfileCodes: readonly string[];
  scheduleBlockId: string | null;
  dayOfWeek: number | null;
  startMinute: number | null;
  endMinute: number | null;
  module: ScheduleModule;
  effectiveClassroomId: string | null;
}>;

export function evaluateIncompleteData(input: Readonly<{
  teachers: readonly IncompleteTeacherInput[];
  subjects: readonly IncompleteSubjectInput[];
  groups: readonly IncompleteGroupInput[];
  assignments: readonly IncompleteAssignmentInput[];
  careerCoordinatorByCareerId: ReadonlyMap<string, Readonly<{ id: string; name: string }>>;
  coordinatorNameById?: ReadonlyMap<string, string>;
}>): IncompleteDataResult {
  const issues: IncompleteIssue[] = [];

  for (const teacher of input.teachers) {
    if (!teacher.active) continue;
    const validProfiles = uniqueValidProfileCodes(teacher.availableProfileCodes);
    const assignedHours = hundredthsToHours(teacher.activeAssignedHoursHundredths);
    const maxHours = hundredthsToHours(teacher.maxHoursHundredths);
    const coordinatorId = teacher.responsibleCoordinatorId ?? undefined;
    const coordinatorLabel = coordinatorId
      ? input.coordinatorNameById?.get(coordinatorId)
      : undefined;

    const base = {
      category: "docentes" as const,
      entityName: teacher.name,
      href: "/docentes",
      coordinatorId,
      coordinatorLabel
    };

    if (validProfiles.length === 0) {
      issues.push({
        ...base,
        id: `teacher-${teacher.id}-profiles`,
        type: "docente_sin_perfiles",
        severity: "critico",
        title: "Docente sin perfiles aptos",
        detail: "El docente activo no tiene perfiles asignados y no podrá validarse contra materias."
      });
    }

    if (!teacher.email) {
      issues.push({
        ...base,
        id: `teacher-${teacher.id}-email`,
        type: "docente_sin_correo",
        severity: "advertencia",
        title: "Docente sin correo",
        detail: "El docente activo no tiene correo registrado."
      });
    }

    if (
      !Number.isFinite(teacher.maxHoursHundredths) ||
      teacher.maxHoursHundredths <= 0 ||
      teacher.maxHoursHundredths < teacher.activeAssignedHoursHundredths
    ) {
      issues.push({
        ...base,
        id: `teacher-${teacher.id}-hours`,
        type: "docente_horas_invalidas",
        severity: "critico",
        title: "Horas máximas inválidas",
        detail: `Horas máximas: ${maxHours}. Horas asignadas: ${assignedHours}.`
      });
    }

    if (!teacher.responsibleCoordinatorId) {
      issues.push({
        ...base,
        id: `teacher-${teacher.id}-coordinator`,
        type: "docente_sin_coordinador",
        severity: "advertencia",
        title: "Docente sin coordinador responsable",
        detail: "El docente activo no está asignado a ningún coordinador."
      });
    }
  }

  const subjectsByDuplicateKey = new Map<string, IncompleteSubjectInput[]>();
  for (const subject of input.subjects) {
    const duplicateKey = `${subject.careerId}|${subject.quarter}|${subject.normalizedName}`;
    const list = subjectsByDuplicateKey.get(duplicateKey) ?? [];
    list.push(subject);
    subjectsByDuplicateKey.set(duplicateKey, list);

    if (!subject.active) continue;

    const coordinator = input.careerCoordinatorByCareerId.get(subject.careerId);
    const base = {
      category: "materias" as const,
      entityName: subject.name,
      href: "/carreras",
      careerId: subject.careerId,
      careerLabel: subject.careerLabel,
      coordinatorId: coordinator?.id,
      coordinatorLabel: coordinator?.name,
      quarter: subject.quarter
    };

    if (uniqueValidProfileCodes(subject.requiredProfileCodes).length === 0) {
      issues.push({
        ...base,
        id: `subject-${subject.id}-profile`,
        type: "materia_sin_perfil",
        severity: "advertencia",
        title: "Materia sin perfil requerido",
        detail: "La materia activa no tiene perfiles requeridos configurados."
      });
    }

    if (!Number.isFinite(subject.defaultHoursHundredths) || subject.defaultHoursHundredths <= 0) {
      issues.push({
        ...base,
        id: `subject-${subject.id}-hours`,
        type: "materia_horas_invalidas",
        severity: "critico",
        title: "Carga horaria inválida",
        detail: `Carga registrada: ${hundredthsToHours(subject.defaultHoursHundredths || 0)} h.`
      });
    }

    if (!subject.careerId) {
      issues.push({
        ...base,
        id: `subject-${subject.id}-career`,
        type: "materia_sin_carrera",
        severity: "critico",
        title: "Materia sin carrera",
        detail: "La materia no tiene carrera asociada."
      });
    }
  }

  for (const duplicates of subjectsByDuplicateKey.values()) {
    if (duplicates.length <= 1) continue;
    for (const subject of duplicates) {
      issues.push({
        id: `subject-${subject.id}-duplicate`,
        category: "materias",
        type: "materia_duplicada",
        severity: "advertencia",
        title: "Materia duplicada",
        detail: "Existe más de una materia con la misma carrera, cuatrimestre y nombre normalizado.",
        entityName: subject.name,
        href: "/carreras",
        careerId: subject.careerId,
        careerLabel: subject.careerLabel,
        quarter: subject.quarter
      });
    }
  }

  for (const group of input.groups) {
    if (group.status === "archived") continue;
    const coordinator = input.careerCoordinatorByCareerId.get(group.careerId);
    const base = {
      category: "grupos" as const,
      entityName: group.name,
      href: "/grupos",
      careerId: group.careerId,
      careerLabel: group.careerLabel,
      coordinatorId: coordinator?.id,
      coordinatorLabel: coordinator?.name,
      groupId: group.id,
      groupLabel: group.name,
      quarter: group.quarter
    };

    if (group.groupSubjects.length === 0) {
      issues.push({
        ...base,
        id: `group-${group.id}-subjects`,
        type: "grupo_sin_materias",
        severity: "critico",
        title: "Grupo sin materias",
        detail: "El grupo activo no tiene materias asociadas."
      });
    }

    if (!group.classroomId && group.modality !== "virtual_modular") {
      issues.push({
        ...base,
        id: `group-${group.id}-classroom`,
        type: "grupo_sin_aula",
        severity: "advertencia",
        title: "Grupo sin aula",
        detail: "El grupo no tiene aula fija registrada."
      });
    }

    if (!validateModalityShift(group.modality, group.shift)) {
      issues.push({
        ...base,
        id: `group-${group.id}-modality-shift`,
        type: "grupo_modalidad_turno_invalido",
        severity: "critico",
        title: "Modalidad/turno inválido",
        detail: `${group.modality} no permite turno ${group.shift}.`
      });
    }

    for (const groupSubject of group.groupSubjects) {
      const hasOverride = Boolean(groupSubject.requiredProfileCode?.trim());
      const hasCatalog = uniqueValidProfileCodes(groupSubject.catalogRequiredProfileCodes).length > 0;
      if (!hasOverride && !hasCatalog) {
        issues.push({
          ...base,
          id: `group-subject-${groupSubject.id}-profile`,
          type: "grupo_materia_sin_perfil",
          severity: "advertencia",
          title: "Materia del grupo sin perfil",
          detail: `${groupSubject.subjectName} no tiene perfil requerido definido.`
        });
      }
    }
  }

  for (const assignment of input.assignments) {
    const coordinator = input.careerCoordinatorByCareerId.get(assignment.careerId);
    const base = {
      category: "asignaciones" as const,
      entityName: `${assignment.subjectName} - ${assignment.teacherName ?? "Sin docente"}`,
      href: "/grupos",
      careerId: assignment.careerId,
      careerLabel: assignment.careerLabel,
      coordinatorId: coordinator?.id,
      coordinatorLabel: coordinator?.name,
      groupId: assignment.groupId,
      groupLabel: assignment.groupName,
      quarter: assignment.quarter
    };

    if (!assignment.teacherId || !assignment.teacherActive) {
      issues.push({
        ...base,
        id: `assignment-${assignment.id}-teacher`,
        type: "asignacion_sin_docente",
        severity: "critico",
        title: "Asignación sin docente activo",
        detail: "La asignación activa no tiene docente activo."
      });
    }

    if (!assignment.scheduleBlockId) {
      issues.push({
        ...base,
        id: `assignment-${assignment.id}-block`,
        type: "asignacion_sin_bloque",
        severity: "critico",
        title: "Asignación sin bloque de horario",
        detail: "La asignación activa no tiene bloque de horario."
      });
    }

    if (!assignment.effectiveClassroomId && assignment.groupModality !== "virtual_modular") {
      issues.push({
        ...base,
        id: `assignment-${assignment.id}-classroom`,
        type: "asignacion_sin_aula",
        severity: "advertencia",
        title: "Asignación sin aula",
        detail: "La asignación no tiene aula efectiva asignada."
      });
    }

    const compatible = isTeacherCompatibleWithRequirements({
      teacherProfileCodes: assignment.teacherProfileCodes,
      groupSubjectRequiredProfileCode: assignment.groupSubjectRequiredProfileCode,
      subjectRequiredProfileCodes: assignment.requiredProfileCodes
    });
    if (!compatible) {
      issues.push({
        ...base,
        id: `assignment-${assignment.id}-profile`,
        type: "asignacion_docente_sin_perfil",
        severity: "critico",
        title: "Docente no cumple perfil",
        detail: `Requerido: ${assignment.requiredProfileCodes.join(", ") || assignment.groupSubjectRequiredProfileCode}. Docente: ${assignment.teacherProfileCodes.join(", ") || "sin perfiles"}.`
      });
    }

    if (assignment.teacherActiveAssignedHoursHundredths > assignment.teacherMaxHoursHundredths) {
      issues.push({
        ...base,
        id: `assignment-${assignment.id}-max-hours`,
        type: "asignacion_excede_horas",
        severity: "critico",
        title: "Docente excede horas máximas",
        detail: `${hundredthsToHours(assignment.teacherActiveAssignedHoursHundredths)} / ${hundredthsToHours(assignment.teacherMaxHoursHundredths)} h.`
      });
    }
  }

  for (let i = 0; i < input.assignments.length; i += 1) {
    for (let j = i + 1; j < input.assignments.length; j += 1) {
      const left = input.assignments[i];
      const right = input.assignments[j];
      if (
        left.dayOfWeek === null ||
        left.startMinute === null ||
        left.endMinute === null ||
        right.dayOfWeek === null ||
        right.startMinute === null ||
        right.endMinute === null
      ) {
        continue;
      }

      const overlap = blocksConflictInTemplate(
        {
          dayOfWeek: left.dayOfWeek,
          startMinute: left.startMinute,
          endMinute: left.endMinute,
          module: left.module
        },
        {
          dayOfWeek: right.dayOfWeek,
          startMinute: right.startMinute,
          endMinute: right.endMinute,
          module: right.module
        }
      );
      if (!overlap) continue;

      if (left.teacherId && left.teacherId === right.teacherId) {
        for (const [assignment, other] of [
          [left, right],
          [right, left]
        ]) {
          issues.push({
            id: `assignment-${assignment.id}-teacher-collision-${other.id}`,
            category: "asignaciones",
            type: "asignacion_choque_docente",
            severity: "critico",
            title: "Choque de horario del docente",
            detail: "El docente aparece en más de una asignación activa en horario simultáneo.",
            entityName: assignment.teacherName ?? "Docente",
            href: "/grupos",
            careerId: assignment.careerId,
            careerLabel: assignment.careerLabel,
            groupId: assignment.groupId,
            groupLabel: assignment.groupName,
            quarter: assignment.quarter
          });
        }
      }

      if (left.groupId === right.groupId) {
        for (const [assignment, other] of [
          [left, right],
          [right, left]
        ]) {
          issues.push({
            id: `assignment-${assignment.id}-group-collision-${other.id}`,
            category: "asignaciones",
            type: "asignacion_choque_grupo",
            severity: "critico",
            title: "Choque de horario del grupo",
            detail: "El grupo tiene más de una asignación activa en horario simultáneo.",
            entityName: assignment.groupName,
            href: "/grupos",
            careerId: assignment.careerId,
            careerLabel: assignment.careerLabel,
            groupId: assignment.groupId,
            groupLabel: assignment.groupName,
            quarter: assignment.quarter
          });
        }
      }

      if (
        left.effectiveClassroomId &&
        left.effectiveClassroomId === right.effectiveClassroomId
      ) {
        for (const [assignment, other] of [
          [left, right],
          [right, left]
        ]) {
          issues.push({
            id: `assignment-${assignment.id}-classroom-collision-${other.id}`,
            category: "asignaciones",
            type: "asignacion_choque_aula",
            severity: "critico",
            title: "Choque de horario del aula",
            detail: "El aula aparece en más de una asignación activa en horario simultáneo.",
            entityName: assignment.groupName,
            href: "/grupos",
            careerId: assignment.careerId,
            careerLabel: assignment.careerLabel,
            groupId: assignment.groupId,
            groupLabel: assignment.groupName,
            quarter: assignment.quarter
          });
        }
      }
    }
  }

  const summary: Record<IncompleteCategory, number> = {
    docentes: issues.filter((issue) => issue.category === "docentes").length,
    materias: issues.filter((issue) => issue.category === "materias").length,
    grupos: issues.filter((issue) => issue.category === "grupos").length,
    asignaciones: issues.filter((issue) => issue.category === "asignaciones").length
  };

  return { issues, summary };
}
