import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const base = "http://127.0.0.1:3100";
const loopback = /^127\.0\.0\.1:[1-9]\d{0,4}$/;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
if (!loopback.test(authHost) || !loopback.test(firestoreHost)) throw new Error("Loopback emulators are required.");
process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
process.env.FIRESTORE_EMULATOR_HOST = firestoreHost;
const app = initializeApp({ projectId: "demo-sistema-asignacion" });
const db = getFirestore(app);

async function call(body: object, cookie?: string, csrf = true) {
  return fetch(`${base}/api/planning`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}),
      ...(csrf ? { Origin: base, "X-Requested-With": "XMLHttpRequest" } : {})
    },
    body: JSON.stringify(body)
  });
}

async function actor(role: "admin" | "coordinator", careerId?: string) {
  const email = `${role}-${randomUUID()}@planning.test`;
  const password = "Fixture-password-123!";
  const { uid } = await getAuth(app).createUser({ email, password });
  await db.collection("userProfiles").doc(uid).set({ email, displayName: role, role, active: true, privilegesUpdatedAtMs: 0 });
  if (role === "coordinator") {
    await db.collection("coordinators").doc(uid).set({ profileId: uid, name: email, active: true });
    await db.collection("coordinatorCareers").doc(`${uid}__${careerId}`).set({ coordinatorId: uid, careerId });
  }
  const token = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-local-api-key`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true })
  });
  assert.equal(token.status, 200);
  const session = await fetch(`${base}/api/auth/session`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: base, "X-Requested-With": "XMLHttpRequest" },
    body: JSON.stringify({ idToken: (await token.json()).idToken })
  });
  assert.equal(session.status, 200);
  const cookie = session.headers.getSetCookie().find((value) => value.startsWith("__session="));
  assert.ok(cookie);
  return { uid, cookie: cookie.split(";")[0] };
}

test("T15 persists an authorized plan and gates the audited final transition on active hours", async (t) => {
  const id = randomUUID();
  const cycleInput = { action: "create-cycle", code: id, name: "Cycle fixture", status: "active",
    module1Dates: ["2027-01-16", "2027-01-09", "2027-01-16"], module2Dates: ["2027-01-30"] };
  assert.equal((await call(cycleInput)).status, 401);
  const [admin, coordinator, outsider] = await Promise.all([actor("admin"), actor("coordinator", id), actor("coordinator", `other-${id}`)]);
  assert.equal((await call(cycleInput, admin.cookie, false)).status, 403);
  assert.equal((await call(cycleInput, coordinator.cookie)).status, 403);
  assert.equal((await call({ ...cycleInput, module2Dates: ["2027-01-16"] }, admin.cookie)).status, 400);
  const contenders = await Promise.all([call(cycleInput, admin.cookie),
    call({ ...cycleInput, code: `second-${id}` }, admin.cookie)]);
  assert.deepEqual(contenders.map((response) => response.status).sort(), [201, 409]);
  const { cycle } = await contenders.find((response) => response.status === 201)!.json();
  t.after(() => db.runTransaction(async (tx) => {
    const lock = db.collection("systemLocks").doc("activeAcademicCycle");
    if ((await tx.get(lock)).data()?.cycleId === cycle.id) tx.delete(lock);
    tx.delete(db.collection("academicCycles").doc(cycle.id));
    tx.delete(db.collection("academicCycleCodes").doc(cycle.code));
  }));
  assert.deepEqual(cycle.module1Dates, ["2027-01-09", "2027-01-16"]);
  assert.equal((await db.collection("academicCycles").doc(cycle.id).get()).data()?.active, true);
  assert.equal((await call({ ...cycleInput, code: cycle.code.toLowerCase(), status: "draft" }, admin.cookie)).status, 409);

  await Promise.all([
    db.collection("careers").doc(id).set({ active: true }),
    db.collection("subjects").doc(id).set({ careerId: id, code: "ISC06", name: "Subject fixture", active: true }),
    db.collection("classrooms").doc(id).set({ active: true })
  ]);
  const draft = { action: "create-group", name: "Group fixture", cycleId: cycle.id, careerId: id,
    quarter: 1, modality: "escolarizado", shift: "matutino", classroomId: id,
    subjects: [{ subjectId: id, plannedHoursHundredths: 150 }] };
  const draftCycle = await (await call({ ...cycleInput, code: `draft-${id}`, status: "draft" }, admin.cookie)).json();
  assert.equal(draftCycle.cycle.active, false);
  assert.equal((await call({ ...draft, cycleId: draftCycle.cycle.id }, coordinator.cookie)).status, 409);
  assert.equal((await call(draft, outsider.cookie)).status, 403);
  const foreign = db.collection("subjects").doc();
  await foreign.set({ careerId: `other-${id}`, code: "OTHER", name: "Foreign subject", active: true });
  assert.equal((await call({ ...draft, subjects: [{ subjectId: foreign.id, plannedHoursHundredths: 150 }] }, coordinator.cookie)).status, 400);
  const create = await call(draft, coordinator.cookie);
  assert.equal(create.status, 201);
  const { group } = await create.json();
  const url = `${base}/api/planning?groupId=${group.id}`;
  assert.equal((await fetch(url, { headers: { Cookie: outsider.cookie } })).status, 403);
  const details = await (await fetch(url, { headers: { Cookie: coordinator.cookie } })).json();
  assert.equal(details.subjects[0].subjectCode, "ISC06");
  const move = (nextStatus: string, cookie: string) =>
    call({ action: "transition-group", groupId: group.id, nextStatus }, cookie);
  assert.equal((await move("review", coordinator.cookie)).status, 200);
  const auditQuery = db.collection("auditEvents").where("entityId", "==", group.id);
  const auditBeforeRejection = (await auditQuery.get()).size;
  assert.equal((await move("final", coordinator.cookie)).status, 403);
  assert.equal((await move("final", admin.cookie)).status, 409);
  assert.equal((await db.collection("groups").doc(group.id).get()).data()?.status, "review");
  assert.equal((await auditQuery.get()).size, auditBeforeRejection);

  for (const [status, assignedHoursHundredths] of [["active", 150], ["cancelled", 500]] as const) {
    await db.collection("assignments").doc().set({ groupId: group.id, groupSubjectId: details.subjects[0].id,
      status, assignedHoursHundredths });
  }
  const close = await Promise.all([move("final", admin.cookie), move("final", admin.cookie)]);
  assert.deepEqual(close.map((response) => response.status).sort(), [200, 409]);
  assert.equal((await db.collection("groups").doc(group.id).get()).data()?.status, "final");
  const audit = await auditQuery.get();
  const finalEvents = audit.docs.map((doc) => doc.data()).filter((entry) => entry.after?.status === "final");
  assert.equal(finalEvents.length, 1);
  assert.equal(finalEvents[0].actorUid, admin.uid);
  assert.equal(finalEvents[0].before.status, "review");
  assert.equal((await move("review", admin.cookie)).status, 409);
});
