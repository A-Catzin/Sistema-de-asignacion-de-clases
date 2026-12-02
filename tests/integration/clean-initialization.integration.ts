import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const baseUrl = process.env.BASE_URL ?? "http://127.0.0.1:3100";
const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const firestoreEmulatorHost = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
const projectId = process.env.FIREBASE_PROJECT_ID ?? "demo-sistema-asignacion";
const demoPassword = process.env.LOCAL_DEMO_PASSWORD ?? "DemoLocal123!";

if (!/^(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}$/.test(authEmulatorHost)) {
  throw new Error("FIREBASE_AUTH_EMULATOR_HOST must be loopback.");
}
if (!/^(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}$/.test(firestoreEmulatorHost)) {
  throw new Error("FIRESTORE_EMULATOR_HOST must be loopback.");
}

const app = getApps().length > 0 ? getApps()[0] : initializeApp({ projectId });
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

async function collectionCounts() {
  const names = [
    "careers",
    "subjects",
    "teachers",
    "classrooms",
    "scheduleTemplates",
    "scheduleBlocks",
    "academicCycles",
    "groups",
    "groupSubjects",
    "assignments"
  ] as const;
  const snaps = await Promise.all(names.map((name) => adminDb.collection(name).get()));
  return Object.fromEntries(names.map((name, idx) => [name, snaps[idx].size]));
}

test("T24: idempotent clean initialization with synthetic fixtures, zero duplicates on retry, and end-to-end login", async () => {
  const runSeed = (args: string[]) =>
    execFileSync("node", ["scripts/seed-emulator.ts", ...args], {
      env: {
        ...process.env,
        FIREBASE_PROJECT_ID: projectId,
        FIREBASE_AUTH_EMULATOR_HOST: authEmulatorHost,
        FIRESTORE_EMULATOR_HOST: firestoreEmulatorHost,
        LOCAL_DEMO_PASSWORD: demoPassword
      },
      encoding: "utf8"
    });

  runSeed(["--reset"]);
  const countsAfterRun1 = await collectionCounts();

  // Re-run without reset: idempotency must produce identical counts (zero duplicates).
  runSeed([]);
  const countsAfterRun2 = await collectionCounts();

  assert.deepEqual(countsAfterRun2, countsAfterRun1);
  assert.equal(countsAfterRun1.careers, 3);
  assert.equal(countsAfterRun1.subjects, 14);
  assert.equal(countsAfterRun1.teachers, 5);
  assert.equal(countsAfterRun1.groups, 11);
  assert.equal(countsAfterRun1.assignments, 44);

  // Verify admin and coordinator can log in and query real protected endpoints.
  const adminCookie = await signInCookie("admin@demo.local", demoPassword);
  const coordCookie = await signInCookie("coord.isc@demo.local", demoPassword);

  assert.equal((await fetch(`${baseUrl}/api/academic/careers`, { headers: { Cookie: adminCookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/teachers`, { headers: { Cookie: coordCookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/reportes`, { headers: { Cookie: coordCookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/datos-incompletos`, { headers: { Cookie: coordCookie } })).status, 200);
  assert.equal((await fetch(`${baseUrl}/api/schedules/defined`, { headers: { Cookie: coordCookie } })).status, 200);
});
