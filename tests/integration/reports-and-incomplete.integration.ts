import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:3100";
const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const firestoreEmulatorHost = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
const projectId = process.env.FIREBASE_PROJECT_ID ?? "demo-sistema-asignacion";

if (!/^(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}$/.test(authEmulatorHost)) {
  throw new Error("FIREBASE_AUTH_EMULATOR_HOST must be loopback.");
}
if (!/^(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}$/.test(firestoreEmulatorHost)) {
  throw new Error("FIRESTORE_EMULATOR_HOST must be loopback.");
}

const app = getApps().length > 0 ? getApps()[0] : initializeApp({ projectId });
const adminAuth = getAuth(app);
const adminDb = getFirestore(app);

async function createSessionCookie(email: string, password: string): Promise<string> {
  const tokenRes = await fetch(
    `http://${authEmulatorHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-local-api-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true })
    }
  );
  assert.equal(tokenRes.status, 200);
  const { idToken } = (await tokenRes.json()) as { idToken: string };
  const sessionRes = await fetch(`${baseUrl}/api/auth/session`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ idToken })
  });
  assert.equal(sessionRes.status, 200);
  const cookieHeader = sessionRes.headers
    .getSetCookie()
    .find((entry) => entry.startsWith("__session="));
  assert.ok(cookieHeader);
  return cookieHeader.split(";")[0];
}

test("T21: scoped reports, 10-column CSV escaping/formula neutralization, auth denial, and incomplete-data indicators", async () => {
  const runId = randomUUID().slice(0, 8);
  const password = "TempPassword123!";
  const adminEmail = `rep-admin-${runId}@institucion.test`;
  const coordIscEmail = `rep-cisc-${runId}@institucion.test`;
  const coordDerEmail = `rep-cder-${runId}@institucion.test`;

  const [adminUser, coordIscUser, coordDerUser] = await Promise.all([
    adminAuth.createUser({ email: adminEmail, password, displayName: "Admin Reportes" }),
    adminAuth.createUser({ email: coordIscEmail, password, displayName: "Coord ISC" }),
    adminAuth.createUser({ email: coordDerEmail, password, displayName: "Coord DER" })
  ]);

  const cycleId = `cyc-${runId}`;
  const careerIscId = `car-isc-${runId}`;
  const careerDerId = `car-der-${runId}`;
  const groupIscId = `grp-isc-${runId}`;
  const groupDerId = `grp-der-${runId}`;
  const subIscId = `sub-isc-${runId}`;
  const subDerId = `sub-der-${runId}`;
  const teacherIscId = `tch-isc-${runId}`;
  const teacherDerId = `tch-der-${runId}`;
  const roomIscId = `rom-isc-${runId}`;
  const blockIscId = `blk-isc-${runId}`;
  const asgIscActiveId = `asg-isc-act-${runId}`;
  const asgIscCancelledId = `asg-isc-can-${runId}`;
  const asgDerActiveId = `asg-der-act-${runId}`;
  const pastCycleId = `cyc-past-${runId}`;
  const groupPastId = `grp-past-${runId}`;
  const asgPastId = `asg-past-${runId}`;
  const activeCycleLock = adminDb.collection("systemLocks").doc("activeAcademicCycle");
  const previousLock = await activeCycleLock.get();

  await Promise.all([
    adminDb.collection("userProfiles").doc(adminUser.uid).set({
      email: adminEmail,
      displayName: "Admin Reportes",
      role: "admin",
      active: true,
      privilegesUpdatedAtMs: 0
    }),
    adminDb.collection("userProfiles").doc(coordIscUser.uid).set({
      email: coordIscEmail,
      displayName: "Coord ISC",
      role: "coordinator",
      active: true,
      coordinatorActive: true,
      privilegesUpdatedAtMs: 0
    }),
    adminDb.collection("userProfiles").doc(coordDerUser.uid).set({
      email: coordDerEmail,
      displayName: "Coord DER",
      role: "coordinator",
      active: true,
      coordinatorActive: true,
      privilegesUpdatedAtMs: 0
    }),
    adminDb.collection("coordinators").doc(coordIscUser.uid).set({
      profileId: coordIscUser.uid,
      name: "Coord ISC",
      normalizedName: "COORD ISC",
      active: true
    }),
    adminDb.collection("coordinators").doc(coordDerUser.uid).set({
      profileId: coordDerUser.uid,
      name: "Coord DER",
      normalizedName: "COORD DER",
      active: true
    }),
    adminDb.collection("academicCycles").doc(cycleId).set({
      id: cycleId,
      code: `C_${runId.toUpperCase()}`,
      name: `Ciclo ${runId}`,
      status: "active",
      active: true
    }),
    activeCycleLock.set({ cycleId }),
    adminDb.collection("academicCycles").doc(pastCycleId).set({
      id: pastCycleId,
      code: `P_${runId.toUpperCase()}`,
      name: `Ciclo anterior ${runId}`,
      status: "closed",
      active: false
    }),
    adminDb.collection("groups").doc(groupPastId).set({
      id: groupPastId,
      cycleId: pastCycleId,
      careerId: careerIscId,
      quarter: 1,
      modality: "escolarizado",
      shift: "matutino",
      name: `ISC-PAST-${runId}`,
      classroomId: null,
      status: "final"
    }),
    adminDb.collection("assignments").doc(asgPastId).set({
      id: asgPastId,
      groupId: groupPastId,
      careerId: careerIscId,
      cycleId: pastCycleId,
      subjectId: subIscId,
      teacherId: teacherIscId,
      scheduleBlockId: blockIscId,
      classroomId: roomIscId,
      assignedHoursHundredths: 200,
      status: "active",
      createdAtIso: "2026-06-01T10:00:00.000Z"
    }),
    adminDb.collection("careers").doc(careerIscId).set({
      id: careerIscId,
      code: `ISC_${runId.toUpperCase()}`,
      name: `Ingeniería ${runId}`,
      active: true
    }),
    adminDb.collection("careers").doc(careerDerId).set({
      id: careerDerId,
      code: `DER_${runId.toUpperCase()}`,
      name: `Derecho ${runId}`,
      active: true
    }),
    adminDb.collection("coordinatorCareers").doc(`${coordIscUser.uid}__${careerIscId}`).set({
      coordinatorId: coordIscUser.uid,
      careerId: careerIscId
    }),
    adminDb.collection("coordinatorCareers").doc(`${coordDerUser.uid}__${careerDerId}`).set({
      coordinatorId: coordDerUser.uid,
      careerId: careerDerId
    }),
    adminDb.collection("coordinatorTeachers").doc(`${coordIscUser.uid}__${teacherIscId}`).set({
      coordinatorId: coordIscUser.uid,
      teacherId: teacherIscId
    }),
    adminDb.collection("coordinatorTeachers").doc(`${coordDerUser.uid}__${teacherDerId}`).set({
      coordinatorId: coordDerUser.uid,
      teacherId: teacherDerId
    }),
    adminDb.collection("subjects").doc(subIscId).set({
      id: subIscId,
      careerId: careerIscId,
      code: `ISC01_${runId.toUpperCase()}`,
      quarter: 1,
      name: '=SUM(A1:A2) "Álgebra", Base',
      normalizedName: `ALGEBRA ${runId.toUpperCase()}`,
      defaultHoursHundredths: 400,
      active: true
    }),
    adminDb.collection("subjects").doc(subDerId).set({
      id: subDerId,
      careerId: careerDerId,
      code: `DER01_${runId.toUpperCase()}`,
      quarter: 1,
      name: `Derecho Romano ${runId}`,
      normalizedName: `DERECHO ROMANO ${runId.toUpperCase()}`,
      defaultHoursHundredths: 400,
      active: true
    }),
    adminDb.collection("teachers").doc(teacherIscId).set({
      id: teacherIscId,
      name: `Docente ISC ${runId}`,
      email: null,
      maxHoursHundredths: 2000,
      active: true,
      responsibleCoordinatorId: coordIscUser.uid
    }),
    adminDb.collection("teachers").doc(teacherDerId).set({
      id: teacherDerId,
      name: `Docente DER ${runId}`,
      email: null,
      maxHoursHundredths: 2000,
      active: true,
      responsibleCoordinatorId: coordDerUser.uid
    }),
    adminDb.collection("classrooms").doc(roomIscId).set({
      id: roomIscId,
      name: `Lab-${runId}`,
      active: true
    }),
    adminDb.collection("scheduleBlocks").doc(blockIscId).set({
      id: blockIscId,
      dayOfWeek: 1,
      startsAt: "08:00",
      endsAt: "09:30",
      startMinute: 480,
      endMinute: 570,
      module: 0,
      active: true
    }),
    adminDb.collection("groups").doc(groupIscId).set({
      id: groupIscId,
      cycleId,
      careerId: careerIscId,
      quarter: 1,
      modality: "escolarizado",
      shift: "matutino",
      name: `ISC-1A-${runId}`,
      classroomId: null,
      status: "draft"
    }),
    adminDb.collection("groups").doc(groupDerId).set({
      id: groupDerId,
      cycleId,
      careerId: careerDerId,
      quarter: 1,
      modality: "escolarizado",
      shift: "matutino",
      name: `DER-1A-${runId}`,
      classroomId: null,
      status: "draft"
    }),
    adminDb.collection("assignments").doc(asgIscActiveId).set({
      id: asgIscActiveId,
      groupId: groupIscId,
      careerId: careerIscId,
      cycleId,
      subjectId: subIscId,
      teacherId: teacherIscId,
      scheduleBlockId: blockIscId,
      classroomId: roomIscId,
      assignedHoursHundredths: 200,
      status: "active",
      createdAtIso: "2026-11-30T10:00:00.000Z"
    }),
    adminDb.collection("assignments").doc(asgIscCancelledId).set({
      id: asgIscCancelledId,
      groupId: groupIscId,
      careerId: careerIscId,
      cycleId,
      subjectId: subIscId,
      teacherId: teacherIscId,
      scheduleBlockId: blockIscId,
      classroomId: roomIscId,
      assignedHoursHundredths: 200,
      status: "cancelled",
      createdAtIso: "2026-11-30T09:00:00.000Z"
    }),
    adminDb.collection("assignments").doc(asgDerActiveId).set({
      id: asgDerActiveId,
      groupId: groupDerId,
      careerId: careerDerId,
      cycleId,
      subjectId: subDerId,
      teacherId: teacherDerId,
      scheduleBlockId: blockIscId,
      classroomId: roomIscId,
      assignedHoursHundredths: 200,
      status: "active",
      createdAtIso: "2026-11-30T10:05:00.000Z"
    })
  ]);

  // 1. AC35: Unauthenticated requests to reports, CSV, and incomplete-data are denied (401, no CSV headers leaked).
  const unauthCsvRes = await fetch(`${baseUrl}/api/reportes/csv`);
  assert.equal(unauthCsvRes.status, 401);
  assert.equal(unauthCsvRes.headers.get("content-type")?.includes("text/csv"), false);
  assert.equal((await fetch(`${baseUrl}/api/reportes`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/datos-incompletos`)).status, 401);

  const coordIscCookie = await createSessionCookie(coordIscEmail, password);
  const adminCookie = await createSessionCookie(adminEmail, password);

  // 2. AC35: Coordinator requesting foreign groupId is explicitly rejected (403).
  const foreignJson = await fetch(`${baseUrl}/api/reportes?groupId=${groupDerId}`, {
    headers: { Cookie: coordIscCookie }
  });
  assert.equal(foreignJson.status, 403);

  const foreignCsv = await fetch(`${baseUrl}/api/reportes/csv?groupId=${groupDerId}`, {
    headers: { Cookie: coordIscCookie }
  });
  assert.equal(foreignCsv.status, 403);

  // 3. AC33 + AC34: Coordinator report JSON & CSV reconcile exactly and neutralize formulas + quotes.
  const coordReportRes = await fetch(`${baseUrl}/api/reportes`, {
    headers: { Cookie: coordIscCookie }
  });
  assert.equal(coordReportRes.status, 200);
  const coordReport = (await coordReportRes.json()) as {
    total: number;
    rows: Array<{ grupo: string; materia: string; dia: string; hora: string; aula: string }>;
  };
  assert.equal(coordReport.total, 1);
  assert.equal(coordReport.rows[0].grupo, `ISC-1A-${runId}`);
  assert.equal(coordReport.rows[0].dia, "LUN");
  assert.equal(coordReport.rows[0].hora, "08:00-09:30");

  const coordCsvRes = await fetch(`${baseUrl}/api/reportes/csv`, {
    headers: { Cookie: coordIscCookie }
  });
  assert.equal(coordCsvRes.status, 200);
  assert.ok(coordCsvRes.headers.get("content-type")?.includes("text/csv"));
  const csvBody = await coordCsvRes.text();
  const csvLines = csvBody.split("\n");
  assert.equal(csvLines.length, 2);
  assert.equal(csvLines[0], "Ciclo,Carrera,Grupo,Modalidad,Turno,Materia,Docente,Dia,Hora,Aula");
  assert.ok(csvLines[1].includes(`"'=SUM(A1:A2) ""Álgebra"", Base"`));
  assert.equal(csvBody.includes(`DER-1A-${runId}`), false);

  // 4. AC36: Incomplete data respects coordinator scope and never exposes foreign career/teacher records.
  const coordIncRes = await fetch(`${baseUrl}/api/datos-incompletos`, {
    headers: { Cookie: coordIscCookie }
  });
  assert.equal(coordIncRes.status, 200);
  const coordIncRaw = await coordIncRes.text();
  assert.equal(coordIncRaw.includes(`DER-1A-${runId}`), false);
  assert.equal(coordIncRaw.includes(`Docente DER ${runId}`), false);
  const coordInc = JSON.parse(coordIncRaw) as {
    summary: { docentes: number; materias: number; grupos: number; asignaciones: number };
    issues: Array<{ type: string }>;
  };
  const issueTypes = new Set(coordInc.issues.map((i) => i.type));
  assert.ok(issueTypes.has("docente_sin_perfiles"));
  assert.ok(issueTypes.has("docente_sin_correo"));
  assert.ok(issueTypes.has("materia_sin_perfil"));
  assert.ok(issueTypes.has("grupo_sin_materias"));
  assert.ok(issueTypes.has("grupo_sin_aula"));
  // Group and assignment checks only cover the active cycle.
  assert.equal(coordIncRaw.includes(`ISC-PAST-${runId}`), false);

  // Admin sees both careers in report.
  const adminReportRes = await fetch(`${baseUrl}/api/reportes`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(adminReportRes.status, 200);
  const adminReport = (await adminReportRes.json()) as {
    rows: Array<{ grupo: string }>;
  };
  assert.ok(adminReport.rows.some((r) => r.grupo === `ISC-1A-${runId}`));
  assert.ok(adminReport.rows.some((r) => r.grupo === `DER-1A-${runId}`));

  const adminIncRes = await fetch(`${baseUrl}/api/datos-incompletos`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(adminIncRes.status, 200);
  const adminIncRaw = await adminIncRes.text();
  assert.ok(adminIncRaw.includes(`DER-1A-${runId}`));
  assert.equal(adminIncRaw.includes(`ISC-PAST-${runId}`), false);

  // Reports default to the active cycle and accept ?cycleId= for past cycles.
  const defaultReport = adminReport as unknown as {
    rows: Array<{ grupo: string; ciclo: string }>;
    selectedCycleId: string | null;
    cycles: Array<{ id: string; code: string }>;
  };
  assert.equal(defaultReport.selectedCycleId, cycleId);
  assert.equal(defaultReport.rows.some((r) => r.grupo === `ISC-PAST-${runId}`), false);
  assert.ok(defaultReport.cycles.some((c) => c.id === cycleId));
  assert.ok(defaultReport.cycles.some((c) => c.id === pastCycleId));

  const pastReportRes = await fetch(`${baseUrl}/api/reportes?cycleId=${pastCycleId}`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(pastReportRes.status, 200);
  const pastReport = (await pastReportRes.json()) as {
    rows: Array<{ grupo: string; ciclo: string }>;
    groups: Array<{ id: string }>;
    selectedCycleId: string;
  };
  assert.equal(pastReport.selectedCycleId, pastCycleId);
  assert.deepEqual(pastReport.rows.map((r) => r.grupo), [`ISC-PAST-${runId}`]);
  assert.equal(pastReport.rows[0].ciclo, `P_${runId.toUpperCase()}`);
  assert.deepEqual(pastReport.groups.map((g) => g.id), [groupPastId]);

  const coordPastRes = await fetch(`${baseUrl}/api/reportes?cycleId=${pastCycleId}`, {
    headers: { Cookie: coordIscCookie }
  });
  assert.equal(coordPastRes.status, 200);
  const coordPast = (await coordPastRes.json()) as { rows: Array<{ grupo: string }> };
  assert.deepEqual(coordPast.rows.map((r) => r.grupo), [`ISC-PAST-${runId}`]);

  const pastCsvRes = await fetch(`${baseUrl}/api/reportes/csv?cycleId=${pastCycleId}`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(pastCsvRes.status, 200);
  const pastCsv = await pastCsvRes.text();
  assert.ok(pastCsv.includes(`ISC-PAST-${runId}`));
  assert.equal(pastCsv.includes(`ISC-1A-${runId}`), false);

  const missingCycleRes = await fetch(`${baseUrl}/api/reportes?cycleId=cyc-missing-${runId}`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(missingCycleRes.status, 404);
  assert.equal(((await missingCycleRes.json()) as { reason: string }).reason, "cycle-not-found");

  // 5. Quick CSV exports (templates, catalogs, teacher/group schedules) and /api/reportes/csv?teacherId=.
  const coordTeacherReportRes = await fetch(
    `${baseUrl}/api/reportes/csv?teacherId=${teacherIscId}`,
    { headers: { Cookie: coordIscCookie } }
  );
  assert.equal(coordTeacherReportRes.status, 200);
  const coordTeacherReportCsv = await coordTeacherReportRes.text();
  assert.equal(
    coordTeacherReportCsv.split("\n")[0],
    "Ciclo,Carrera,Grupo,Modalidad,Turno,Materia,Docente,Dia,Hora,Aula"
  );
  assert.equal(coordTeacherReportCsv.includes(`ISC-1A-${runId}`), true);

  const foreignTeacherReportRes = await fetch(
    `${baseUrl}/api/reportes/csv?teacherId=${teacherDerId}`,
    { headers: { Cookie: coordIscCookie } }
  );
  assert.equal(foreignTeacherReportRes.status, 403);

  for (const kind of ["teachers", "subjects", "groups", "classrooms"] as const) {
    const tplRes = await fetch(`${baseUrl}/api/csv/export?kind=${kind}&template=1`, {
      headers: { Cookie: coordIscCookie }
    });
    assert.equal(tplRes.status, 200);
    assert.match(tplRes.headers.get("content-type") ?? "", /text\/csv/i);
    const tplBytes = new Uint8Array(await tplRes.arrayBuffer());
    assert.deepEqual([...tplBytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);

    const expRes = await fetch(`${baseUrl}/api/csv/export?kind=${kind}`, {
      headers: { Cookie: coordIscCookie }
    });
    assert.equal(expRes.status, 200);
  }

  const teacherScheduleCsvRes = await fetch(
    `${baseUrl}/api/csv/export?kind=teacher-schedule&teacherId=${teacherIscId}`,
    { headers: { Cookie: coordIscCookie } }
  );
  assert.equal(teacherScheduleCsvRes.status, 200);
  const teacherScheduleCsv = await teacherScheduleCsvRes.text();
  assert.ok(teacherScheduleCsv.includes(`"'=SUM(A1:A2)`));
  assert.equal(teacherScheduleCsv.includes(groupDerId), false);

  const groupScheduleCsvRes = await fetch(
    `${baseUrl}/api/csv/export?kind=group-schedule&groupId=${groupIscId}`,
    { headers: { Cookie: coordIscCookie } }
  );
  assert.equal(groupScheduleCsvRes.status, 200);
  const groupScheduleCsv = await groupScheduleCsvRes.text();
  assert.ok(groupScheduleCsv.includes(`ISC-1A-${runId}`));

  // 6. Bulk CSV import: classrooms Admin-only (403 for coordinator), teachers/subjects/groups allowed for coordinator in scope.
  const postCsv = (cookie: string, kind: string, csvText: string) =>
    fetch(`${baseUrl}/api/csv/import`, {
      method: "POST",
      headers: {
        Cookie: cookie,
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
        Origin: baseUrl
      },
      body: JSON.stringify({ kind, csvText })
    });

  const coordClassroomsDenied = await postCsv(
    coordIscCookie,
    "classrooms",
    `Aula,Tipo,Capacidad\nAula Prohibida ${runId},General,30`
  );
  assert.equal(coordClassroomsDenied.status, 403);

  const adminRoomName = `Aula CSV ${runId}`;
  const adminClassroomsRes = await postCsv(
    adminCookie,
    "classrooms",
    `Aula,Tipo,Capacidad\n${adminRoomName},Laboratorio,28`
  );
  assert.equal(adminClassroomsRes.status, 200);
  const adminRoomsBody = (await adminClassroomsRes.json()) as {
    summary: { createdCount: number; skippedOrLinkedCount: number; errorCount: number };
  };
  assert.equal(adminRoomsBody.summary.createdCount, 1);
  assert.equal(adminRoomsBody.summary.errorCount, 0);

  const adminClassroomsRetry = await postCsv(
    adminCookie,
    "classrooms",
    `Aula,Tipo,Capacidad\n${adminRoomName},Laboratorio,28`
  );
  assert.equal(adminClassroomsRetry.status, 200);
  assert.equal(
    ((await adminClassroomsRetry.json()) as { summary: { skippedOrLinkedCount: number } }).summary
      .skippedOrLinkedCount,
    1
  );

  // Coordinator imports teachers CSV: 1 new + 1 already owned by DER (must deduplicate & link without failing).
  await adminDb.collection("teachers").doc(teacherDerId).update({
    email: `der.shared.${runId}@demo.local`
  });
  const coordTeachersRes = await postCsv(
    coordIscCookie,
    "teachers",
    `Nombre;Correo;HorasMaximas\nDocente Nuevo CSV ${runId};nuevo.csv.${runId}@demo.local;45\nDocente DER ${runId};der.shared.${runId}@demo.local;30`
  );
  assert.equal(coordTeachersRes.status, 200);
  const coordTeachersBody = (await coordTeachersRes.json()) as {
    summary: { createdCount: number; skippedOrLinkedCount: number; errorCount: number };
  };
  assert.equal(coordTeachersBody.summary.createdCount, 1);
  assert.equal(coordTeachersBody.summary.skippedOrLinkedCount, 1);
  assert.equal(coordTeachersBody.summary.errorCount, 0);
  const linkedDoc = await adminDb
    .collection("coordinatorTeachers")
    .doc(`${coordIscUser.uid}__${teacherDerId}`)
    .get();
  assert.equal(linkedDoc.exists, true);

  // Coordinator imports subjects CSV: own career created, foreign career rejected as row error.
  const iscCareerCode = `ISC_${runId.toUpperCase()}`;
  const derCareerCode = `DER_${runId.toUpperCase()}`;
  const newSubCode = `CSV_${runId.slice(0, 6).toUpperCase()}`;
  const coordSubjectsRes = await postCsv(
    coordIscCookie,
    "subjects",
    `Carrera,Clave,Materia,Cuatrimestre,HorasSemanales\n${iscCareerCode},${newSubCode},Compiladores ${runId},5,4.5\n${derCareerCode},FOR99,Ajena ${runId},2,3`
  );
  assert.equal(coordSubjectsRes.status, 200);
  const coordSubjectsBody = (await coordSubjectsRes.json()) as {
    summary: { createdCount: number; errorCount: number };
  };
  assert.equal(coordSubjectsBody.summary.createdCount, 1);
  assert.equal(coordSubjectsBody.summary.errorCount, 1);

  // Coordinator imports groups CSV: created in active cycle with subject code attached, idempotent on retry.
  const csvGroupName = `ISC-CSV-${runId}`;
  const groupsCsv = `Carrera,Grupo,Cuatrimestre,Modalidad,Turno,Aula,Ciclo,Materias\n${iscCareerCode},${csvGroupName},5,escolarizado,vespertino,${adminRoomName},,${newSubCode}`;
  const coordGroupsRes = await postCsv(coordIscCookie, "groups", groupsCsv);
  assert.equal(coordGroupsRes.status, 200);
  const coordGroupsBody = (await coordGroupsRes.json()) as {
    summary: { createdCount: number; skippedOrLinkedCount: number; errorCount: number };
  };
  assert.equal(coordGroupsBody.summary.createdCount, 1);
  assert.equal(coordGroupsBody.summary.errorCount, 0);

  const coordGroupsRetry = await postCsv(coordIscCookie, "groups", groupsCsv);
  assert.equal(coordGroupsRetry.status, 200);
  assert.equal(
    ((await coordGroupsRetry.json()) as { summary: { skippedOrLinkedCount: number } }).summary
      .skippedOrLinkedCount,
    1
  );

  // Cleanup synthetic docs & users.
  await Promise.all([
    adminAuth.deleteUsers([adminUser.uid, coordIscUser.uid, coordDerUser.uid]),
    adminDb.collection("userProfiles").doc(adminUser.uid).delete(),
    adminDb.collection("userProfiles").doc(coordIscUser.uid).delete(),
    adminDb.collection("userProfiles").doc(coordDerUser.uid).delete(),
    adminDb.collection("coordinators").doc(coordIscUser.uid).delete(),
    adminDb.collection("coordinators").doc(coordDerUser.uid).delete(),
    adminDb.collection("academicCycles").doc(cycleId).delete(),
    adminDb.collection("academicCycles").doc(pastCycleId).delete(),
    adminDb.collection("groups").doc(groupPastId).delete(),
    adminDb.collection("assignments").doc(asgPastId).delete(),
    previousLock.exists ? activeCycleLock.set(previousLock.data()!) : activeCycleLock.delete(),
    adminDb.collection("careers").doc(careerIscId).delete(),
    adminDb.collection("careers").doc(careerDerId).delete(),
    adminDb.collection("coordinatorCareers").doc(`${coordIscUser.uid}__${careerIscId}`).delete(),
    adminDb.collection("coordinatorCareers").doc(`${coordDerUser.uid}__${careerDerId}`).delete(),
    adminDb.collection("coordinatorTeachers").doc(`${coordIscUser.uid}__${teacherIscId}`).delete(),
    adminDb.collection("coordinatorTeachers").doc(`${coordDerUser.uid}__${teacherDerId}`).delete(),
    adminDb.collection("subjects").doc(subIscId).delete(),
    adminDb.collection("subjects").doc(subDerId).delete(),
    adminDb.collection("teachers").doc(teacherIscId).delete(),
    adminDb.collection("teachers").doc(teacherDerId).delete(),
    adminDb.collection("classrooms").doc(roomIscId).delete(),
    adminDb.collection("scheduleBlocks").doc(blockIscId).delete(),
    adminDb.collection("groups").doc(groupIscId).delete(),
    adminDb.collection("groups").doc(groupDerId).delete(),
    adminDb.collection("assignments").doc(asgIscActiveId).delete(),
    adminDb.collection("assignments").doc(asgIscCancelledId).delete(),
    adminDb.collection("assignments").doc(asgDerActiveId).delete()
  ]);
});
