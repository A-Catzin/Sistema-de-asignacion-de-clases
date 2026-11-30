import { isLoopbackHost } from "@/lib/env";
import type { InitialCatalogBundle } from "@/domain/initialization/initial-data-plan";

export function assertLocalEmulatorSeedEnvironment(
  env: Record<string, string | undefined>
): Readonly<{
  projectId: string;
  authEmulatorHost: string;
  firestoreEmulatorHost: string;
}> {
  const projectId = env.FIREBASE_PROJECT_ID?.trim() ?? "";
  if (!projectId.startsWith("demo-")) {
    throw new Error(
      `Seed refused: FIREBASE_PROJECT_ID must start with "demo-" for local emulators (received "${projectId || "(empty)"}").`
    );
  }

  const authEmulatorHost = env.FIREBASE_AUTH_EMULATOR_HOST?.trim() ?? "";
  const firestoreEmulatorHost = env.FIRESTORE_EMULATOR_HOST?.trim() ?? "";
  if (!authEmulatorHost || !isLoopbackHost(authEmulatorHost)) {
    throw new Error("Seed refused: FIREBASE_AUTH_EMULATOR_HOST must be a loopback host:port.");
  }
  if (!firestoreEmulatorHost || !isLoopbackHost(firestoreEmulatorHost)) {
    throw new Error("Seed refused: FIRESTORE_EMULATOR_HOST must be a loopback host:port.");
  }

  return { projectId, authEmulatorHost, firestoreEmulatorHost };
}

export function buildSyntheticDemoBundle(): InitialCatalogBundle {
  return {
    teacherProfiles: [
      { code: "ING_SIS", name: "Ingeniería en Sistemas" },
      { code: "MAT", name: "Matemáticas Aplicadas" },
      { code: "DER_GEN", name: "Derecho General" }
    ],
    careers: [
      { code: "ISC", name: "Ingeniería en Sistemas Computacionales" },
      { code: "DER", name: "Licenciatura en Derecho" }
    ],
    coordinators: [
      {
        email: "coord.isc@demo.local",
        displayName: "Coordinación Sistemas (Demo)",
        careerCodes: ["ISC"]
      },
      {
        email: "coord.der@demo.local",
        displayName: "Coordinación Derecho (Demo)",
        careerCodes: ["DER"]
      }
    ],
    subjects: [
      {
        careerCode: "ISC",
        code: "ISC06",
        name: "Bases de Datos",
        quarter: 3,
        defaultHours: 4,
        requiredProfileCodes: ["ING_SIS"]
      },
      {
        careerCode: "ISC",
        code: "ISC07",
        name: "Álgebra Lineal",
        quarter: 3,
        defaultHours: 3,
        requiredProfileCodes: ["MAT", "ING_SIS"]
      },
      {
        careerCode: "DER",
        code: "DER01",
        name: "Derecho Constitucional",
        quarter: 2,
        defaultHours: 3,
        requiredProfileCodes: ["DER_GEN"]
      },
      {
        careerCode: "DER",
        code: "DER02",
        name: "Metodología Jurídica",
        quarter: 2,
        defaultHours: 2,
        requiredProfileCodes: ["DER_GEN"]
      }
    ],
    teachers: [
      {
        name: "Dra. Ana Demo",
        email: "ana.demo@demo.local",
        maxHours: 20,
        responsibleCoordinatorEmail: "coord.isc@demo.local",
        coordinatorEmails: ["coord.isc@demo.local", "coord.der@demo.local"],
        availableProfileCodes: ["ING_SIS", "MAT", "DER_GEN"]
      },
      {
        name: "Mtro. Carlos Demo",
        email: "carlos.demo@demo.local",
        maxHours: 16,
        responsibleCoordinatorEmail: "coord.isc@demo.local",
        coordinatorEmails: ["coord.isc@demo.local"],
        availableProfileCodes: ["ING_SIS"]
      },
      {
        name: "Lic. Laura Demo",
        email: "laura.demo@demo.local",
        maxHours: 18,
        responsibleCoordinatorEmail: "coord.der@demo.local",
        coordinatorEmails: ["coord.der@demo.local"],
        availableProfileCodes: ["DER_GEN"]
      }
    ],
    classrooms: [
      { name: "Aula A-101", kind: "General", capacity: 35 },
      { name: "Lab Redes L-02", kind: "Laboratorio", capacity: 28 },
      { name: "Aula B-204", kind: "General", capacity: 40 }
    ],
    scheduleTemplates: [
      {
        code: "escolarizado-matutino",
        label: "Escolarizado matutino",
        modality: "escolarizado",
        shift: "matutino",
        startsAt: "07:00",
        endsAt: "14:00"
      },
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
        templateCode: "escolarizado-matutino",
        dayOfWeek: 1,
        startsAt: "08:00",
        endsAt: "10:00",
        module: 0
      },
      {
        templateCode: "escolarizado-matutino",
        dayOfWeek: 3,
        startsAt: "08:00",
        endsAt: "10:00",
        module: 0
      },
      {
        templateCode: "escolarizado-matutino",
        dayOfWeek: 2,
        startsAt: "10:00",
        endsAt: "12:00",
        module: 0
      },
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
      },
      {
        templateCode: "sabatino-matutino",
        dayOfWeek: 6,
        startsAt: "10:00",
        endsAt: "11:30",
        module: 1
      }
    ],
    initialCycle: {
      code: "2026-3",
      name: "Septiembre - Diciembre 2026 (Demo)",
      module1Dates: ["2026-09-05", "2026-09-12", "2026-09-19", "2026-09-26"],
      module2Dates: ["2026-10-17", "2026-10-24", "2026-10-31", "2026-11-07"]
    }
  };
}
