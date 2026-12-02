import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const LOOPBACK_PATTERN = /^(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}$/;

const LOCAL_DEMO_PASSWORD = process.env.LOCAL_DEMO_PASSWORD ?? "DemoLocal123!";
const LOCAL_DEMO_SUPERADMIN_EMAIL = "superadmin@demo.local";
const LOCAL_DEMO_ADMIN_EMAIL = "admin@demo.local";

function normalizeTextKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
}

function base64Key(parts: unknown[]): string {
  return Buffer.from(JSON.stringify(parts)).toString("base64url");
}

function assertLocalEmulatorEnv() {
  const projectId = (process.env.FIREBASE_PROJECT_ID ?? "demo-sistema-asignacion").trim();
  const authEmulatorHost = (process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099").trim();
  const firestoreEmulatorHost = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").trim();

  if (!projectId.startsWith("demo-")) {
    throw new Error(`Seed refused: FIREBASE_PROJECT_ID must start with "demo-".`);
  }
  if (!LOOPBACK_PATTERN.test(authEmulatorHost) || !LOOPBACK_PATTERN.test(firestoreEmulatorHost)) {
    throw new Error("Seed refused: emulator hosts must be loopback host:port.");
  }

  process.env.FIREBASE_AUTH_EMULATOR_HOST = authEmulatorHost;
  process.env.FIRESTORE_EMULATOR_HOST = firestoreEmulatorHost;

  return { projectId, authEmulatorHost, firestoreEmulatorHost };
}

async function ensureAuthUser(
  auth: ReturnType<typeof getAuth>,
  email: string,
  displayName: string,
  password: string,
  reset: boolean
): Promise<string> {
  try {
    const existing = await auth.getUserByEmail(email);
    if (reset) {
      await auth.updateUser(existing.uid, { displayName, password, disabled: false });
    }
    return existing.uid;
  } catch {
    const created = await auth.createUser({
      email,
      password,
      displayName,
      emailVerified: true,
      disabled: false
    });
    return created.uid;
  }
}

async function upsertUserProfile(
  db: ReturnType<typeof getFirestore>,
  uid: string,
  data: Record<string, unknown>,
  reset: boolean
) {
  const ref = db.collection("userProfiles").doc(uid);
  if (!reset) {
    const snap = await ref.get();
    if (snap.exists) {
      return;
    }
  }
  await ref.set(data);
}

async function main() {
  const env = assertLocalEmulatorEnv();
  const reset = process.argv.includes("--reset");

  const app = getApps().length > 0 ? getApps()[0] : initializeApp({ projectId: env.projectId });
  const auth = getAuth(app);
  const db = getFirestore(app);
  const nowIso = new Date().toISOString();

  if (reset) {
    const collections = [
      "systemBootstrap",
      "systemLocks",
      "userProfiles",
      "coordinators",
      "coordinatorCareers",
      "coordinatorTeachers",
      "teacherProfiles",
      "careers",
      "careerCodes",
      "subjects",
      "subjectCodes",
      "subjectKeys",
      "subjectRequirements",
      "teachers",
      "teacherNames",
      "teacherAvailableProfiles",
      "classrooms",
      "classroomNames",
      "scheduleTemplates",
      "templateCodes",
      "templateModalityShifts",
      "scheduleBlocks",
      "scheduleBlockSlots",
      "academicCycles",
      "academicCycleCodes",
      "groups",
      "groupSubjects",
      "assignments"
    ];
    for (const col of collections) {
      const snap = await db.collection(col).get();
      await Promise.all(snap.docs.map((doc) => doc.ref.delete()));
    }
  }

  // 1. Initial superadmin + admin accounts + one-time bootstrap lock.
  const [superAdminUid, adminUid] = await Promise.all([
    ensureAuthUser(
      auth,
      LOCAL_DEMO_SUPERADMIN_EMAIL,
      "Superadministrador Demo",
      LOCAL_DEMO_PASSWORD,
      reset
    ),
    ensureAuthUser(
      auth,
      LOCAL_DEMO_ADMIN_EMAIL,
      "Administrador Demo",
      LOCAL_DEMO_PASSWORD,
      reset
    )
  ]);
  await Promise.all([
    upsertUserProfile(
      db,
      superAdminUid,
      {
        email: LOCAL_DEMO_SUPERADMIN_EMAIL,
        displayName: "Superadministrador Demo",
        role: "superadmin",
        active: true,
        coordinatorActive: false,
        privilegesUpdatedAtMs: 0,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      },
      reset
    ),
    upsertUserProfile(
      db,
      adminUid,
      {
        email: LOCAL_DEMO_ADMIN_EMAIL,
        displayName: "Administrador Demo",
        role: "admin",
        active: true,
        coordinatorActive: false,
        privilegesUpdatedAtMs: 0,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      },
      reset
    ),
    db.collection("systemBootstrap").doc("initialAdmin").set({
      status: "completed",
      adminUid: superAdminUid,
      completedAtIso: nowIso
    })
  ]);

  // 2. Teacher profiles.
  const profiles = [
    { code: "ING_SIS", name: "Ingeniería en Sistemas" },
    { code: "MAT", name: "Matemáticas Aplicadas" },
    { code: "DER_GEN", name: "Derecho General" },
    { code: "POS_ADM", name: "Posgrado y Alta Dirección" }
  ];
  await Promise.all(
    profiles.map((profile) =>
      db.collection("teacherProfiles").doc(profile.code).set({
        code: profile.code,
        name: profile.name,
        active: true,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      })
    )
  );

  // 3. Careers (3 careers covering Licenciaturas + Posgrado).
  const careers = [
    { id: "seed-career-isc", code: "ISC", name: "Ingeniería en Sistemas Computacionales" },
    { id: "seed-career-der", code: "DER", name: "Licenciatura en Derecho" },
    { id: "seed-career-mae", code: "MAE", name: "Maestría en Administración Estratégica" }
  ];
  for (const career of careers) {
    await Promise.all([
      db.collection("careers").doc(career.id).set({
        id: career.id,
        code: career.code,
        name: career.name,
        normalizedName: normalizeTextKey(career.name),
        active: true,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }),
      db.collection("careerCodes").doc(career.code).set({ careerId: career.id })
    ]);
  }

  // 4. Coordinators & career scopes.
  const coordinators = [
    {
      email: "coord.isc@demo.local",
      displayName: "Coordinación Sistemas (Demo)",
      careerIds: ["seed-career-isc", "seed-career-mae"]
    },
    {
      email: "coord.der@demo.local",
      displayName: "Coordinación Derecho (Demo)",
      careerIds: ["seed-career-der"]
    }
  ];
  const coordUidByEmail = new Map<string, string>();
  for (const coord of coordinators) {
    const uid = await ensureAuthUser(auth, coord.email, coord.displayName, LOCAL_DEMO_PASSWORD, reset);
    coordUidByEmail.set(coord.email, uid);
    await Promise.all([
      upsertUserProfile(
        db,
        uid,
        {
          email: coord.email,
          displayName: coord.displayName,
          role: "coordinator",
          active: true,
          coordinatorActive: true,
          privilegesUpdatedAtMs: 0,
          createdAtIso: nowIso,
          updatedAtIso: nowIso
        },
        reset
      ),
      db.collection("coordinators").doc(uid).set({
        profileId: uid,
        name: coord.displayName,
        normalizedName: normalizeTextKey(coord.displayName),
        active: true,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }),
      ...coord.careerIds.map((careerId) =>
        db.collection("coordinatorCareers").doc(`${uid}__${careerId}`).set({
          coordinatorId: uid,
          careerId,
          createdAtIso: nowIso
        })
      )
    ]);
  }

  // 5. Subjects & requirements (14 subjects across ISC, DER, and MAE).
  const subjects = [
    {
      id: "seed-subject-isc-isc06",
      careerId: "seed-career-isc",
      code: "ISC06",
      quarter: 3,
      name: "Bases de Datos",
      defaultHoursHundredths: 300,
      requiredProfileCodes: ["ING_SIS"]
    },
    {
      id: "seed-subject-isc-isc07",
      careerId: "seed-career-isc",
      code: "ISC07",
      quarter: 3,
      name: "Álgebra Lineal",
      defaultHoursHundredths: 300,
      requiredProfileCodes: ["MAT", "ING_SIS"]
    },
    {
      id: "seed-subject-isc-isc08",
      careerId: "seed-career-isc",
      code: "ISC08",
      quarter: 5,
      name: "Programación Web",
      defaultHoursHundredths: 450,
      requiredProfileCodes: ["ING_SIS"]
    },
    {
      id: "seed-subject-isc-isc09",
      careerId: "seed-career-isc",
      code: "ISC09",
      quarter: 5,
      name: "Redes de Computadoras",
      defaultHoursHundredths: 450,
      requiredProfileCodes: ["ING_SIS"]
    },
    {
      id: "seed-subject-isc-isc10",
      careerId: "seed-career-isc",
      code: "ISC10",
      quarter: 7,
      name: "Inteligencia Artificial",
      defaultHoursHundredths: 300,
      requiredProfileCodes: ["ING_SIS", "MAT"]
    },
    {
      id: "seed-subject-isc-isc11",
      careerId: "seed-career-isc",
      code: "ISC11",
      quarter: 4,
      name: "Arquitectura de Software",
      defaultHoursHundredths: 300,
      requiredProfileCodes: ["ING_SIS"]
    },
    {
      id: "seed-subject-der-der01",
      careerId: "seed-career-der",
      code: "DER01",
      quarter: 2,
      name: "Derecho Constitucional",
      defaultHoursHundredths: 450,
      requiredProfileCodes: ["DER_GEN"]
    },
    {
      id: "seed-subject-der-der02",
      careerId: "seed-career-der",
      code: "DER02",
      quarter: 2,
      name: "Metodología Jurídica",
      defaultHoursHundredths: 300,
      requiredProfileCodes: ["DER_GEN"]
    },
    {
      id: "seed-subject-der-der03",
      careerId: "seed-career-der",
      code: "DER03",
      quarter: 2,
      name: "Derecho Civil",
      defaultHoursHundredths: 300,
      requiredProfileCodes: ["DER_GEN"]
    },
    {
      id: "seed-subject-der-der04",
      careerId: "seed-career-der",
      code: "DER04",
      quarter: 6,
      name: "Derecho Penal",
      defaultHoursHundredths: 300,
      requiredProfileCodes: ["DER_GEN"]
    },
    {
      id: "seed-subject-der-der05",
      careerId: "seed-career-der",
      code: "DER05",
      quarter: 6,
      name: "Derecho Mercantil",
      defaultHoursHundredths: 300,
      requiredProfileCodes: ["DER_GEN"]
    },
    {
      id: "seed-subject-mae-mae01",
      careerId: "seed-career-mae",
      code: "MAE01",
      quarter: 1,
      name: "Dirección Estratégica",
      defaultHoursHundredths: 200,
      requiredProfileCodes: ["POS_ADM"]
    },
    {
      id: "seed-subject-mae-mae02",
      careerId: "seed-career-mae",
      code: "MAE02",
      quarter: 1,
      name: "Finanzas Corporativas",
      defaultHoursHundredths: 200,
      requiredProfileCodes: ["POS_ADM"]
    },
    {
      id: "seed-subject-mae-mae03",
      careerId: "seed-career-mae",
      code: "MAE03",
      quarter: 1,
      name: "Seminario de Liderazgo",
      defaultHoursHundredths: 200,
      requiredProfileCodes: ["POS_ADM"]
    }
  ];
  const subjectById = new Map(subjects.map((subject) => [subject.id, subject]));
  for (const subject of subjects) {
    const normalizedName = normalizeTextKey(subject.name);
    await Promise.all([
      db.collection("subjects").doc(subject.id).set({
        id: subject.id,
        careerId: subject.careerId,
        code: subject.code,
        quarter: subject.quarter,
        name: subject.name,
        normalizedName,
        defaultHoursHundredths: subject.defaultHoursHundredths,
        active: true,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }),
      db.collection("subjectCodes").doc(base64Key([subject.careerId, subject.code])).set({
        subjectId: subject.id,
        careerId: subject.careerId,
        code: subject.code
      }),
      db
        .collection("subjectKeys")
        .doc(base64Key([subject.careerId, subject.quarter, normalizedName]))
        .set({ subjectId: subject.id }),
      ...subject.requiredProfileCodes.map((profileCode) =>
        db.collection("subjectRequirements").doc(`${subject.id}__${profileCode}`).set({
          subjectId: subject.id,
          profileCode,
          createdAtIso: nowIso
        })
      )
    ]);
  }

  // 6. Teachers & available profiles & coordinator links (5 teachers, generous hour caps).
  const coordIscUid = coordUidByEmail.get("coord.isc@demo.local")!;
  const coordDerUid = coordUidByEmail.get("coord.der@demo.local")!;
  const teachers = [
    {
      id: "seed-teacher-1",
      name: "Dra. Ana Demo",
      email: "ana.demo@demo.local",
      maxHoursHundredths: 3600,
      responsibleCoordinatorId: coordIscUid,
      coordinatorIds: [coordIscUid, coordDerUid],
      profileCodes: ["ING_SIS", "MAT", "DER_GEN"]
    },
    {
      id: "seed-teacher-2",
      name: "Mtro. Carlos Demo",
      email: "carlos.demo@demo.local",
      maxHoursHundredths: 3200,
      responsibleCoordinatorId: coordIscUid,
      coordinatorIds: [coordIscUid],
      profileCodes: ["ING_SIS", "POS_ADM"]
    },
    {
      id: "seed-teacher-3",
      name: "Lic. Laura Demo",
      email: "laura.demo@demo.local",
      maxHoursHundredths: 3200,
      responsibleCoordinatorId: coordDerUid,
      coordinatorIds: [coordDerUid],
      profileCodes: ["DER_GEN"]
    },
    {
      id: "seed-teacher-4",
      name: "Ing. Diego Paredes Demo",
      email: "diego.paredes@demo.local",
      maxHoursHundredths: 3200,
      responsibleCoordinatorId: coordIscUid,
      coordinatorIds: [coordIscUid],
      profileCodes: ["ING_SIS", "MAT"]
    },
    {
      id: "seed-teacher-5",
      name: "Dr. Roberto Salinas Demo",
      email: "roberto.salinas@demo.local",
      maxHoursHundredths: 3200,
      responsibleCoordinatorId: coordIscUid,
      coordinatorIds: [coordIscUid, coordDerUid],
      profileCodes: ["POS_ADM", "DER_GEN", "ING_SIS"]
    }
  ];
  const teacherById = new Map(teachers.map((teacher) => [teacher.id, teacher]));
  for (const teacher of teachers) {
    const normalizedName = normalizeTextKey(teacher.name);
    await Promise.all([
      db.collection("teachers").doc(teacher.id).set({
        id: teacher.id,
        name: teacher.name,
        normalizedName,
        email: teacher.email,
        notes: null,
        maxHoursHundredths: teacher.maxHoursHundredths,
        active: true,
        responsibleCoordinatorId: teacher.responsibleCoordinatorId,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }),
      db.collection("teacherNames").doc(base64Key([normalizedName])).set({ teacherId: teacher.id }),
      ...teacher.profileCodes.map((profileCode) =>
        db.collection("teacherAvailableProfiles").doc(`${teacher.id}__${profileCode}`).set({
          teacherId: teacher.id,
          profileCode,
          createdAtIso: nowIso
        })
      ),
      ...teacher.coordinatorIds.map((coordinatorId) =>
        db.collection("coordinatorTeachers").doc(`${coordinatorId}__${teacher.id}`).set({
          coordinatorId,
          teacherId: teacher.id,
          createdAtIso: nowIso
        })
      )
    ]);
  }

  // 7. Classrooms.
  const classrooms = [
    { id: "seed-classroom-1", name: "Aula A-101", kind: "General", capacity: 35 },
    { id: "seed-classroom-2", name: "Lab Redes L-02", kind: "Laboratorio", capacity: 28 },
    { id: "seed-classroom-3", name: "Aula B-204", kind: "General", capacity: 40 },
    { id: "seed-classroom-4", name: "Aula C-301", kind: "General", capacity: 32 }
  ];
  for (const room of classrooms) {
    const normalizedName = normalizeTextKey(room.name);
    await Promise.all([
      db.collection("classrooms").doc(room.id).set({
        id: room.id,
        name: room.name,
        normalizedName,
        kind: room.kind,
        capacity: room.capacity,
        active: true,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }),
      db.collection("classroomNames").doc(base64Key([normalizedName])).set({ classroomId: room.id })
    ]);
  }

  // 8. Schedule templates & canonical TUP blocks for all 6 institutional formats.
  const templates = [
    {
      id: "seed-template-escolarizado-matutino",
      code: "escolarizado-matutino",
      label: "Escolarizado matutino",
      modality: "escolarizado",
      shift: "matutino",
      startsAt: "08:00",
      endsAt: "13:00",
      startMinute: 480,
      endMinute: 780
    },
    {
      id: "seed-template-escolarizado-vespertino",
      code: "escolarizado-vespertino",
      label: "Escolarizado vespertino",
      modality: "escolarizado",
      shift: "vespertino",
      startsAt: "15:00",
      endsAt: "20:00",
      startMinute: 900,
      endMinute: 1200
    },
    {
      id: "seed-template-sabatino-matutino",
      code: "sabatino-matutino",
      label: "Modular mañana",
      modality: "sabatino",
      shift: "matutino",
      startsAt: "08:00",
      endsAt: "13:00",
      startMinute: 480,
      endMinute: 780
    },
    {
      id: "seed-template-modular-vespertino",
      code: "modular-vespertino",
      label: "Modular vespertino",
      modality: "modular",
      shift: "vespertino",
      startsAt: "14:00",
      endsAt: "19:00",
      startMinute: 840,
      endMinute: 1140
    },
    {
      id: "seed-template-virtual-modular-matutino",
      code: "virtual-modular-matutino",
      label: "Modular virtual",
      modality: "virtual_modular",
      shift: "matutino",
      startsAt: "08:00",
      endsAt: "13:00",
      startMinute: 480,
      endMinute: 780
    },
    {
      id: "seed-template-maestrias-vespertino",
      code: "maestrias-vespertino",
      label: "Maestrías",
      modality: "maestrias",
      shift: "vespertino",
      startsAt: "14:30",
      endsAt: "19:00",
      startMinute: 870,
      endMinute: 1140
    }
  ];
  for (const tpl of templates) {
    await Promise.all([
      db.collection("scheduleTemplates").doc(tpl.id).set({
        ...tpl,
        active: true,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }),
      db.collection("templateCodes").doc(tpl.code).set({ templateId: tpl.id }),
      db
        .collection("templateModalityShifts")
        .doc(`${tpl.modality}__${tpl.shift}`)
        .set({ templateId: tpl.id })
    ]);
  }

  type SeedBlock = {
    id: string;
    templateId: string;
    modality: string;
    shift: string;
    dayOfWeek: number;
    startsAt: string;
    endsAt: string;
    startMinute: number;
    endMinute: number;
    module: 0 | 1 | 2;
    label: string;
  };

  const dayShort = ["", "LUN", "MAR", "MIE", "JUE", "VIE", "SAB"];
  const blocks: SeedBlock[] = [];

  for (let day = 1; day <= 5; day += 1) {
    for (const [slug, startsAt, endsAt, startMinute, endMinute] of [
      ["b1", "08:00", "09:30", 480, 570],
      ["b2", "10:00", "11:30", 600, 690],
      ["b3", "11:30", "13:00", 690, 780]
    ] as const) {
      blocks.push({
        id: `seed-block-esc-m-d${day}-${slug}`,
        templateId: "seed-template-escolarizado-matutino",
        modality: "escolarizado",
        shift: "matutino",
        dayOfWeek: day,
        startsAt,
        endsAt,
        startMinute,
        endMinute,
        module: 0,
        label: `${dayShort[day]} ${startsAt}-${endsAt}`
      });
    }
    for (const [slug, startsAt, endsAt, startMinute, endMinute] of [
      ["b1", "15:00", "16:30", 900, 990],
      ["b2", "17:00", "18:30", 1020, 1110],
      ["b3", "18:30", "20:00", 1110, 1200]
    ] as const) {
      blocks.push({
        id: `seed-block-esc-v-d${day}-${slug}`,
        templateId: "seed-template-escolarizado-vespertino",
        modality: "escolarizado",
        shift: "vespertino",
        dayOfWeek: day,
        startsAt,
        endsAt,
        startMinute,
        endMinute,
        module: 0,
        label: `${dayShort[day]} ${startsAt}-${endsAt}`
      });
    }
  }

  for (const [id, module, startsAt, endsAt, startMinute, endMinute] of [
    ["seed-block-sab-m1-b1", 1, "08:00", "09:30", 480, 570],
    ["seed-block-sab-m1-b2", 1, "10:00", "11:30", 600, 690],
    ["seed-block-sab-m1-b3", 1, "11:30", "13:00", 690, 780],
    ["seed-block-sab-m2-b1", 2, "08:00", "09:30", 480, 570],
    ["seed-block-sab-m2-b2", 2, "10:00", "11:30", 600, 690]
  ] as const) {
    blocks.push({
      id,
      templateId: "seed-template-sabatino-matutino",
      modality: "sabatino",
      shift: "matutino",
      dayOfWeek: 6,
      startsAt,
      endsAt,
      startMinute,
      endMinute,
      module,
      label: `SAB M${module} ${startsAt}-${endsAt}`
    });
  }

  for (const [id, module, startsAt, endsAt, startMinute, endMinute] of [
    ["seed-block-modv-m1-b1", 1, "14:00", "15:30", 840, 930],
    ["seed-block-modv-m1-b2", 1, "16:00", "17:30", 960, 1050],
    ["seed-block-modv-m1-b3", 1, "17:30", "19:00", 1050, 1140],
    ["seed-block-modv-m2-b1", 2, "14:00", "15:30", 840, 930],
    ["seed-block-modv-m2-b2", 2, "16:00", "17:30", 960, 1050]
  ] as const) {
    blocks.push({
      id,
      templateId: "seed-template-modular-vespertino",
      modality: "modular",
      shift: "vespertino",
      dayOfWeek: 6,
      startsAt,
      endsAt,
      startMinute,
      endMinute,
      module,
      label: `SAB M${module} ${startsAt}-${endsAt}`
    });
  }

  for (const [id, module, startsAt, endsAt, startMinute, endMinute] of [
    ["seed-block-virt-m1-b1", 1, "08:00", "09:30", 480, 570],
    ["seed-block-virt-m1-b2", 1, "09:45", "11:15", 585, 675],
    ["seed-block-virt-m1-b3", 1, "11:30", "13:00", 690, 780],
    ["seed-block-virt-m2-b1", 2, "08:00", "09:30", 480, 570],
    ["seed-block-virt-m2-b2", 2, "09:45", "11:15", 585, 675],
    ["seed-block-virt-m2-b3", 2, "11:30", "13:00", 690, 780]
  ] as const) {
    blocks.push({
      id,
      templateId: "seed-template-virtual-modular-matutino",
      modality: "virtual_modular",
      shift: "matutino",
      dayOfWeek: 6,
      startsAt,
      endsAt,
      startMinute,
      endMinute,
      module,
      label: `SAB M${module} ${startsAt}-${endsAt}`
    });
  }

  for (const [id, module, startsAt, endsAt, startMinute, endMinute] of [
    ["seed-block-mae-m1-b1", 1, "14:30", "16:30", 870, 990],
    ["seed-block-mae-m2-b1", 2, "14:30", "16:30", 870, 990],
    ["seed-block-mae-comb-b2", 0, "17:00", "19:00", 1020, 1140]
  ] as const) {
    blocks.push({
      id,
      templateId: "seed-template-maestrias-vespertino",
      modality: "maestrias",
      shift: "vespertino",
      dayOfWeek: 6,
      startsAt,
      endsAt,
      startMinute,
      endMinute,
      module,
      label: `SAB${module > 0 ? ` M${module}` : ""} ${startsAt}-${endsAt}`
    });
  }

  const blockById = new Map(blocks.map((block) => [block.id, block]));
  for (const block of blocks) {
    await Promise.all([
      db.collection("scheduleBlocks").doc(block.id).set({
        ...block,
        position: block.startMinute,
        active: true,
        isCustom: false,
        createdByUid: null,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }),
      db
        .collection("scheduleBlockSlots")
        .doc(
          base64Key([
            block.templateId,
            block.dayOfWeek,
            block.startMinute,
            block.endMinute,
            block.module,
            "base"
          ])
        )
        .set({ blockId: block.id })
    ]);
  }

  // 9. Active academic cycle with Module 1 & 2 dates.
  const cycleId = "seed-cycle-2026-3";
  const module1Dates = ["2026-09-05", "2026-09-12", "2026-09-19", "2026-09-26"];
  const module2Dates = ["2026-10-17", "2026-10-24", "2026-10-31", "2026-11-07"];
  await Promise.all([
    db.collection("academicCycles").doc(cycleId).set({
      id: cycleId,
      code: "2026-3",
      name: "Septiembre - Diciembre 2026 (Demo)",
      status: "active",
      active: true,
      module1Dates,
      module2Dates
    }),
    db.collection("academicCycleCodes").doc("2026-3").set({ cycleId }),
    db.collection("systemLocks").doc("activeAcademicCycle").set({ cycleId })
  ]);

  // 10. Sample groups across all 6 institutional TUP formats (6 final + 5 open for work/planning).
  const groups = [
    {
      id: "seed-group-der-2a",
      name: "DER-2A Matutino",
      careerId: "seed-career-der",
      quarter: 2,
      classroomId: "seed-classroom-3",
      modality: "escolarizado",
      shift: "matutino",
      status: "final"
    },
    {
      id: "seed-group-isc-5v",
      name: "ISC-5V Vespertino",
      careerId: "seed-career-isc",
      quarter: 5,
      classroomId: "seed-classroom-1",
      modality: "escolarizado",
      shift: "vespertino",
      status: "final"
    },
    {
      id: "seed-group-isc-7s",
      name: "ISC-7S Modular Mañana",
      careerId: "seed-career-isc",
      quarter: 7,
      classroomId: "seed-classroom-2",
      modality: "sabatino",
      shift: "matutino",
      status: "final"
    },
    {
      id: "seed-group-der-6mv",
      name: "DER-6MV Modular Vespertino",
      careerId: "seed-career-der",
      quarter: 6,
      classroomId: "seed-classroom-4",
      modality: "modular",
      shift: "vespertino",
      status: "final"
    },
    {
      id: "seed-group-isc-4vir",
      name: "ISC-4VIR Modular Virtual",
      careerId: "seed-career-isc",
      quarter: 4,
      classroomId: null,
      modality: "virtual_modular",
      shift: "matutino",
      status: "final"
    },
    {
      id: "seed-group-mae-1a",
      name: "MAE-1A Posgrado",
      careerId: "seed-career-mae",
      quarter: 1,
      classroomId: null,
      modality: "maestrias",
      shift: "vespertino",
      status: "final"
    },
    {
      id: "seed-group-isc-3a",
      name: "ISC-3A",
      careerId: "seed-career-isc",
      quarter: 3,
      classroomId: "seed-classroom-1",
      modality: "escolarizado",
      shift: "matutino",
      status: "draft"
    },
    {
      id: "seed-group-isc-6rv",
      name: "ISC-6RV En Revisión",
      careerId: "seed-career-isc",
      quarter: 6,
      classroomId: null,
      modality: "virtual_modular",
      shift: "matutino",
      status: "review"
    },
    {
      id: "seed-group-isc-2v",
      name: "ISC-2V Vespertino",
      careerId: "seed-career-isc",
      quarter: 2,
      classroomId: "seed-classroom-2",
      modality: "escolarizado",
      shift: "vespertino",
      status: "draft"
    },
    {
      id: "seed-group-der-1a",
      name: "DER-1A Matutino",
      careerId: "seed-career-der",
      quarter: 1,
      classroomId: "seed-classroom-4",
      modality: "escolarizado",
      shift: "matutino",
      status: "draft"
    },
    {
      id: "seed-group-der-3v",
      name: "DER-3V Vespertino",
      careerId: "seed-career-der",
      quarter: 3,
      classroomId: "seed-classroom-4",
      modality: "escolarizado",
      shift: "vespertino",
      status: "draft"
    }
  ] as const;

  const groupById = new Map(groups.map((group) => [group.id, group]));
  await Promise.all(
    groups.map((group) =>
      db.collection("groups").doc(group.id).set({
        ...group,
        cycleId
      })
    )
  );

  // 11. Active assignments (44 total, conflict-free across all 6 TUP schedule formats).
  const assignmentSpecs: ReadonlyArray<{
    id: string;
    groupId: string;
    subjectId: string;
    teacherId: string;
    blockId: string;
    hoursHundredths: number;
  }> = [
    // DER-2A (Escolarizado mañana — Friday 11:30–13:00 & other slots left empty)
    { id: "seed-asg-der-1", groupId: "seed-group-der-2a", subjectId: "seed-subject-der-der01", teacherId: "seed-teacher-3", blockId: "seed-block-esc-m-d1-b1", hoursHundredths: 150 },
    { id: "seed-asg-der-2", groupId: "seed-group-der-2a", subjectId: "seed-subject-der-der02", teacherId: "seed-teacher-5", blockId: "seed-block-esc-m-d2-b1", hoursHundredths: 150 },
    { id: "seed-asg-der-3", groupId: "seed-group-der-2a", subjectId: "seed-subject-der-der01", teacherId: "seed-teacher-3", blockId: "seed-block-esc-m-d3-b1", hoursHundredths: 150 },
    { id: "seed-asg-der-4", groupId: "seed-group-der-2a", subjectId: "seed-subject-der-der01", teacherId: "seed-teacher-1", blockId: "seed-block-esc-m-d2-b2", hoursHundredths: 150 },
    { id: "seed-asg-der-5", groupId: "seed-group-der-2a", subjectId: "seed-subject-der-der03", teacherId: "seed-teacher-1", blockId: "seed-block-esc-m-d4-b2", hoursHundredths: 150 },
    { id: "seed-asg-der-6", groupId: "seed-group-der-2a", subjectId: "seed-subject-der-der02", teacherId: "seed-teacher-5", blockId: "seed-block-esc-m-d5-b2", hoursHundredths: 150 },
    { id: "seed-asg-der-7", groupId: "seed-group-der-2a", subjectId: "seed-subject-der-der03", teacherId: "seed-teacher-3", blockId: "seed-block-esc-m-d1-b3", hoursHundredths: 150 },

    // ISC-5V (Escolarizado vespertino — Wednesday 18:30–20:00 intentionally empty per docs/HORARIOS_TUP_REFERENCIA.md)
    { id: "seed-asg-isc5v-1", groupId: "seed-group-isc-5v", subjectId: "seed-subject-isc-isc08", teacherId: "seed-teacher-4", blockId: "seed-block-esc-v-d1-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc5v-2", groupId: "seed-group-isc-5v", subjectId: "seed-subject-isc-isc09", teacherId: "seed-teacher-2", blockId: "seed-block-esc-v-d2-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc5v-3", groupId: "seed-group-isc-5v", subjectId: "seed-subject-isc-isc08", teacherId: "seed-teacher-4", blockId: "seed-block-esc-v-d3-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc5v-4", groupId: "seed-group-isc-5v", subjectId: "seed-subject-isc-isc09", teacherId: "seed-teacher-2", blockId: "seed-block-esc-v-d4-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc5v-5", groupId: "seed-group-isc-5v", subjectId: "seed-subject-isc-isc10", teacherId: "seed-teacher-1", blockId: "seed-block-esc-v-d5-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc5v-6", groupId: "seed-group-isc-5v", subjectId: "seed-subject-isc-isc10", teacherId: "seed-teacher-1", blockId: "seed-block-esc-v-d1-b2", hoursHundredths: 150 },
    { id: "seed-asg-isc5v-7", groupId: "seed-group-isc-5v", subjectId: "seed-subject-isc-isc08", teacherId: "seed-teacher-4", blockId: "seed-block-esc-v-d2-b2", hoursHundredths: 150 },
    { id: "seed-asg-isc5v-8", groupId: "seed-group-isc-5v", subjectId: "seed-subject-isc-isc09", teacherId: "seed-teacher-2", blockId: "seed-block-esc-v-d1-b3", hoursHundredths: 150 },
    { id: "seed-asg-isc5v-9", groupId: "seed-group-isc-5v", subjectId: "seed-subject-isc-isc10", teacherId: "seed-teacher-1", blockId: "seed-block-esc-v-d2-b3", hoursHundredths: 150 },
    { id: "seed-asg-isc5v-10", groupId: "seed-group-isc-5v", subjectId: "seed-subject-isc-isc08", teacherId: "seed-teacher-4", blockId: "seed-block-esc-v-d4-b3", hoursHundredths: 150 },
    { id: "seed-asg-isc5v-11", groupId: "seed-group-isc-5v", subjectId: "seed-subject-isc-isc09", teacherId: "seed-teacher-2", blockId: "seed-block-esc-v-d5-b3", hoursHundredths: 150 },

    // ISC-7S (Modular mañana: M1 3 blocks, M2 2 blocks)
    { id: "seed-asg-isc7s-1", groupId: "seed-group-isc-7s", subjectId: "seed-subject-isc-isc08", teacherId: "seed-teacher-4", blockId: "seed-block-sab-m1-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc7s-2", groupId: "seed-group-isc-7s", subjectId: "seed-subject-isc-isc09", teacherId: "seed-teacher-2", blockId: "seed-block-sab-m1-b2", hoursHundredths: 150 },
    { id: "seed-asg-isc7s-3", groupId: "seed-group-isc-7s", subjectId: "seed-subject-isc-isc10", teacherId: "seed-teacher-1", blockId: "seed-block-sab-m1-b3", hoursHundredths: 150 },
    { id: "seed-asg-isc7s-4", groupId: "seed-group-isc-7s", subjectId: "seed-subject-isc-isc11", teacherId: "seed-teacher-2", blockId: "seed-block-sab-m2-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc7s-5", groupId: "seed-group-isc-7s", subjectId: "seed-subject-isc-isc06", teacherId: "seed-teacher-1", blockId: "seed-block-sab-m2-b2", hoursHundredths: 150 },

    // DER-6MV (Modular vespertino: M1 3 blocks, M2 2 blocks + 3rd unlabeled)
    { id: "seed-asg-der6mv-1", groupId: "seed-group-der-6mv", subjectId: "seed-subject-der-der04", teacherId: "seed-teacher-3", blockId: "seed-block-modv-m1-b1", hoursHundredths: 150 },
    { id: "seed-asg-der6mv-2", groupId: "seed-group-der-6mv", subjectId: "seed-subject-der-der05", teacherId: "seed-teacher-3", blockId: "seed-block-modv-m1-b2", hoursHundredths: 150 },
    { id: "seed-asg-der6mv-3", groupId: "seed-group-der-6mv", subjectId: "seed-subject-der-der03", teacherId: "seed-teacher-1", blockId: "seed-block-modv-m1-b3", hoursHundredths: 150 },
    { id: "seed-asg-der6mv-4", groupId: "seed-group-der-6mv", subjectId: "seed-subject-der-der01", teacherId: "seed-teacher-3", blockId: "seed-block-modv-m2-b1", hoursHundredths: 150 },
    { id: "seed-asg-der6mv-5", groupId: "seed-group-der-6mv", subjectId: "seed-subject-der-der02", teacherId: "seed-teacher-1", blockId: "seed-block-modv-m2-b2", hoursHundredths: 150 },

    // ISC-4VIR (Modular virtual: AULA: VIRTUAL, 15-min pauses, 1 empty slot per module)
    { id: "seed-asg-isc4vir-1", groupId: "seed-group-isc-4vir", subjectId: "seed-subject-isc-isc11", teacherId: "seed-teacher-2", blockId: "seed-block-virt-m1-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc4vir-2", groupId: "seed-group-isc-4vir", subjectId: "seed-subject-isc-isc07", teacherId: "seed-teacher-4", blockId: "seed-block-virt-m1-b2", hoursHundredths: 150 },
    { id: "seed-asg-isc4vir-3", groupId: "seed-group-isc-4vir", subjectId: "seed-subject-isc-isc08", teacherId: "seed-teacher-4", blockId: "seed-block-virt-m2-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc4vir-4", groupId: "seed-group-isc-4vir", subjectId: "seed-subject-isc-isc10", teacherId: "seed-teacher-1", blockId: "seed-block-virt-m2-b3", hoursHundredths: 150 },

    // MAE-1A (Maestrías: AULA: VIRTUAL, M1/M2 14:30–16:30 + combined 17:00–19:00)
    { id: "seed-asg-mae-1", groupId: "seed-group-mae-1a", subjectId: "seed-subject-mae-mae01", teacherId: "seed-teacher-5", blockId: "seed-block-mae-m1-b1", hoursHundredths: 200 },
    { id: "seed-asg-mae-2", groupId: "seed-group-mae-1a", subjectId: "seed-subject-mae-mae02", teacherId: "seed-teacher-5", blockId: "seed-block-mae-m2-b1", hoursHundredths: 200 },
    { id: "seed-asg-mae-3", groupId: "seed-group-mae-1a", subjectId: "seed-subject-mae-mae03", teacherId: "seed-teacher-2", blockId: "seed-block-mae-comb-b2", hoursHundredths: 200 },

    // ISC-3A (Draft group for /grupos & Horarios de trabajo)
    { id: "seed-asg-isc-1", groupId: "seed-group-isc-3a", subjectId: "seed-subject-isc-isc06", teacherId: "seed-teacher-1", blockId: "seed-block-esc-m-d1-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc-2", groupId: "seed-group-isc-3a", subjectId: "seed-subject-isc-isc06", teacherId: "seed-teacher-2", blockId: "seed-block-esc-m-d3-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc-3", groupId: "seed-group-isc-3a", subjectId: "seed-subject-isc-isc07", teacherId: "seed-teacher-4", blockId: "seed-block-esc-m-d3-b2", hoursHundredths: 150 },

    // ISC-6RV (Review modular virtual group for /grupos & Horarios de trabajo)
    { id: "seed-asg-isc6rv-1", groupId: "seed-group-isc-6rv", subjectId: "seed-subject-isc-isc06", teacherId: "seed-teacher-5", blockId: "seed-block-virt-m1-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc6rv-2", groupId: "seed-group-isc-6rv", subjectId: "seed-subject-isc-isc09", teacherId: "seed-teacher-5", blockId: "seed-block-virt-m2-b2", hoursHundredths: 150 },

    // ISC-2V (Draft evening group so Turno Vespertino is editable out of the box)
    { id: "seed-asg-isc2v-1", groupId: "seed-group-isc-2v", subjectId: "seed-subject-isc-isc06", teacherId: "seed-teacher-5", blockId: "seed-block-esc-v-d2-b1", hoursHundredths: 150 },
    { id: "seed-asg-isc2v-2", groupId: "seed-group-isc-2v", subjectId: "seed-subject-isc-isc11", teacherId: "seed-teacher-2", blockId: "seed-block-esc-v-d3-b2", hoursHundredths: 150 },

    // DER-1A & DER-3V (Draft morning and evening Derecho groups)
    { id: "seed-asg-der1a-1", groupId: "seed-group-der-1a", subjectId: "seed-subject-der-der01", teacherId: "seed-teacher-3", blockId: "seed-block-esc-m-d4-b1", hoursHundredths: 150 },
    { id: "seed-asg-der3v-1", groupId: "seed-group-der-3v", subjectId: "seed-subject-der-der02", teacherId: "seed-teacher-3", blockId: "seed-block-esc-v-d1-b2", hoursHundredths: 150 }
  ];

  // Build consistent groupSubjects totals matching active assignments.
  const plannedByGroupSubject = new Map<
    string,
    { groupId: string; careerId: string; subjectId: string; subjectCode: string; plannedHoursHundredths: number }
  >();
  for (const spec of assignmentSpecs) {
    const group = groupById.get(spec.groupId)!;
    const subject = subjectById.get(spec.subjectId)!;
    const gsId = `${group.id}__${subject.id}`;
    const existing = plannedByGroupSubject.get(gsId);
    if (existing) {
      existing.plannedHoursHundredths += spec.hoursHundredths;
    } else {
      plannedByGroupSubject.set(gsId, {
        groupId: group.id,
        careerId: group.careerId,
        subjectId: subject.id,
        subjectCode: subject.code,
        plannedHoursHundredths: spec.hoursHundredths
      });
    }
  }

  await Promise.all([
    ...[...plannedByGroupSubject.entries()].map(([gsId, entry]) =>
      db.collection("groupSubjects").doc(gsId).set({
        id: gsId,
        ...entry,
        requiredProfileCode: null,
        status: "active"
      })
    ),
    ...assignmentSpecs.map((spec) => {
      const group = groupById.get(spec.groupId)!;
      const subject = subjectById.get(spec.subjectId)!;
      const teacher = teacherById.get(spec.teacherId)!;
      const block = blockById.get(spec.blockId)!;
      const dates = block.module === 1 ? module1Dates : block.module === 2 ? module2Dates : [];
      return db.collection("assignments").doc(spec.id).set({
        id: spec.id,
        groupId: group.id,
        careerId: group.careerId,
        cycleId,
        groupSubjectId: `${group.id}__${subject.id}`,
        subjectId: subject.id,
        subjectCode: subject.code,
        teacherId: teacher.id,
        teacherName: teacher.name,
        scheduleBlockId: block.id,
        classroomId: group.classroomId,
        dayOfWeek: block.dayOfWeek,
        startMinute: block.startMinute,
        endMinute: block.endMinute,
        module: block.module,
        moduleDates: dates,
        assignedHoursHundredths: spec.hoursHundredths,
        status: "active",
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      });
    })
  ]);

  console.log(
    JSON.stringify(
      {
        ok: true,
        projectId: env.projectId,
        superAdminEmail: LOCAL_DEMO_SUPERADMIN_EMAIL,
        adminEmail: LOCAL_DEMO_ADMIN_EMAIL,
        coordinatorEmails: coordinators.map((c) => c.email),
        password: LOCAL_DEMO_PASSWORD,
        seeded: {
          careers: careers.length,
          subjects: subjects.length,
          teachers: teachers.length,
          groups: groups.length,
          assignments: assignmentSpecs.length
        }
      },
      null,
      2
    )
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
