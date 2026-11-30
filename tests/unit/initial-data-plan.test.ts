import { describe, expect, it } from "vitest";
import {
  INITIAL_CAPTURE_ORDER,
  validateInitialCatalogBundle,
  type InitialCatalogBundle
} from "../../src/domain/initialization/initial-data-plan";

const validBundle: InitialCatalogBundle = {
  teacherProfiles: [
    { code: "ING_SIS", name: "Ingeniería en Sistemas" },
    { code: "MAT", name: "Matemáticas" }
  ],
  careers: [
    { code: "ISC", name: "Ingeniería en Sistemas Computacionales" },
    { code: "DER", name: "Licenciatura en Derecho" }
  ],
  coordinators: [
    { email: "coord.isc@institucion.test", displayName: "Coord Sistemas", careerCodes: ["ISC"] },
    { email: "coord.der@institucion.test", displayName: "Coord Derecho", careerCodes: ["DER"] }
  ],
  subjects: [
    {
      careerCode: "ISC",
      code: "ISC06",
      name: "Bases de Datos",
      quarter: 3,
      defaultHours: 4,
      requiredProfileCodes: ["ING_SIS"]
    }
  ],
  teachers: [
    {
      name: "Dra. Ana Pérez",
      email: "ana@institucion.test",
      maxHours: 20,
      responsibleCoordinatorEmail: "coord.isc@institucion.test",
      coordinatorEmails: ["coord.isc@institucion.test", "coord.der@institucion.test"],
      availableProfileCodes: ["ING_SIS", "MAT"]
    }
  ],
  classrooms: [{ name: "Aula A-101", kind: "General", capacity: 35 }],
  scheduleTemplates: [
    {
      code: "sabatino-matutino",
      label: "Sabatino matutino",
      modality: "sabatino",
      shift: "matutino",
      startsAt: "08:00",
      endsAt: "13:00"
    }
  ],
  scheduleBlocks: [
    {
      templateCode: "sabatino-matutino",
      dayOfWeek: 6,
      startsAt: "08:00",
      endsAt: "09:30",
      module: 1
    },
    {
      templateCode: "sabatino-matutino",
      dayOfWeek: 6,
      startsAt: "08:00",
      endsAt: "09:30",
      module: 2
    }
  ],
  initialCycle: {
    code: "2026-3",
    name: "Septiembre - Diciembre 2026",
    module1Dates: ["2026-09-05", "2026-09-12"],
    module2Dates: ["2026-10-17", "2026-10-24"]
  }
};

describe("T22 initial catalog bundle definition and validation", () => {
  it("defines the deterministic capture order starting with initial admin bootstrap", () => {
    expect(INITIAL_CAPTURE_ORDER[0].step).toBe("initial_admin_bootstrap");
    expect(INITIAL_CAPTURE_ORDER.map((item) => item.step)).toEqual([
      "initial_admin_bootstrap",
      "teacher_profiles",
      "careers",
      "coordinators_and_scope",
      "subjects_and_requirements",
      "teachers_and_profiles",
      "classrooms",
      "schedule_templates_and_blocks",
      "initial_active_cycle"
    ]);
  });

  it("accepts a coherent initial catalog bundle with zero issues", () => {
    expect(validateInitialCatalogBundle(validBundle)).toEqual({ ok: true, errors: [] });
  });

  it("rejects shared career across coordinators (AC04), duplicate subject code, missing references, and overlapping module dates", () => {
    const broken: InitialCatalogBundle = {
      ...validBundle,
      coordinators: [
        { email: "coord.isc@institucion.test", displayName: "Coord A", careerCodes: ["ISC"] },
        { email: "coord.der@institucion.test", displayName: "Coord B", careerCodes: ["ISC"] }
      ],
      subjects: [
        ...validBundle.subjects,
        {
          careerCode: "ISC",
          code: "isc06",
          name: "Otra Materia",
          quarter: 4,
          defaultHours: 3,
          requiredProfileCodes: ["NO_EXISTE"]
        }
      ],
      scheduleBlocks: [
        {
          templateCode: "sabatino-matutino",
          dayOfWeek: 6,
          startsAt: "08:00",
          endsAt: "09:30",
          module: 0
        }
      ],
      initialCycle: {
        code: "2026-3",
        name: "Ciclo Inválido",
        module1Dates: ["2026-09-12"],
        module2Dates: ["2026-09-12"]
      }
    };

    const result = validateInitialCatalogBundle(broken);
    expect(result.ok).toBe(false);
    const codes = new Set(result.errors.map((err) => err.code));
    expect(codes.has("career-shared-between-coordinators")).toBe(true);
    expect(codes.has("duplicate-subject-code")).toBe(true);
    expect(codes.has("unknown-profile-reference")).toBe(true);
    expect(codes.has("invalid-module-for-modality")).toBe(true);
    expect(codes.has("module-dates-overlap")).toBe(true);
  });
});
