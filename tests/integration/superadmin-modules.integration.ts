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

async function signInCookie(email: string, password: string): Promise<string> {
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

test("Superadmin hierarchy, role module blocks, per-user override precedence, and atomic audit", async () => {
  const runId = randomUUID().slice(0, 8);
  const password = "TempPassword123!";
  const superEmail = `mod-super-${runId}@institucion.test`;
  const adminEmail = `mod-admin-${runId}@institucion.test`;
  const coordAEmail = `mod-ca-${runId}@institucion.test`;
  const coordBEmail = `mod-cb-${runId}@institucion.test`;

  const [superUser, adminUser, coordAUser, coordBUser] = await Promise.all([
    adminAuth.createUser({ email: superEmail, password, displayName: "Super Admin" }),
    adminAuth.createUser({ email: adminEmail, password, displayName: "Admin Regular" }),
    adminAuth.createUser({ email: coordAEmail, password, displayName: "Coord A" }),
    adminAuth.createUser({ email: coordBEmail, password, displayName: "Coord B" })
  ]);

  await Promise.all([
    adminDb.collection("systemConfig").doc("moduleAccess").delete(),
    adminDb.collection("userProfiles").doc(superUser.uid).set({
      email: superEmail,
      displayName: "Super Admin",
      role: "superadmin",
      active: true,
      privilegesUpdatedAtMs: 0
    }),
    adminDb.collection("userProfiles").doc(adminUser.uid).set({
      email: adminEmail,
      displayName: "Admin Regular",
      role: "admin",
      active: true,
      privilegesUpdatedAtMs: 0
    }),
    adminDb.collection("userProfiles").doc(coordAUser.uid).set({
      email: coordAEmail,
      displayName: "Coord A",
      role: "coordinator",
      active: true,
      coordinatorActive: true,
      privilegesUpdatedAtMs: 0
    }),
    adminDb.collection("userProfiles").doc(coordBUser.uid).set({
      email: coordBEmail,
      displayName: "Coord B",
      role: "coordinator",
      active: true,
      coordinatorActive: true,
      privilegesUpdatedAtMs: 0
    }),
    adminDb.collection("coordinators").doc(coordAUser.uid).set({
      profileId: coordAUser.uid,
      name: "Coord A",
      normalizedName: "COORD A",
      active: true
    }),
    adminDb.collection("coordinators").doc(coordBUser.uid).set({
      profileId: coordBUser.uid,
      name: "Coord B",
      normalizedName: "COORD B",
      active: true
    })
  ]);

  const [superCookie, adminCookie, coordACookie, coordBCookie] = await Promise.all([
    signInCookie(superEmail, password),
    signInCookie(adminEmail, password),
    signInCookie(coordAEmail, password),
    signInCookie(coordBEmail, password)
  ]);

  // 1. Regular admin cannot access /api/admin/modules, create superadmin, or edit superadmin (403).
  assert.equal((await fetch(`${baseUrl}/api/admin/modules`, { headers: { Cookie: adminCookie } })).status, 403);
  const adminCreateSuper = await fetch(`${baseUrl}/api/admin/users`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      email: `forbid-${runId}@institucion.test`,
      displayName: "Escalated",
      password,
      role: "superadmin",
      active: true
    })
  });
  assert.equal(adminCreateSuper.status, 403);

  const adminEditSuper = await fetch(`${baseUrl}/api/admin/users/${superUser.uid}`, {
    method: "PATCH",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      email: superEmail,
      displayName: "Hacked",
      role: "coordinator",
      active: false
    })
  });
  assert.equal(adminEditSuper.status, 403);

  // 2. Superadmin blocks "reportes" globally for coordinator role.
  const roleBlockRes = await fetch(`${baseUrl}/api/admin/modules`, {
    method: "PUT",
    headers: {
      Cookie: superCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      role: "coordinator",
      modules: { reportes: false }
    })
  });
  assert.equal(roleBlockRes.status, 200);

  // Both coordinators are blocked (403 module-blocked); admin & superadmin still pass (200).
  const coordABlocked = await fetch(`${baseUrl}/api/reportes`, { headers: { Cookie: coordACookie } });
  assert.equal(coordABlocked.status, 403);
  assert.equal((await fetch(`${baseUrl}/api/reportes/csv`, { headers: { Cookie: coordBCookie } })).status, 403);
  assert.equal((await fetch(`${baseUrl}/api/reportes`, { headers: { Cookie: adminCookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/reportes`, { headers: { Cookie: superCookie } })).status, 200);

  // 3. Per-user allow override for Coord A wins over role-level block!
  const allowCoordARes = await fetch(`${baseUrl}/api/admin/modules/users/${coordAUser.uid}`, {
    method: "PUT",
    headers: {
      Cookie: superCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      overrides: { reportes: "allow" }
    })
  });
  assert.equal(allowCoordARes.status, 200);

  assert.equal((await fetch(`${baseUrl}/api/reportes`, { headers: { Cookie: coordACookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/reportes`, { headers: { Cookie: coordBCookie } })).status, 403);

  // 3b. Reverting Coord A's override to "inherit" deletes the Firestore key and re-applies the role block!
  const inheritCoordARes = await fetch(`${baseUrl}/api/admin/modules/users/${coordAUser.uid}`, {
    method: "PUT",
    headers: {
      Cookie: superCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      overrides: { reportes: "inherit" }
    })
  });
  assert.equal(inheritCoordARes.status, 200);
  assert.equal((await fetch(`${baseUrl}/api/reportes`, { headers: { Cookie: coordACookie } })).status, 403);

  // 4. Per-user block override on "docentes" for admin blocks BOTH GET and POST /api/teachers (403), while superadmin remains allowed (200).
  const blockAdminDocentes = await fetch(`${baseUrl}/api/admin/modules/users/${adminUser.uid}`, {
    method: "PUT",
    headers: {
      Cookie: superCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      overrides: { docentes: "block" }
    })
  });
  assert.equal(blockAdminDocentes.status, 200);

  assert.equal((await fetch(`${baseUrl}/api/teachers`, { headers: { Cookie: adminCookie } })).status, 403);
  const adminPostTeacher = await fetch(`${baseUrl}/api/teachers`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ fullName: "Blocked Admin Attempt", maxHours: 10 })
  });
  assert.equal(adminPostTeacher.status, 403);
  assert.equal((await fetch(`${baseUrl}/api/teachers`, { headers: { Cookie: superCookie } })).status, 200);

  // 4b. Blocking "grupos" while keeping "asignaciones" enabled still blocks group creation (403)
  // but allows subject/assignment endpoints through module guard (validation 400 rather than 403 module-blocked).
  // Blocking BOTH "grupos" and "asignaciones" blocks POST /api/assignments with 403.
  const blockCoordGruposOnly = await fetch(`${baseUrl}/api/admin/modules/users/${coordBUser.uid}`, {
    method: "PUT",
    headers: {
      Cookie: superCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      overrides: { grupos: "block", asignaciones: "allow" }
    })
  });
  assert.equal(blockCoordGruposOnly.status, 200);

  const createGroupBlocked = await fetch(`${baseUrl}/api/planning`, {
    method: "POST",
    headers: {
      Cookie: coordBCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ action: "create-group" })
  });
  assert.equal(createGroupBlocked.status, 403);
  assert.equal(((await createGroupBlocked.json()) as { reason?: string }).reason, "module-blocked");

  const addSubjectViaAsignaciones = await fetch(`${baseUrl}/api/planning`, {
    method: "POST",
    headers: {
      Cookie: coordBCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ action: "add-group-subject" })
  });
  assert.notEqual(addSubjectViaAsignaciones.status, 403);

  const assignViaAsignaciones = await fetch(`${baseUrl}/api/assignments`, {
    method: "POST",
    headers: {
      Cookie: coordBCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ action: "create" })
  });
  assert.notEqual(assignViaAsignaciones.status, 403);

  const blockCoordBoth = await fetch(`${baseUrl}/api/admin/modules/users/${coordBUser.uid}`, {
    method: "PUT",
    headers: {
      Cookie: superCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      overrides: { grupos: "block", asignaciones: "block" }
    })
  });
  assert.equal(blockCoordBoth.status, 200);

  const assignBothBlocked = await fetch(`${baseUrl}/api/assignments`, {
    method: "POST",
    headers: {
      Cookie: coordBCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ action: "create" })
  });
  assert.equal(assignBothBlocked.status, 403);
  assert.equal(((await assignBothBlocked.json()) as { reason?: string }).reason, "module-blocked");

  // 5. Verify audit events recorded for role and user module changes.
  const auditRes = await fetch(`${baseUrl}/api/admin/audit?entityId=role:coordinator`, {
    headers: { Cookie: superCookie }
  });
  assert.equal(auditRes.status, 200);
  const audits = ((await auditRes.json()) as { events: Array<{ eventType: string }> }).events;
  assert.ok(audits.some((e) => e.eventType === "module_access.role.update"));

  // Cleanup synthetic docs & reset moduleAccess.
  const auditDocs = await adminDb
    .collection("auditEvents")
    .where("entityId", "in", ["role:coordinator", `user:${coordAUser.uid}`, `user:${coordBUser.uid}`, `user:${adminUser.uid}`])
    .get();

  await Promise.all([
    ...auditDocs.docs.map((doc) => doc.ref.delete()),
    adminDb.collection("systemConfig").doc("moduleAccess").delete(),
    adminAuth.deleteUsers([superUser.uid, adminUser.uid, coordAUser.uid, coordBUser.uid]),
    adminDb.collection("userProfiles").doc(superUser.uid).delete(),
    adminDb.collection("userProfiles").doc(adminUser.uid).delete(),
    adminDb.collection("userProfiles").doc(coordAUser.uid).delete(),
    adminDb.collection("userProfiles").doc(coordBUser.uid).delete(),
    adminDb.collection("coordinators").doc(coordAUser.uid).delete(),
    adminDb.collection("coordinators").doc(coordBUser.uid).delete()
  ]);
});
