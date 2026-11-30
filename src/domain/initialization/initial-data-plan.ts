import {
  isValidCareerCode,
  isValidProfileCode,
  isValidSubjectCode,
  normalizeCareerCode,
  normalizeProfileCode,
  normalizeSubjectCode,
  normalizeTextKey
} from "@/domain/academic/academic-offer";
import {
  validateModalityShift,
  type Modality,
  type Shift
} from "@/domain/auth/authorization-policy";
import {
  blocksConflictInTemplate,
  isValidModuleForModality,
  isValidTemplateCode,
  normalizeTemplateCode,
  parseHhMmToMinutes,
  validateCycleModuleSchedule,
  type ScheduleModule,
  type Weekday
} from "@/domain/schedules/schedule-catalog";

export type InitialCaptureStep = Readonly<{
  step:
    | "initial_admin_bootstrap"
    | "teacher_profiles"
    | "careers"
    | "coordinators_and_scope"
    | "subjects_and_requirements"
    | "teachers_and_profiles"
    | "classrooms"
    | "schedule_templates_and_blocks"
    | "initial_active_cycle";
  ownerRole: "admin";
  collection: string;
  dependsOn: readonly string[];
  description: string;
}>;

export const INITIAL_CAPTURE_ORDER: readonly InitialCaptureStep[] = [
  {
    step: "initial_admin_bootstrap",
    ownerRole: "admin",
    collection: "systemBootstrap/initialAdmin + userProfiles",
    dependsOn: [],
    description: "Create the single initial active administrator account via controlled bootstrap."
  },
  {
    step: "teacher_profiles",
    ownerRole: "admin",
    collection: "teacherProfiles",
    dependsOn: ["initial_admin_bootstrap"],
    description: "Register valid teacher profile codes before subjects and teachers."
  },
  {
    step: "careers",
    ownerRole: "admin",
    collection: "careers + careerCodes",
    dependsOn: ["initial_admin_bootstrap"],
    description: "Register academic careers with unique normalized codes."
  },
  {
    step: "coordinators_and_scope",
    ownerRole: "admin",
    collection: "userProfiles + coordinators + coordinatorCareers",
    dependsOn: ["careers"],
    description: "Provision coordinator accounts and assign exclusive careers (AC04)."
  },
  {
    step: "subjects_and_requirements",
    ownerRole: "admin",
    collection: "subjects + subjectCodes + subjectKeys + subjectRequirements",
    dependsOn: ["careers", "teacher_profiles"],
    description: "Register subjects with per-career Clave (no Creditos) and required profiles."
  },
  {
    step: "teachers_and_profiles",
    ownerRole: "admin",
    collection: "teachers + teacherNames + teacherAvailableProfiles + coordinatorTeachers",
    dependsOn: ["teacher_profiles", "coordinators_and_scope"],
    description: "Register active teachers, max hours, responsible coordinator, and linked scopes."
  },
  {
    step: "classrooms",
    ownerRole: "admin",
    collection: "classrooms + classroomNames",
    dependsOn: ["initial_admin_bootstrap"],
    description: "Register physical classrooms with unique normalized names."
  },
  {
    step: "schedule_templates_and_blocks",
    ownerRole: "admin",
    collection: "scheduleTemplates + scheduleBlocks",
    dependsOn: ["initial_admin_bootstrap"],
    description: "Register modality/shift templates and base time blocks with explicit 0|1|2 modules."
  },
  {
    step: "initial_active_cycle",
    ownerRole: "admin",
    collection: "academicCycles + academicCycleCodes + systemLocks/activeAcademicCycle",
    dependsOn: ["initial_admin_bootstrap"],
    description: "Create the initial active academic cycle with default Module 1 and Module 2 dates (PD-06)."
  }
];

export type InitialCatalogBundle = Readonly<{
  teacherProfiles: readonly Readonly<{ code: string; name: string }>[];
  careers: readonly Readonly<{ code: string; name: string }>[];
  coordinators: readonly Readonly<{
    email: string;
    displayName: string;
    careerCodes: readonly string[];
  }>[];
  subjects: readonly Readonly<{
    careerCode: string;
    code: string;
    name: string;
    quarter: number;
    defaultHours: number;
    requiredProfileCodes: readonly string[];
  }>[];
  teachers: readonly Readonly<{
    name: string;
    email?: string | null;
    maxHours: number;
    responsibleCoordinatorEmail?: string | null;
    coordinatorEmails?: readonly string[];
    availableProfileCodes: readonly string[];
  }>[];
  classrooms: readonly Readonly<{
    name: string;
    kind?: string | null;
    capacity?: number | null;
  }>[];
  scheduleTemplates: readonly Readonly<{
    code: string;
    label: string;
    modality: Modality;
    shift: Shift;
    startsAt: string;
    endsAt: string;
  }>[];
  scheduleBlocks: readonly Readonly<{
    templateCode: string;
    dayOfWeek: Weekday;
    startsAt: string;
    endsAt: string;
    module: ScheduleModule;
  }>[];
  initialCycle: Readonly<{
    code: string;
    name: string;
    module1Dates: readonly string[];
    module2Dates: readonly string[];
  }>;
}>;

export type InitialCatalogValidationError = Readonly<{
  code: string;
  path: string;
  message: string;
}>;

export function validateInitialCatalogBundle(
  bundle: InitialCatalogBundle
): Readonly<{ ok: boolean; errors: readonly InitialCatalogValidationError[] }> {
  const errors: InitialCatalogValidationError[] = [];

  const profileCodes = new Set<string>();
  bundle.teacherProfiles.forEach((profile, index) => {
    if (!isValidProfileCode(profile.code)) {
      errors.push({
        code: "invalid-profile-code",
        path: `teacherProfiles[${index}].code`,
        message: `Invalid teacher profile code: ${profile.code}`
      });
      return;
    }
    const normalized = normalizeProfileCode(profile.code);
    if (profileCodes.has(normalized)) {
      errors.push({
        code: "duplicate-profile-code",
        path: `teacherProfiles[${index}].code`,
        message: `Duplicate teacher profile code: ${normalized}`
      });
    }
    profileCodes.add(normalized);
  });

  const careerCodes = new Set<string>();
  bundle.careers.forEach((career, index) => {
    if (!isValidCareerCode(career.code)) {
      errors.push({
        code: "invalid-career-code",
        path: `careers[${index}].code`,
        message: `Invalid career code: ${career.code}`
      });
      return;
    }
    const normalized = normalizeCareerCode(career.code);
    if (careerCodes.has(normalized)) {
      errors.push({
        code: "duplicate-career-code",
        path: `careers[${index}].code`,
        message: `Duplicate career code: ${normalized}`
      });
    }
    careerCodes.add(normalized);
  });

  const coordinatorEmails = new Set<string>();
  const careerOwner = new Map<string, string>();
  bundle.coordinators.forEach((coord, index) => {
    const email = coord.email.trim().toLowerCase();
    if (!email || !email.includes("@")) {
      errors.push({
        code: "invalid-coordinator-email",
        path: `coordinators[${index}].email`,
        message: `Invalid coordinator email: ${coord.email}`
      });
      return;
    }
    if (coordinatorEmails.has(email)) {
      errors.push({
        code: "duplicate-coordinator-email",
        path: `coordinators[${index}].email`,
        message: `Duplicate coordinator email: ${email}`
      });
    }
    coordinatorEmails.add(email);

    for (const rawCareerCode of coord.careerCodes) {
      const normalized = normalizeCareerCode(rawCareerCode);
      if (!careerCodes.has(normalized)) {
        errors.push({
          code: "unknown-career-reference",
          path: `coordinators[${index}].careerCodes`,
          message: `Unknown career code referenced by coordinator: ${normalized}`
        });
        continue;
      }
      const existingOwner = careerOwner.get(normalized);
      if (existingOwner && existingOwner !== email) {
        errors.push({
          code: "career-shared-between-coordinators",
          path: `coordinators[${index}].careerCodes`,
          message: `Career ${normalized} cannot be assigned to multiple coordinators (AC04).`
        });
      } else {
        careerOwner.set(normalized, email);
      }
    }
  });

  const subjectCodeKeys = new Set<string>();
  const subjectNameKeys = new Set<string>();
  bundle.subjects.forEach((subject, index) => {
    const careerCode = normalizeCareerCode(subject.careerCode);
    if (!careerCodes.has(careerCode)) {
      errors.push({
        code: "unknown-career-reference",
        path: `subjects[${index}].careerCode`,
        message: `Unknown career code on subject: ${careerCode}`
      });
    }
    if (!isValidSubjectCode(subject.code)) {
      errors.push({
        code: "invalid-subject-code",
        path: `subjects[${index}].code`,
        message: `Invalid subject code (Clave): ${subject.code}`
      });
    } else {
      const normalizedCode = normalizeSubjectCode(subject.code);
      const codeKey = `${careerCode}__${normalizedCode}`;
      if (subjectCodeKeys.has(codeKey)) {
        errors.push({
          code: "duplicate-subject-code",
          path: `subjects[${index}].code`,
          message: `Duplicate subject code ${normalizedCode} in career ${careerCode}.`
        });
      }
      subjectCodeKeys.add(codeKey);
    }

    const nameKey = `${careerCode}__${subject.quarter}__${normalizeTextKey(subject.name)}`;
    if (subjectNameKeys.has(nameKey)) {
      errors.push({
        code: "duplicate-subject-name",
        path: `subjects[${index}].name`,
        message: `Duplicate subject name in ${careerCode} Q${subject.quarter}: ${subject.name}`
      });
    }
    subjectNameKeys.add(nameKey);

    if (!Number.isInteger(subject.quarter) || subject.quarter < 1 || subject.quarter > 12) {
      errors.push({
        code: "invalid-quarter",
        path: `subjects[${index}].quarter`,
        message: `Subject quarter must be between 1 and 12.`
      });
    }
    if (!Number.isFinite(subject.defaultHours) || subject.defaultHours <= 0 || subject.defaultHours > 99) {
      errors.push({
        code: "invalid-default-hours",
        path: `subjects[${index}].defaultHours`,
        message: `Subject defaultHours must be > 0 and <= 99.`
      });
    }
    for (const reqCode of subject.requiredProfileCodes) {
      const normalized = normalizeProfileCode(reqCode);
      if (!profileCodes.has(normalized)) {
        errors.push({
          code: "unknown-profile-reference",
          path: `subjects[${index}].requiredProfileCodes`,
          message: `Unknown profile code on subject: ${normalized}`
        });
      }
    }
  });

  const teacherNames = new Set<string>();
  bundle.teachers.forEach((teacher, index) => {
    const normalized = normalizeTextKey(teacher.name);
    if (teacherNames.has(normalized)) {
      errors.push({
        code: "duplicate-teacher-name",
        path: `teachers[${index}].name`,
        message: `Duplicate teacher name: ${teacher.name}`
      });
    }
    teacherNames.add(normalized);

    if (!Number.isFinite(teacher.maxHours) || teacher.maxHours < 0 || teacher.maxHours > 99) {
      errors.push({
        code: "invalid-teacher-max-hours",
        path: `teachers[${index}].maxHours`,
        message: `Teacher maxHours must be between 0 and 99.`
      });
    }

    if (teacher.responsibleCoordinatorEmail) {
      const respEmail = teacher.responsibleCoordinatorEmail.trim().toLowerCase();
      if (!coordinatorEmails.has(respEmail)) {
        errors.push({
          code: "unknown-coordinator-reference",
          path: `teachers[${index}].responsibleCoordinatorEmail`,
          message: `Unknown responsible coordinator: ${respEmail}`
        });
      }
    }
    for (const linkedEmail of teacher.coordinatorEmails ?? []) {
      const normalizedEmail = linkedEmail.trim().toLowerCase();
      if (!coordinatorEmails.has(normalizedEmail)) {
        errors.push({
          code: "unknown-coordinator-reference",
          path: `teachers[${index}].coordinatorEmails`,
          message: `Unknown linked coordinator: ${normalizedEmail}`
        });
      }
    }
    for (const profCode of teacher.availableProfileCodes) {
      const normalizedProf = normalizeProfileCode(profCode);
      if (!profileCodes.has(normalizedProf)) {
        errors.push({
          code: "unknown-profile-reference",
          path: `teachers[${index}].availableProfileCodes`,
          message: `Unknown profile code on teacher: ${normalizedProf}`
        });
      }
    }
  });

  const classroomNames = new Set<string>();
  bundle.classrooms.forEach((room, index) => {
    const normalized = normalizeTextKey(room.name);
    if (classroomNames.has(normalized)) {
      errors.push({
        code: "duplicate-classroom-name",
        path: `classrooms[${index}].name`,
        message: `Duplicate classroom name: ${room.name}`
      });
    }
    classroomNames.add(normalized);
  });

  const templatesByCode = new Map<
    string,
    { modality: Modality; shift: Shift; startMinute: number; endMinute: number }
  >();
  const modalityShifts = new Set<string>();
  bundle.scheduleTemplates.forEach((tpl, index) => {
    if (!isValidTemplateCode(tpl.code)) {
      errors.push({
        code: "invalid-template-code",
        path: `scheduleTemplates[${index}].code`,
        message: `Invalid template code: ${tpl.code}`
      });
      return;
    }
    const normalizedCode = normalizeTemplateCode(tpl.code);
    if (templatesByCode.has(normalizedCode)) {
      errors.push({
        code: "duplicate-template-code",
        path: `scheduleTemplates[${index}].code`,
        message: `Duplicate template code: ${normalizedCode}`
      });
    }
    if (!validateModalityShift(tpl.modality, tpl.shift)) {
      errors.push({
        code: "invalid-modality-shift",
        path: `scheduleTemplates[${index}]`,
        message: `Invalid modality/shift pair: ${tpl.modality}/${tpl.shift}`
      });
    }
    const pairKey = `${tpl.modality}__${tpl.shift}`;
    if (modalityShifts.has(pairKey)) {
      errors.push({
        code: "duplicate-modality-shift",
        path: `scheduleTemplates[${index}]`,
        message: `Duplicate modality/shift template: ${pairKey}`
      });
    }
    modalityShifts.add(pairKey);

    try {
      const startMinute = parseHhMmToMinutes(tpl.startsAt);
      const endMinute = parseHhMmToMinutes(tpl.endsAt);
      if (endMinute <= startMinute) {
        errors.push({
          code: "invalid-time-range",
          path: `scheduleTemplates[${index}]`,
          message: `Template end time must be after start time.`
        });
      } else {
        templatesByCode.set(normalizedCode, {
          modality: tpl.modality,
          shift: tpl.shift,
          startMinute,
          endMinute
        });
      }
    } catch {
      errors.push({
        code: "invalid-time-format",
        path: `scheduleTemplates[${index}]`,
        message: `Template times must use HH:MM format.`
      });
    }
  });

  const seenBlocksByTemplate = new Map<
    string,
    Array<{ dayOfWeek: number; startMinute: number; endMinute: number; module: ScheduleModule }>
  >();
  bundle.scheduleBlocks.forEach((block, index) => {
    const normalizedTplCode = normalizeTemplateCode(block.templateCode);
    const template = templatesByCode.get(normalizedTplCode);
    if (!template) {
      errors.push({
        code: "unknown-template-reference",
        path: `scheduleBlocks[${index}].templateCode`,
        message: `Unknown template code on block: ${normalizedTplCode}`
      });
      return;
    }

    if (!isValidModuleForModality(template.modality, block.module)) {
      errors.push({
        code: "invalid-module-for-modality",
        path: `scheduleBlocks[${index}].module`,
        message: `Module ${block.module} is not valid for modality ${template.modality}.`
      });
    }

    try {
      const startMinute = parseHhMmToMinutes(block.startsAt);
      const endMinute = parseHhMmToMinutes(block.endsAt);
      if (endMinute <= startMinute) {
        errors.push({
          code: "invalid-time-range",
          path: `scheduleBlocks[${index}]`,
          message: `Block end time must be after start time.`
        });
        return;
      }
      if (startMinute < template.startMinute || endMinute > template.endMinute) {
        errors.push({
          code: "block-outside-template-window",
          path: `scheduleBlocks[${index}]`,
          message: `Block interval falls outside template window.`
        });
      }
      const existing = seenBlocksByTemplate.get(normalizedTplCode) ?? [];
      const candidate = {
        dayOfWeek: block.dayOfWeek,
        startMinute,
        endMinute,
        module: block.module
      };
      if (existing.some((other) => blocksConflictInTemplate(candidate, other))) {
        errors.push({
          code: "overlapping-base-block",
          path: `scheduleBlocks[${index}]`,
          message: `Base block overlaps with another base block in ${normalizedTplCode}.`
        });
      }
      existing.push(candidate);
      seenBlocksByTemplate.set(normalizedTplCode, existing);
    } catch {
      errors.push({
        code: "invalid-time-format",
        path: `scheduleBlocks[${index}]`,
        message: `Block times must use HH:MM format.`
      });
    }
  });

  if (!bundle.initialCycle.code.trim() || !bundle.initialCycle.name.trim()) {
    errors.push({
      code: "invalid-initial-cycle",
      path: "initialCycle",
      message: "Initial academic cycle requires non-empty code and name."
    });
  }
  const cycleDatesCheck = validateCycleModuleSchedule({
    module1Dates: bundle.initialCycle.module1Dates,
    module2Dates: bundle.initialCycle.module2Dates
  });
  if (!cycleDatesCheck.ok) {
    errors.push({
      code: cycleDatesCheck.reason,
      path: "initialCycle",
      message: `Invalid initial cycle module dates (${cycleDatesCheck.reason}).`
    });
  }

  return { ok: errors.length === 0, errors };
}
