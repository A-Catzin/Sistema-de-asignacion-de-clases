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

test("T12: academic offer CRUD, relational validation, scope filtering, and atomic audit", async () => {
  const runId = randomUUID().slice(0, 8);
  const password = "TempPassword123!";
  const adminEmail = `acad-admin-${runId}@institucion.test`;
  const coordEmail = `acad-coord-${runId}@institucion.test`;

  const [adminUser, coordUser] = await Promise.all([
    adminAuth.createUser({ email: adminEmail, password, displayName: "Admin Oferta" }),
    adminAuth.createUser({ email: coordEmail, password, displayName: "Coord ISC" })
  ]);

  await Promise.all([
    adminDb.collection("userProfiles").doc(adminUser.uid).set({
      email: adminEmail,
      displayName: "Admin Oferta",
      role: "admin",
      active: true,
      privilegesUpdatedAtMs: 0
    }),
    adminDb.collection("userProfiles").doc(coordUser.uid).set({
      email: coordEmail,
      displayName: "Coord ISC",
      role: "coordinator",
      active: true,
      coordinatorActive: true,
      privilegesUpdatedAtMs: 0
    }),
    adminDb.collection("coordinators").doc(coordUser.uid).set({
      profileId: coordUser.uid,
      name: "Coord ISC",
      normalizedName: "COORD ISC",
      active: true
    })
  ]);

  // 1. Unauthenticated access is denied.
  assert.equal((await fetch(`${baseUrl}/api/academic/careers`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/academic/subjects`)).status, 401);
  assert.equal((await fetch(`${baseUrl}/api/academic/profiles`)).status, 401);

  const adminCookie = await createSessionCookie(adminEmail, password);
  const coordCookie = await createSessionCookie(coordEmail, password);

  const profileA = `ING_${runId.toUpperCase()}`;
  const profileB = `MAT_${runId.toUpperCase()}`;

  // 2. CSRF rejected; admin creates two profiles and two careers.
  const csrfCreate = await fetch(`${baseUrl}/api/academic/profiles`, {
    method: "POST",
    headers: { Cookie: adminCookie, "Content-Type": "application/json" },
    body: JSON.stringify({ code: profileA, name: "Ingeniería" })
  });
  assert.equal(csrfCreate.status, 403);

  for (const [code, name] of [
    [profileA, "Ingeniería"],
    [profileB, "Matemáticas"]
  ]) {
    const res = await fetch(`${baseUrl}/api/academic/profiles`, {
      method: "POST",
      headers: {
        Cookie: adminCookie,
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
        Origin: baseUrl
      },
      body: JSON.stringify({ code, name, active: true })
    });
    assert.equal(res.status, 201);
  }

  const iscCode = `ISC_${runId.toUpperCase()}`;
  const admCode = `ADM_${runId.toUpperCase()}`;

  const iscRes = await fetch(`${baseUrl}/api/academic/careers`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ code: iscCode, name: `Sistemas ${runId}`, active: true })
  });
  assert.equal(iscRes.status, 201);
  const iscCareer = ((await iscRes.json()) as { career: { id: string } }).career;

  const admRes = await fetch(`${baseUrl}/api/academic/careers`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ code: admCode, name: `Administración ${runId}`, active: true })
  });
  assert.equal(admRes.status, 201);
  const admCareer = ((await admRes.json()) as { career: { id: string } }).career;

  // Duplicate career code -> 409.
  const dupCareer = await fetch(`${baseUrl}/api/academic/careers`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ code: iscCode, name: `Otra ${runId}`, active: true })
  });
  assert.equal(dupCareer.status, 409);

  // Link coordinator ONLY to ISC career.
  await adminDb.collection("coordinatorCareers").doc(`${coordUser.uid}__${iscCareer.id}`).set({
    coordinatorId: coordUser.uid,
    careerId: iscCareer.id
  });

  // 3. Admin creates ISC and ADM subjects; checks relational integrity (404 career, 400 profile, 409 duplicate code/name).
  const iscSubInitialCode = `ISC06_${runId.toUpperCase()}`;
  const iscSubUpdatedCode = `ISC07_${runId.toUpperCase()}`;

  const missingCareerSub = await fetch(`${baseUrl}/api/academic/subjects`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      careerId: "missing-career",
      code: iscSubInitialCode,
      name: "Base de Datos",
      quarter: 3,
      defaultHours: 4,
      requiredProfileCodes: [profileA]
    })
  });
  assert.equal(missingCareerSub.status, 404);

  const missingProfileSub = await fetch(`${baseUrl}/api/academic/subjects`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      careerId: iscCareer.id,
      code: iscSubInitialCode,
      name: "Base de Datos",
      quarter: 3,
      defaultHours: 4,
      requiredProfileCodes: ["NO_EXISTE"]
    })
  });
  assert.equal(missingProfileSub.status, 400);

  const subCorr = `corr-sub-${runId}`;
  const iscSubRes = await fetch(`${baseUrl}/api/academic/subjects`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      "X-Correlation-Id": subCorr,
      Origin: baseUrl
    },
    body: JSON.stringify({
      careerId: iscCareer.id,
      code: `  ${iscSubInitialCode.toLowerCase()}  `,
      name: `Bases de Datos ${runId}`,
      quarter: 3,
      defaultHours: 4.5,
      requiredProfileCodes: [profileA, profileB]
    })
  });
  assert.equal(iscSubRes.status, 201);
  const iscSub = ((await iscSubRes.json()) as {
    subject: {
      id: string;
      code: string;
      defaultHoursHundredths: number;
      requiredProfileCodes: string[];
    };
  }).subject;
  assert.equal(iscSub.code, iscSubInitialCode);
  assert.equal(iscSub.defaultHoursHundredths, 450);
  assert.deepEqual(iscSub.requiredProfileCodes, [profileA, profileB].sort());

  // Duplicate subject code in same career -> 409.
  const dupCodeRes = await fetch(`${baseUrl}/api/academic/subjects`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      careerId: iscCareer.id,
      code: iscSubInitialCode,
      name: `Otra Materia ${runId}`,
      quarter: 5,
      defaultHours: 4,
      requiredProfileCodes: []
    })
  });
  assert.equal(dupCodeRes.status, 409);

  // Duplicate subject name in same career + quarter -> 409 even with a different code.
  const dupSubRes = await fetch(`${baseUrl}/api/academic/subjects`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      careerId: iscCareer.id,
      code: `ALT_${runId.toUpperCase()}`,
      name: `bases de datos ${runId}`,
      quarter: 3,
      defaultHours: 4,
      requiredProfileCodes: []
    })
  });
  assert.equal(dupSubRes.status, 409);

  // Same Clave in a DIFFERENT career is allowed (uniqueness is per career).
  const admSubRes = await fetch(`${baseUrl}/api/academic/subjects`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      careerId: admCareer.id,
      code: iscSubInitialCode,
      name: `Contabilidad ${runId}`,
      quarter: 1,
      defaultHours: 3,
      requiredProfileCodes: []
    })
  });
  assert.equal(admSubRes.status, 201);
  const admSub = ((await admSubRes.json()) as { subject: { id: string } }).subject;

  // 4. Coordinator sees ONLY ISC career & subjects and cannot mutate general catalogs or ADM subjects.
  const coordCareersRes = await fetch(`${baseUrl}/api/academic/careers`, {
    headers: { Cookie: coordCookie }
  });
  assert.equal(coordCareersRes.status, 200);
  const coordCareers = ((await coordCareersRes.json()) as { careers: Array<{ id: string }> })
    .careers;
  assert.deepEqual(
    coordCareers.map((c) => c.id),
    [iscCareer.id]
  );

  const coordSubjectsRes = await fetch(`${baseUrl}/api/academic/subjects`, {
    headers: { Cookie: coordCookie }
  });
  assert.equal(coordSubjectsRes.status, 200);
  const coordSubjects = ((await coordSubjectsRes.json()) as { subjects: Array<{ id: string }> })
    .subjects;
  assert.deepEqual(
    coordSubjects.map((s) => s.id),
    [iscSub.id]
  );

  const coordForeignFilter = await fetch(
    `${baseUrl}/api/academic/subjects?careerId=${admCareer.id}`,
    { headers: { Cookie: coordCookie } }
  );
  assert.equal(coordForeignFilter.status, 403);

  const coordCreateCareer = await fetch(`${baseUrl}/api/academic/careers`, {
    method: "POST",
    headers: {
      Cookie: coordCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ code: `FORBID_${runId}`, name: "Prohibida" })
  });
  assert.equal(coordCreateCareer.status, 403);

  // 5. Coordinator updates defaultHours on ISC subject (200), but cannot alter name/requirements or ADM subject.
  const coordHoursRes = await fetch(`${baseUrl}/api/academic/subjects/${iscSub.id}`, {
    method: "PATCH",
    headers: {
      Cookie: coordCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ defaultHours: 5 })
  });
  assert.equal(coordHoursRes.status, 200);
  assert.equal(
    ((await coordHoursRes.json()) as { subject: { defaultHoursHundredths: number } }).subject
      .defaultHoursHundredths,
    500
  );

  const coordNameAttempt = await fetch(`${baseUrl}/api/academic/subjects/${iscSub.id}`, {
    method: "PATCH",
    headers: {
      Cookie: coordCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ name: "Nombre Alterado", defaultHours: 5 })
  });
  assert.equal(coordNameAttempt.status, 403);

  const coordCodeAttempt = await fetch(`${baseUrl}/api/academic/subjects/${iscSub.id}`, {
    method: "PATCH",
    headers: {
      Cookie: coordCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ code: "HACK01", defaultHours: 5 })
  });
  assert.equal(coordCodeAttempt.status, 403);

  const coordAdmHoursAttempt = await fetch(`${baseUrl}/api/academic/subjects/${admSub.id}`, {
    method: "PATCH",
    headers: {
      Cookie: coordCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ defaultHours: 6 })
  });
  assert.equal(coordAdmHoursAttempt.status, 403);

  // 6. Admin updates subject code + replaces requirements and verifies old lock/link cleanup + audit events.
  const adminUpdateReqRes = await fetch(`${baseUrl}/api/academic/subjects/${iscSub.id}`, {
    method: "PATCH",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      careerId: iscCareer.id,
      code: iscSubUpdatedCode,
      name: `Bases de Datos ${runId}`,
      quarter: 3,
      defaultHours: 5,
      requiredProfileCodes: [profileA]
    })
  });
  assert.equal(adminUpdateReqRes.status, 200);
  assert.equal(
    ((await adminUpdateReqRes.json()) as { subject: { code: string } }).subject.code,
    iscSubUpdatedCode
  );

  const oldCodeLockId = Buffer.from(JSON.stringify([iscCareer.id, iscSubInitialCode])).toString(
    "base64url"
  );
  const oldCodeLockSnap = await adminDb.collection("subjectCodes").doc(oldCodeLockId).get();
  assert.equal(oldCodeLockSnap.exists, false);

  const removedReqSnap = await adminDb
    .collection("subjectRequirements")
    .doc(`${iscSub.id}__${profileB}`)
    .get();
  assert.equal(removedReqSnap.exists, false);

  const subAuditRes = await fetch(`${baseUrl}/api/admin/audit?entityId=${iscSub.id}`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(subAuditRes.status, 200);
  const subAudits = ((await subAuditRes.json()) as {
    events: Array<{ id: string; correlationId: string; actorUid: string }>;
  }).events;
  assert.equal(subAudits.length, 3);
  assert.ok(subAudits.some((event) => event.correlationId === subCorr));

  // 7. Coordinator creates a subject in own career (201) and is rejected in foreign career (403).
  const coordForeignSubRes = await fetch(`${baseUrl}/api/academic/subjects`, {
    method: "POST",
    headers: {
      Cookie: coordCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      careerId: admCareer.id,
      code: `CFOR_${runId}`,
      name: `Materia Ajena ${runId}`,
      quarter: 2,
      defaultHours: 3
    })
  });
  assert.equal(coordForeignSubRes.status, 403);

  const coordOwnSubRes = await fetch(`${baseUrl}/api/academic/subjects`, {
    method: "POST",
    headers: {
      Cookie: coordCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      careerId: iscCareer.id,
      code: `COWN_${runId}`,
      name: `Materia Propia ${runId}`,
      quarter: 4,
      defaultHours: 3.5,
      requiredProfileCodes: [profileA]
    })
  });
  assert.equal(coordOwnSubRes.status, 201);
  const coordOwnSub = ((await coordOwnSubRes.json()) as { subject: { id: string } }).subject;

  // Career CSVs create catalog prerequisites without replacing existing careers.
  const importCsv = (cookie: string, kind: "careers" | "subjects", csvText: string) =>
    fetch(`${baseUrl}/api/csv/import`, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Origin: baseUrl },
      body: JSON.stringify({ kind, csvText })
    });
  const template = await fetch(`${baseUrl}/api/csv/export?kind=careers&template=1`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(template.status, 200);
  assert.match((await template.text()).replace(/^\uFEFF/, ""), /^"Código","Nombre"\r?\n/);
  const newCareerCode = `CSV-${runId.toUpperCase()}`;
  const csvCareers = `CodigoDePrueba,CarreraEnOrigen\n${newCareerCode.toLowerCase()},Carrera CSV\n${iscCode},Nombre que no reemplaza\n@,Inválida`;
  assert.equal((await importCsv(coordCookie, "careers", csvCareers)).status, 403);
  assert.equal((await adminDb.collection("careerCodes").doc(newCareerCode).get()).exists, false);
  for (const expectedCreated of [1, 0]) {
    const response = await importCsv(adminCookie, "careers", csvCareers);
    assert.equal(response.status, 200);
    const { summary } = await response.json();
    assert.equal(summary.createdCount, expectedCreated);
    assert.equal(summary.skippedOrLinkedCount, 2 - expectedCreated);
    assert.equal(summary.errorCount, 1);
    assert.equal(summary.errors[0].line, 4);
  }
  assert.equal((await adminDb.collection("careers").doc(iscCareer.id).get()).get("name"), `Sistemas ${runId}`);
  const importedCareerId = (await adminDb.collection("careerCodes").doc(newCareerCode).get()).get("careerId");
  assert.equal((await adminDb.collection("careers").doc(importedCareerId).get()).get("active"), true);
  const subjectCsv = await importCsv(adminCookie, "subjects",
    `Carrera,Clave,Materia,Cuatrimestre,HorasSemanales\n${newCareerCode},CSV01,Materia CSV,1,1.5`);
  assert.equal(subjectCsv.status, 200);
  assert.equal((await subjectCsv.json()).summary.createdCount, 1);
  const importedSubjects = await adminDb.collection("subjects").where("careerId", "==", importedCareerId).get();
  assert.equal(importedSubjects.size, 1);
  const inactiveCareer = adminDb.collection("careers").doc(admCareer.id);
  await inactiveCareer.update({ active: false });
  const inactiveImport = await importCsv(adminCookie, "careers", `Código,Nombre\n${admCode},No reactivar`);
  assert.equal(inactiveImport.status, 200);
  const inactiveSummary = (await inactiveImport.json()).summary;
  assert.equal(inactiveSummary.createdCount, 0);
  assert.equal(inactiveSummary.errorCount, 1);
  assert.match(inactiveSummary.errors[0].message, /inactiva/);
  assert.equal((await inactiveCareer.get()).get("active"), false);

  // Workbook preview is read-only and confirmation can resolve workbook-created prerequisites.
  const wbCode = `WB-${runId.toUpperCase()}`;
  const workbookNotes = "N".repeat(450);
  const workbookTeacherEmail = `wb-${runId}@institucion.test`;
  const wbRows = [
    { sheet: "offer", line: 2, cells: ["Carrera", wbCode, "Carrera paquete", "", "", "", "", "", ""] },
    { sheet: "offer", line: 3, cells: ["Materia", "", "", wbCode, "WB_01", "Materia paquete", "1", "1.5", ""] },
    { sheet: "resources", line: 2, cells: ["Aula", "", "", "", "", "", `Sala ${wbCode}`, "", "25"] },
    { sheet: "resources", line: 3, cells: ["Docente", `Docente ${wbCode}`, workbookTeacherEmail, "10", "", workbookNotes, "", "", ""] },
    { sheet: "groups", line: 2, cells: [wbCode, "Grupo paquete", "1", "escolarizado", "matutino", `Sala ${wbCode}`, "", "WB_01"] }
  ];
  const requestWorkbook = (cookie: string, input: object) => fetch(`${baseUrl}/api/csv/workbook`, {
    method: "POST",
    headers: { Cookie: cookie, "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Origin: baseUrl },
    body: JSON.stringify(input)
  });
  const largeTeacherName = "学".repeat(160);
  const largeWorkbook = {
    mode: "preview",
    rows: Array.from({ length: 500 }, (_, index) => ({
      sheet: "resources", line: index + 2,
      cells: ["Docente", largeTeacherName, "", "", "", "文".repeat(500), "", "", ""]
    }))
  };
  assert.ok(Buffer.byteLength(JSON.stringify(largeWorkbook)) > 1_000_000);
  const largePreview = await requestWorkbook(adminCookie, largeWorkbook);
  assert.equal(largePreview.status, 200);
  assert.deepEqual((await largePreview.json()).preview, [{ kind: "teachers", ready: 1, skipped: 499, errors: [] }]);
  assert.equal((await adminDb.collection("teachers").where("name", "==", largeTeacherName).get()).empty, true);
  const oversize = await requestWorkbook(adminCookie, { mode: "preview", rows: ["A".repeat(7_000_000)] });
  assert.equal(oversize.status, 413);
  const cycleRes = await fetch(`${baseUrl}/api/planning`, {
    method: "POST",
    headers: { Cookie: adminCookie, "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Origin: baseUrl },
    body: JSON.stringify({ action: "create-cycle", code: wbCode, name: "Ciclo paquete", status: "active" })
  });
  assert.equal(cycleRes.status, 201);
  const careerLock = adminDb.collection("careerCodes").doc(wbCode);
  const inconsistentGroup = { ...wbRows[4], cells: [...wbRows[4].cells.slice(0, 7), "WB 01"] };
  const rejectedPreview = await requestWorkbook(adminCookie, { mode: "preview", rows: [...wbRows.slice(0, 4), inconsistentGroup] });
  assert.equal(rejectedPreview.status, 200);
  const rejectedWorkbook = await rejectedPreview.json();
  assert.equal(rejectedWorkbook.hasErrors, true);
  assert.match(rejectedWorkbook.preview.at(-1).errors[0].message, /WB 01/);
  const invalidCommit = await requestWorkbook(adminCookie, {
    mode: "commit", rows: [...wbRows.slice(0, 4), inconsistentGroup], fingerprint: rejectedWorkbook.fingerprint
  });
  assert.equal(invalidCommit.status, 409);
  assert.equal((await careerLock.get()).exists, false);
  const wbPreview = await requestWorkbook(adminCookie, { mode: "preview", rows: wbRows });
  assert.equal(wbPreview.status, 200);
  const { preview, fingerprint } = await wbPreview.json();
  assert.deepEqual(preview.map((item: { kind: string; ready: number }) => [item.kind, item.ready]),
    [["careers", 1], ["classrooms", 1], ["teachers", 1], ["subjects", 1], ["groups", 1]]);
  assert.equal((await careerLock.get()).exists, false);
  assert.equal((await requestWorkbook(coordCookie, { mode: "commit", rows: wbRows, fingerprint })).status, 403);
  assert.equal((await requestWorkbook(adminCookie, { mode: "commit", rows: wbRows.slice(0, 1), fingerprint })).status, 409);
  assert.equal((await careerLock.get()).exists, false);
  const applied = await requestWorkbook(adminCookie, { mode: "commit", rows: wbRows, fingerprint });
  assert.equal(applied.status, 200);
  const result = await applied.json();
  assert.equal(result.complete, true);
  assert.deepEqual(result.results.map((item: { createdCount: number }) => item.createdCount), [1, 1, 1, 1, 1]);
  const wbCareerId = (await careerLock.get()).get("careerId");
  const workbookGroups = await adminDb.collection("groups").where("careerId", "==", wbCareerId).get();
  assert.equal(workbookGroups.size, 1);
  const workbookTeachers = await adminDb.collection("teachers").where("name", "==", `Docente ${wbCode}`).get();
  assert.equal(workbookTeachers.docs[0].get("notes"), workbookNotes);
  const sameEmail = { ...wbRows[3], cells: ["Docente", `Otro nombre ${wbCode}`, workbookTeacherEmail.toUpperCase(), "10", "", "", "", "", ""] };
  const teacherPreview = await requestWorkbook(adminCookie, { mode: "preview", rows: [sameEmail] });
  assert.equal((await teacherPreview.json()).preview[0].skipped, 1);
  await adminDb.collection("groups").doc().set({ ...workbookGroups.docs[0].data(), name: "Grupo previo eliminado", deleted: true });
  const replacedGroup = { ...wbRows[4], cells: [wbCode, "Grupo previo eliminado", ...wbRows[4].cells.slice(2)] };
  const replacementPreview = await requestWorkbook(adminCookie, { mode: "preview", rows: [replacedGroup] });
  assert.equal((await replacementPreview.json()).preview[0].ready, 1);
  const invalidRows = [{ sheet: "groups", line: 7, cells: [wbCode, "Otro grupo", "1", "escolarizado", "matutino", "", "", "MISSING"] }];
  const invalidPreview = await requestWorkbook(adminCookie, { mode: "preview", rows: invalidRows });
  assert.deepEqual((await invalidPreview.json()).preview[0].errors.map((issue: { line: number }) => issue.line), [7]);

  // Cleanup synthetic docs & users.
  const subjectIdsToClean = [iscSub.id, admSub.id, coordOwnSub.id, ...importedSubjects.docs.map(doc => doc.id)];
  const auditToDelete = await adminDb
    .collection("auditEvents")
    .where("entityId", "in", [profileA, profileB, iscCareer.id, admCareer.id, importedCareerId, ...subjectIdsToClean])
    .get();

  const [keysSnap, codesSnap] = await Promise.all([
    adminDb
      .collection("subjectKeys")
      .where("subjectId", "in", subjectIdsToClean)
      .get(),
    adminDb
      .collection("subjectCodes")
      .where("subjectId", "in", subjectIdsToClean)
      .get()
  ]);

  await Promise.all([
    ...auditToDelete.docs.map((doc) => doc.ref.delete()),
    ...keysSnap.docs.map((doc) => doc.ref.delete()),
    ...codesSnap.docs.map((doc) => doc.ref.delete()),
    ...importedSubjects.docs.map(doc => doc.ref.delete()),
    adminDb.collection("careers").doc(importedCareerId).delete(),
    adminDb.collection("careerCodes").doc(newCareerCode).delete(),
    adminAuth.deleteUsers([adminUser.uid, coordUser.uid]),
    adminDb.collection("userProfiles").doc(adminUser.uid).delete(),
    adminDb.collection("userProfiles").doc(coordUser.uid).delete(),
    adminDb.collection("coordinators").doc(coordUser.uid).delete(),
    adminDb.collection("coordinatorCareers").doc(`${coordUser.uid}__${iscCareer.id}`).delete(),
    adminDb.collection("teacherProfiles").doc(profileA).delete(),
    adminDb.collection("teacherProfiles").doc(profileB).delete(),
    adminDb.collection("careers").doc(iscCareer.id).delete(),
    adminDb.collection("careers").doc(admCareer.id).delete(),
    adminDb.collection("careerCodes").doc(iscCode).delete(),
    adminDb.collection("careerCodes").doc(admCode).delete(),
    adminDb.collection("subjects").doc(iscSub.id).delete(),
    adminDb.collection("subjects").doc(admSub.id).delete(),
    adminDb.collection("subjects").doc(coordOwnSub.id).delete(),
    adminDb.collection("subjectRequirements").doc(`${iscSub.id}__${profileA}`).delete(),
    adminDb.collection("subjectRequirements").doc(`${coordOwnSub.id}__${profileA}`).delete()
  ]);
});
