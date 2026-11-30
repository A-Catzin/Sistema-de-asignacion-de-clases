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
  password: string
): Promise<string> {
  try {
    const existing = await auth.getUserByEmail(email);
    await auth.updateUser(existing.uid, { displayName, password, disabled: false });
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
      LOCAL_DEMO_PASSWORD
    ),
    ensureAuthUser(
      auth,
      LOCAL_DEMO_ADMIN_EMAIL,
      "Administrador Demo",
      LOCAL_DEMO_PASSWORD
    )
  ]);
  await Promise.all([
    db.collection("userProfiles").doc(superAdminUid).set({
      email: LOCAL_DEMO_SUPERADMIN_EMAIL,
      displayName: "Superadministrador Demo",
      role: "superadmin",
      active: true,
      coordinatorActive: false,
      privilegesUpdatedAtMs: 0,
      createdAtIso: nowIso,
      updatedAtIso: nowIso
    }),
    db.collection("userProfiles").doc(adminUid).set({
      email: LOCAL_DEMO_ADMIN_EMAIL,
      displayName: "Administrador Demo",
      role: "admin",
      active: true,
      coordinatorActive: false,
      privilegesUpdatedAtMs: 0,
      createdAtIso: nowIso,
      updatedAtIso: nowIso
    }),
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
    { code: "DER_GEN", name: "Derecho General" }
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

  // 3. Careers.
  const careers = [
    { id: "seed-career-isc", code: "ISC", name: "Ingeniería en Sistemas Computacionales" },
    { id: "seed-career-der", code: "DER", name: "Licenciatura en Derecho" }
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

  // 4. Coordinators & exclusive career scopes (AC04).
  const coordinators = [
    {
      email: "coord.isc@demo.local",
      displayName: "Coordinación Sistemas (Demo)",
      careerId: "seed-career-isc"
    },
    {
      email: "coord.der@demo.local",
      displayName: "Coordinación Derecho (Demo)",
      careerId: "seed-career-der"
    }
  ];
  const coordUidByEmail = new Map<string, string>();
  for (const coord of coordinators) {
    const uid = await ensureAuthUser(auth, coord.email, coord.displayName, LOCAL_DEMO_PASSWORD);
    coordUidByEmail.set(coord.email, uid);
    await Promise.all([
      db.collection("userProfiles").doc(uid).set({
        email: coord.email,
        displayName: coord.displayName,
        role: "coordinator",
        active: true,
        coordinatorActive: true,
        privilegesUpdatedAtMs: 0,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }),
      db.collection("coordinators").doc(uid).set({
        profileId: uid,
        name: coord.displayName,
        normalizedName: normalizeTextKey(coord.displayName),
        active: true,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }),
      db.collection("coordinatorCareers").doc(`${uid}__${coord.careerId}`).set({
        coordinatorId: uid,
        careerId: coord.careerId,
        createdAtIso: nowIso
      })
    ]);
  }

  // 5. Subjects & requirements (with Clave, without Creditos).
  const subjects = [
    {
      id: "seed-subject-isc-isc06",
      careerId: "seed-career-isc",
      code: "ISC06",
      quarter: 3,
      name: "Bases de Datos",
      defaultHoursHundredths: 400,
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
      id: "seed-subject-der-der01",
      careerId: "seed-career-der",
      code: "DER01",
      quarter: 2,
      name: "Derecho Constitucional",
      defaultHoursHundredths: 300,
      requiredProfileCodes: ["DER_GEN"]
    },
    {
      id: "seed-subject-der-der02",
      careerId: "seed-career-der",
      code: "DER02",
      quarter: 2,
      name: "Metodología Jurídica",
      defaultHoursHundredths: 200,
      requiredProfileCodes: ["DER_GEN"]
    }
  ];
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

  // 6. Teachers & available profiles & coordinator links (including shared teacher for AC31).
  const coordIscUid = coordUidByEmail.get("coord.isc@demo.local")!;
  const coordDerUid = coordUidByEmail.get("coord.der@demo.local")!;
  const teachers = [
    {
      id: "seed-teacher-1",
      name: "Dra. Ana Demo",
      email: "ana.demo@demo.local",
      maxHoursHundredths: 2000,
      responsibleCoordinatorId: coordIscUid,
      coordinatorIds: [coordIscUid, coordDerUid],
      profileCodes: ["ING_SIS", "MAT", "DER_GEN"]
    },
    {
      id: "seed-teacher-2",
      name: "Mtro. Carlos Demo",
      email: "carlos.demo@demo.local",
      maxHoursHundredths: 1600,
      responsibleCoordinatorId: coordIscUid,
      coordinatorIds: [coordIscUid],
      profileCodes: ["ING_SIS"]
    },
    {
      id: "seed-teacher-3",
      name: "Lic. Laura Demo",
      email: "laura.demo@demo.local",
      maxHoursHundredths: 1800,
      responsibleCoordinatorId: coordDerUid,
      coordinatorIds: [coordDerUid],
      profileCodes: ["DER_GEN"]
    }
  ];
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
    { id: "seed-classroom-3", name: "Aula B-204", kind: "General", capacity: 40 }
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

  // 8. Schedule templates & base blocks.
  const templates = [
    {
      id: "seed-template-escolarizado-matutino",
      code: "escolarizado-matutino",
      label: "Escolarizado matutino",
      modality: "escolarizado",
      shift: "matutino",
      startsAt: "07:00",
      endsAt: "14:00",
      startMinute: 420,
      endMinute: 840
    },
    {
      id: "seed-template-sabatino-matutino",
      code: "sabatino-matutino",
      label: "Sabatino matutino",
      modality: "sabatino",
      shift: "matutino",
      startsAt: "08:00",
      endsAt: "13:00",
      startMinute: 480,
      endMinute: 780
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

  const blocks = [
    {
      id: "seed-block-1",
      templateId: "seed-template-escolarizado-matutino",
      modality: "escolarizado",
      shift: "matutino",
      dayOfWeek: 1,
      startsAt: "08:00",
      endsAt: "10:00",
      startMinute: 480,
      endMinute: 600,
      module: 0,
      label: "LUN 08:00-10:00"
    },
    {
      id: "seed-block-2",
      templateId: "seed-template-escolarizado-matutino",
      modality: "escolarizado",
      shift: "matutino",
      dayOfWeek: 3,
      startsAt: "08:00",
      endsAt: "10:00",
      startMinute: 480,
      endMinute: 600,
      module: 0,
      label: "MIE 08:00-10:00"
    },
    {
      id: "seed-block-3",
      templateId: "seed-template-escolarizado-matutino",
      modality: "escolarizado",
      shift: "matutino",
      dayOfWeek: 2,
      startsAt: "10:00",
      endsAt: "12:00",
      startMinute: 600,
      endMinute: 720,
      module: 0,
      label: "MAR 10:00-12:00"
    },
    {
      id: "seed-block-4",
      templateId: "seed-template-sabatino-matutino",
      modality: "sabatino",
      shift: "matutino",
      dayOfWeek: 6,
      startsAt: "08:00",
      endsAt: "09:30",
      startMinute: 480,
      endMinute: 570,
      module: 1,
      label: "SAB M1 08:00-09:30"
    },
    {
      id: "seed-block-5",
      templateId: "seed-template-sabatino-matutino",
      modality: "sabatino",
      shift: "matutino",
      dayOfWeek: 6,
      startsAt: "08:00",
      endsAt: "09:30",
      startMinute: 480,
      endMinute: 570,
      module: 2,
      label: "SAB M2 08:00-09:30"
    },
    {
      id: "seed-block-6",
      templateId: "seed-template-sabatino-matutino",
      modality: "sabatino",
      shift: "matutino",
      dayOfWeek: 6,
      startsAt: "10:00",
      endsAt: "11:30",
      startMinute: 600,
      endMinute: 690,
      module: 1,
      label: "SAB M1 10:00-11:30"
    }
  ];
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

  // 9. Active academic cycle with PD-06 Module 1 & 2 dates.
  const cycleId = "seed-cycle-2026-3";
  await Promise.all([
    db.collection("academicCycles").doc(cycleId).set({
      id: cycleId,
      code: "2026-3",
      name: "Septiembre - Diciembre 2026 (Demo)",
      status: "active",
      active: true,
      module1Dates: ["2026-09-05", "2026-09-12", "2026-09-19", "2026-09-26"],
      module2Dates: ["2026-10-17", "2026-10-24", "2026-10-31", "2026-11-07"]
    }),
    db.collection("academicCycleCodes").doc("2026-3").set({ cycleId }),
    db.collection("systemLocks").doc("activeAcademicCycle").set({ cycleId })
  ]);

  // 10. Sample groups (ISC draft + DER final) and active assignments.
  await Promise.all([
    db.collection("groups").doc("seed-group-isc-3a").set({
      id: "seed-group-isc-3a",
      name: "ISC-3A",
      cycleId,
      careerId: "seed-career-isc",
      quarter: 3,
      classroomId: "seed-classroom-1",
      modality: "escolarizado",
      shift: "matutino",
      status: "draft"
    }),
    db.collection("groups").doc("seed-group-der-2a").set({
      id: "seed-group-der-2a",
      name: "DER-2A",
      cycleId,
      careerId: "seed-career-der",
      quarter: 2,
      classroomId: "seed-classroom-3",
      modality: "escolarizado",
      shift: "matutino",
      status: "final"
    }),
    db.collection("groupSubjects").doc("seed-group-isc-3a__seed-subject-isc-isc06").set({
      id: "seed-group-isc-3a__seed-subject-isc-isc06",
      groupId: "seed-group-isc-3a",
      careerId: "seed-career-isc",
      subjectId: "seed-subject-isc-isc06",
      subjectCode: "ISC06",
      plannedHoursHundredths: 400,
      requiredProfileCode: null,
      status: "active"
    }),
    db.collection("groupSubjects").doc("seed-group-der-2a__seed-subject-der-der01").set({
      id: "seed-group-der-2a__seed-subject-der-der01",
      groupId: "seed-group-der-2a",
      careerId: "seed-career-der",
      subjectId: "seed-subject-der-der01",
      subjectCode: "DER01",
      plannedHoursHundredths: 300,
      requiredProfileCode: null,
      status: "active"
    }),
    db.collection("assignments").doc("seed-asg-isc-1").set({
      id: "seed-asg-isc-1",
      groupId: "seed-group-isc-3a",
      careerId: "seed-career-isc",
      cycleId,
      groupSubjectId: "seed-group-isc-3a__seed-subject-isc-isc06",
      subjectId: "seed-subject-isc-isc06",
      subjectCode: "ISC06",
      teacherId: "seed-teacher-1",
      teacherName: "Dra. Ana Demo",
      scheduleBlockId: "seed-block-1",
      classroomId: "seed-classroom-1",
      dayOfWeek: 1,
      startMinute: 480,
      endMinute: 600,
      module: 0,
      moduleDates: [],
      assignedHoursHundredths: 400,
      status: "active",
      createdAtIso: nowIso,
      updatedAtIso: nowIso
    }),
    db.collection("assignments").doc("seed-asg-der-1").set({
      id: "seed-asg-der-1",
      groupId: "seed-group-der-2a",
      careerId: "seed-career-der",
      cycleId,
      groupSubjectId: "seed-group-der-2a__seed-subject-der-der01",
      subjectId: "seed-subject-der-der01",
      subjectCode: "DER01",
      teacherId: "seed-teacher-1",
      teacherName: "Dra. Ana Demo",
      scheduleBlockId: "seed-block-3",
      classroomId: "seed-classroom-3",
      dayOfWeek: 2,
      startMinute: 600,
      endMinute: 720,
      module: 0,
      moduleDates: [],
      assignedHoursHundredths: 300,
      status: "active",
      createdAtIso: nowIso,
      updatedAtIso: nowIso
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
        password: LOCAL_DEMO_PASSWORD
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
