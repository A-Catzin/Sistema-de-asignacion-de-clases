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
const bootstrapToken = process.env.BOOTSTRAP_ADMIN_TOKEN ?? "local-test-bootstrap-token-32chars";

if (!/^(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}$/.test(authEmulatorHost)) {
  throw new Error("FIREBASE_AUTH_EMULATOR_HOST must be loopback.");
}
if (!/^(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}$/.test(firestoreEmulatorHost)) {
  throw new Error("FIRESTORE_EMULATOR_HOST must be loopback.");
}

const app = getApps().length > 0 ? getApps()[0] : initializeApp({ projectId });
const adminAuth = getAuth(app);
const adminDb = getFirestore(app);

async function signInAndCreateCookie(email: string, password: string): Promise<string> {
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

test("T23: controlled initial admin bootstrap, non-repeatability under race, no escalation, and clean coordinator activation", async () => {
  const runId = randomUUID().slice(0, 8);
  const password = "TempPassword123!";
  const adminEmail = `boot-admin-${runId}@institucion.test`;
  const rivalEmail = `boot-rival-${runId}@institucion.test`;
  const coordEmail = `boot-coord-${runId}@institucion.test`;

  // Ensure clean bootstrap lock state in isolated emulator before test.
  await adminDb.collection("systemBootstrap").doc("initialAdmin").delete();

  // 1. CSRF missing -> 403; wrong bootstrap token -> 403.
  const noCsrf = await fetch(`${baseUrl}/api/admin/bootstrap`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Bootstrap-Token": bootstrapToken
    },
    body: JSON.stringify({ email: adminEmail, password, displayName: "Admin Inicial" })
  });
  assert.equal(noCsrf.status, 403);

  const wrongToken = await fetch(`${baseUrl}/api/admin/bootstrap`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      "X-Bootstrap-Token": "wrong-token-value-123456",
      Origin: baseUrl
    },
    body: JSON.stringify({ email: adminEmail, password, displayName: "Admin Inicial" })
  });
  assert.equal(wrongToken.status, 403);

  // 2. Concurrent bootstrap race: exactly ONE succeeds (201) and the competing request fails (409).
  const bootCorr = `corr-boot-${runId}`;
  const [bootA, bootB] = await Promise.all([
    fetch(`${baseUrl}/api/admin/bootstrap`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
        "X-Bootstrap-Token": bootstrapToken,
        "X-Correlation-Id": bootCorr,
        Origin: baseUrl
      },
      body: JSON.stringify({ email: adminEmail, password, displayName: "Admin Inicial" })
    }),
    fetch(`${baseUrl}/api/admin/bootstrap`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest",
        "X-Bootstrap-Token": bootstrapToken,
        Origin: baseUrl
      },
      body: JSON.stringify({ email: rivalEmail, password, displayName: "Rival Admin" })
    })
  ]);

  const statuses = [bootA.status, bootB.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [201, 409]);

  const winnerRes = bootA.status === 201 ? bootA : bootB;
  const winnerPayload = (await winnerRes.json()) as {
    ok: true;
    user: { uid: string; email: string; role: string; active: boolean };
  };
  assert.equal(winnerPayload.user.role, "superadmin");
  assert.equal(winnerPayload.user.active, true);

  // 3. Subsequent repeat attempt with valid token is always rejected (409) — cannot escalate privileges.
  const repeatBoot = await fetch(`${baseUrl}/api/admin/bootstrap`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      "X-Bootstrap-Token": bootstrapToken,
      Origin: baseUrl
    },
    body: JSON.stringify({ email: `repeat-${runId}@institucion.test`, password, displayName: "Repeat" })
  });
  assert.equal(repeatBoot.status, 409);

  // 4. Bootstrapped admin logs in, provisions a new coordinator, and verifies audit log has zero passwords.
  const adminCookie = await signInAndCreateCookie(winnerPayload.user.email, password);
  const coordRes = await fetch(`${baseUrl}/api/admin/users`, {
    method: "POST",
    headers: {
      Cookie: adminCookie,
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({
      email: coordEmail,
      password,
      displayName: "Coordinador Nuevo",
      role: "coordinator",
      active: true
    })
  });
  assert.equal(coordRes.status, 201);
  const coordUser = ((await coordRes.json()) as { user: { uid: string } }).user;

  // Coordinator can authenticate cleanly with provisioned role.
  const coordCookie = await signInAndCreateCookie(coordEmail, password);
  const coordDeniedAdmin = await fetch(`${baseUrl}/api/admin/users`, {
    headers: { Cookie: coordCookie }
  });
  assert.equal(coordDeniedAdmin.status, 403);

  const auditRes = await fetch(`${baseUrl}/api/admin/audit?entityId=${winnerPayload.user.uid}`, {
    headers: { Cookie: adminCookie }
  });
  assert.equal(auditRes.status, 200);
  const auditRaw = await auditRes.text();
  assert.equal(auditRaw.includes(password), false);
  const auditData = JSON.parse(auditRaw) as { events: Array<{ eventType: string }> };
  assert.ok(auditData.events.some((event) => event.eventType === "user.bootstrap"));

  // Cleanup synthetic docs & users.
  const auditDocs = await adminDb
    .collection("auditEvents")
    .where("entityId", "in", [winnerPayload.user.uid, coordUser.uid])
    .get();

  await Promise.all([
    ...auditDocs.docs.map((doc) => doc.ref.delete()),
    adminAuth.deleteUsers([winnerPayload.user.uid, coordUser.uid]),
    adminDb.collection("userProfiles").doc(winnerPayload.user.uid).delete(),
    adminDb.collection("userProfiles").doc(coordUser.uid).delete(),
    adminDb.collection("coordinators").doc(coordUser.uid).delete(),
    adminDb.collection("systemBootstrap").doc("initialAdmin").delete()
  ]);
});
