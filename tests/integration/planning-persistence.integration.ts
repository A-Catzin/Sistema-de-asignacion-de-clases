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
    db.collection("careers").doc(id).set({ id, name: "Career fixture", active: true }),
    db.collection("subjects").doc(id).set({ id, careerId: id, code: "ISC06", name: "Subject fixture", active: true }),
    db.collection("classrooms").doc(id).set({ id, name: "Room fixture", active: true })
  ]);
  const draft = { action: "create-group", name: "Group fixture", cycleId: cycle.id, careerId: id,
    quarter: 1, modality: "escolarizado", shift: "matutino", classroomId: id,
    subjects: [{ subjectId: id, plannedHoursHundredths: 150 }] };
  const draftCycle = await (await call({ ...cycleInput, code: `draft-${id}`, status: "draft" }, admin.cookie)).json();
  assert.equal(draftCycle.cycle.active, false);
  assert.equal((await call({ ...draft, cycleId: draftCycle.cycle.id }, coordinator.cookie)).status, 409);
  assert.equal((await call(draft, outsider.cookie)).status, 403);
  const foreign = db.collection("subjects").doc();
  await foreign.set({ id: foreign.id, careerId: `other-${id}`, code: "OTHER", name: "Foreign subject", active: true });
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
  const edit = (changes: object, cookie: string) => call({ action: "update-group", groupId: group.id, changes }, cookie);
  const storedGroup = db.collection("groups").doc(group.id);
  const previous = (await storedGroup.get()).data();
  const beforeEdits = (await auditQuery.get()).size;
  assert.equal((await edit({ name: "Forbidden rename" }, coordinator.cookie)).status, 403);
  assert.equal((await edit({ cycleId: draftCycle.cycle.id }, admin.cookie)).status, 409);
  assert.equal((await edit({ classroomId: "missing" }, admin.cookie)).status, 400);
  assert.equal((await edit({ status: "final" }, admin.cookie)).status, 400);
  assert.deepEqual((await storedGroup.get()).data(), previous);
  assert.equal((await auditQuery.get()).size, beforeEdits);
  // Simulate the previous cycle having ended; the group may be moved to the current active cycle.
  await storedGroup.update({ cycleId: draftCycle.cycle.id });
  assert.equal((await edit({ name: "Renamed fixture", cycleId: cycle.id }, admin.cookie)).status, 200);
  assert.equal((await storedGroup.get()).data()?.cycleId, cycle.id);
  const editEvents = (await auditQuery.get()).docs.map(doc => doc.data()).filter(row => row.eventType === "group.update");
  assert.equal(editEvents.length, 1);
  assert.equal(editEvents[0].before.name, draft.name);
  assert.equal(editEvents[0].after.name, "Renamed fixture");
  const auditBeforeRejection = (await auditQuery.get()).size;
  assert.equal((await move("final", coordinator.cookie)).status, 403);
  assert.equal((await move("final", admin.cookie)).status, 409);
  assert.equal((await db.collection("groups").doc(group.id).get()).data()?.status, "review");
  assert.equal((await auditQuery.get()).size, auditBeforeRejection);

  for (const [status, assignedHoursHundredths] of [["active", 150], ["cancelled", 500]] as const) {
    await db.collection("assignments").doc().set({ groupId: group.id, groupSubjectId: details.subjects[0].id,
      status, assignedHoursHundredths });
  }
  const subjectTarget = { groupId: group.id, subjectId: id };
  const hours = (plannedHoursHundredths: number, cookie: string) =>
    call({ action: "adjust-subject-hours", ...subjectTarget, plannedHoursHundredths }, cookie);
  const profile = (requiredProfileCode: string | null, cookie: string) =>
    call({ action: "set-subject-profile", ...subjectTarget, requiredProfileCode }, cookie);
  const subjectRef = db.collection("groupSubjects").doc(details.subjects[0].id);
  const subjectAudit = db.collection("auditEvents").where("entityId", "==", subjectRef.id);
  const profileCode = "TEST_" + id.replaceAll("-", "").toUpperCase();
  await db.collection("teacherProfiles").doc(profileCode).set({ code: profileCode, name: "Profile fixture", active: true });
  assert.equal((await hours(100, outsider.cookie)).status, 403);
  assert.equal((await profile(profileCode, coordinator.cookie)).status, 403);
  assert.equal((await profile("NOT_IN_CATALOG", admin.cookie)).status, 400);
  assert.equal((await subjectAudit.get()).size, 0);
  assert.equal((await hours(100, coordinator.cookie)).status, 200);
  assert.equal((await subjectRef.get()).data()?.plannedHoursHundredths, 100);
  assert.equal((await move("final", admin.cookie)).status, 409);
  assert.equal((await profile(profileCode.toLowerCase(), admin.cookie)).status, 200);
  assert.equal((await subjectRef.get()).data()?.requiredProfileCode, profileCode);
  assert.equal((await profile(null, admin.cookie)).status, 200);
  assert.equal((await subjectRef.get()).data()?.requiredProfileCode, null);
  assert.equal((await hours(150, coordinator.cookie)).status, 200);
  const changes = (await subjectAudit.get()).docs.map(doc => doc.data());
  assert.equal(changes.length, 4);
  assert.ok(changes.some(row => row.actorUid === coordinator.uid && row.before.plannedHoursHundredths === 150
    && row.after.plannedHoursHundredths === 100 && row.eventType === "group_subject.upsert"));
  const close = await Promise.all([move("final", admin.cookie), move("final", admin.cookie)]);
  assert.deepEqual(close.map((response) => response.status).sort(), [200, 409]);
  assert.equal((await db.collection("groups").doc(group.id).get()).data()?.status, "final");
  assert.equal((await hours(101, admin.cookie)).status, 403);
  assert.equal((await profile(profileCode, admin.cookie)).status, 403);
  assert.equal((await edit({ name: "Closed rename" }, admin.cookie)).status, 409);
  assert.equal((await subjectAudit.get()).size, 4);
  assert.equal((await subjectRef.get()).data()?.plannedHoursHundredths, 150);
  const audit = await auditQuery.get();
  const finalEvents = audit.docs.map((doc) => doc.data()).filter((entry) => entry.after?.status === "final");
  assert.equal(finalEvents.length, 1);
  assert.equal(finalEvents[0].actorUid, admin.uid);
  assert.equal(finalEvents[0].before.status, "review");
  assert.equal((await move("review", admin.cookie)).status, 409);
});

test("T15 rejects protected field changes and serializes an hour reduction with group finalization", async () => {
  const careerId = randomUUID();
  const [admin, coordinator] = await Promise.all([actor("admin"), actor("coordinator", careerId)]);
  const groupId = randomUUID(), subjectId = randomUUID();
  const groupRef = db.collection("groups").doc(groupId);
  const subjectRef = db.collection("groupSubjects").doc(`${groupId}__${subjectId}`);
  await groupRef.set({ id: groupId, careerId, cycleId: "fixture-cycle", name: "Race fixture", quarter: 1,
    classroomId: "fixture-classroom", modality: "escolarizado", shift: "matutino", status: "review" });
  await subjectRef.set({ id: subjectRef.id, groupId, subjectId, subjectCode: "RACE", status: "active", plannedHoursHundredths: 150 });
  await db.collection("assignments").doc().set({ groupId, groupSubjectId: subjectRef.id, status: "active", assignedHoursHundredths: 150 });
  const audits = db.collection("auditEvents").where("entityId", "in", [groupId, subjectRef.id]);
  const before = (await subjectRef.get()).data();
  for (const extra of [{ requiredProfileCode: "SECRET" }, { status: "inactive" }, { groupId: "other" }, { careerId: "other" }]) {
    const body = { action: "adjust-subject-hours", groupId, subjectId, plannedHoursHundredths: 100, ...extra };
    const response = await call(body, coordinator.cookie);
    // Replacing the target group can only select a missing target, never mutate the original.
    assert.ok([400, 404].includes(response.status));
    assert.deepEqual((await subjectRef.get()).data(), before);
    assert.equal((await audits.get()).size, 0);
  }
  const responses = await Promise.all([
    call({ action: "transition-group", groupId, nextStatus: "final" }, admin.cookie),
    call({ action: "adjust-subject-hours", groupId, subjectId, plannedHoursHundredths: 100 }, coordinator.cookie)
  ]);
  const statuses = responses.map(r => r.status);
  const group = (await groupRef.get()).data();
  const subject = (await subjectRef.get()).data();
  assert.ok((statuses[0] === 200 && statuses[1] === 403) || (statuses[0] === 409 && statuses[1] === 200), JSON.stringify(statuses));
  assert.ok(group?.status !== "final" || subject?.plannedHoursHundredths === 150);
  assert.equal((await audits.get()).size, 1);
  assert.deepEqual([group?.status, subject?.plannedHoursHundredths],
    statuses[0] === 200 ? ["final", 150] : ["review", 100]);
});

test("AC26 deletes only unprotected groups and preserves scoped, read-only assignment history", async () => {
  const groupId = randomUUID(), careerId = randomUUID(), cohortId = randomUUID();
  const [admin, coordinator, outsider] = await Promise.all([actor("admin"), actor("coordinator", careerId), actor("coordinator", randomUUID())]);
  const group = db.collection("groups").doc(groupId);
  const archive = db.collection("deletedGroupHistory").doc(groupId);
  const subject = db.collection("groupSubjects").doc(groupId + "__subject");
  const teacher = db.collection("teachers").doc();
  const cohort = db.collection("cohorts").doc(cohortId);
  const rows = ["active", "cancelled"].map(() => db.collection("assignments").doc());
  await Promise.all([
    group.set({ id: groupId, careerId, name: "Group fixture", cohortGroupId: cohortId, cycleId: "fixture-cycle",
      modality: "escolarizado", shift: "matutino", quarter: 1, classroomId: null, status: "review" }),
    subject.set({ groupId, subjectId: "subject", subjectCode: "ISC06", status: "active" }),
    teacher.set({ name: "Teacher fixture" }), cohort.set({ status: "active" }),
    ...rows.map((ref, i) => ref.set({ groupId, groupSubjectId: subject.id, teacherId: teacher.id,
      assignedHoursHundredths: 150 + i, status: i ? "cancelled" : "active" }))
  ]);
  const remove = (cookie: string) => call({ action: "delete-group", groupId }, cookie);
  const read = (cookie?: string) => fetch(base + "/api/planning/history/" + groupId, { headers: cookie ? { Cookie: cookie } : {} });
  const audits = db.collection("auditEvents").where("entityId", "==", groupId);
  assert.equal((await remove(coordinator.cookie)).status, 403);
  assert.equal((await remove(admin.cookie)).status, 409);
  assert.equal((await group.get()).exists, true);
  assert.equal((await rows[0].get()).data()?.status, "active");
  assert.equal((await archive.get()).exists, false);
  assert.equal((await audits.get()).size, 0);
  await cohort.delete();
  assert.equal((await remove(admin.cookie)).status, 409);
  assert.equal((await group.get()).exists, true);
  assert.equal((await audits.get()).size, 0);
  await cohort.set({ status: "archived" });
  const results = await Promise.all([remove(admin.cookie), remove(admin.cookie)]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 404]);
  assert.equal((await group.get()).exists, false);
  assert.equal((await subject.get()).data()?.status, "inactive");
  assert.deepEqual(await Promise.all(rows.map(async r => (await r.get()).data()?.status)), ["cancelled", "cancelled"]);
  assert.equal((await audits.get()).size, 1);
  assert.equal((await audits.get()).docs[0].data().actorUid, admin.uid);
  assert.equal((await read()).status, 401);
  assert.equal((await read(outsider.cookie)).status, 403);
  assert.equal((await read(admin.cookie)).status, 200);
  for (const method of ["PATCH", "DELETE", "POST", "PUT"]) {
    const denied = await fetch(base + "/api/planning/history/" + groupId, { method, headers: { Cookie: admin.cookie } });
    assert.equal(denied.status, 405);
  }
  await teacher.update({ name: "Renamed teacher" });
  const response = await read(coordinator.cookie);
  assert.equal(response.status, 200);
  const history = await response.json();
  assert.equal(history.group.name, "Group fixture");
  assert.deepEqual(history.assignments.sort((a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id))
    .map((row: Record<string, unknown>) => [row.id, row.status, row.teacherName, row.subjectCode, row.assignedHoursHundredths]),
    rows.map((r, i) => [r.id, i ? "cancelled" : "active", "Teacher fixture", "ISC06", 150 + i])
      .sort((a,b) => String(a[0]).localeCompare(String(b[0]))));
  assert.equal((await call({ action: "adjust-subject-hours", groupId, subjectId: "subject", plannedHoursHundredths: 10 }, admin.cookie)).status, 404);
  assert.equal((await (await read(coordinator.cookie)).json()).assignments.length, 2);
});

test("T15 adds and retires subjects only in authorized open groups, preserving cancelled history", async () => {
  const groupId = randomUUID(), careerId = randomUUID(), subjectId = randomUUID();
  const [admin, coordinator, outsider] = await Promise.all([actor("admin"), actor("coordinator", careerId), actor("coordinator", randomUUID())]);
  const ref = db.collection("groups").doc(groupId);
  await ref.set({ id: groupId, careerId, cycleId: "fixture", name: "Open group", quarter: 2, classroomId: null,
    modality: "sabatino", shift: "matutino", status: "draft" });
  const catalog = db.collection("subjects").doc(subjectId);
  await catalog.set({ id: subjectId, name: "Subject fixture", code: "S24", careerId: "foreign", active: true });
  const member = db.collection("groupSubjects").doc(groupId + "__" + subjectId);
  const audit = db.collection("auditEvents").where("entityId", "==", member.id);
  const add = (cookie: string) => call({ action: "add-group-subject", groupId, subjectId, plannedHoursHundredths: 225 }, cookie);
  const remove = (cookie: string) => call({ action: "remove-group-subject", groupId, subjectId }, cookie);
  assert.equal((await add(outsider.cookie)).status, 403);
  assert.equal((await add(coordinator.cookie)).status, 400);
  await catalog.update({ careerId });
  const pair = await Promise.all([add(coordinator.cookie), add(coordinator.cookie)]);
  assert.deepEqual(pair.map(r => r.status).sort(), [201, 409]);
  assert.equal((await member.get()).data()?.subjectCode, "S24");
  assert.equal((await member.get()).data()?.plannedHoursHundredths, 225);
  assert.equal((await remove(coordinator.cookie)).status, 403);
  const assignment = db.collection("assignments").doc();
  await assignment.set({ groupId, groupSubjectId: member.id, status: "active", assignedHoursHundredths: 100 });
  assert.equal((await remove(admin.cookie)).status, 409);
  assert.equal((await member.get()).data()?.status, "active");
  assert.equal((await audit.get()).size, 1);
  const profile = "PROFILE_" + subjectId.replaceAll("-", "").toUpperCase();
  await db.collection("teacherProfiles").doc(profile).set({ code: profile, name: profile, active: true });
  assert.equal((await call({ action: "set-subject-profile", groupId, subjectId, requiredProfileCode: profile }, admin.cookie)).status, 200);
  await assignment.update({ status: "cancelled" });
  assert.equal((await remove(admin.cookie)).status, 200);
  assert.equal((await member.get()).data()?.status, "inactive");
  assert.equal((await assignment.get()).data()?.status, "cancelled");
  const reactivated = await add(coordinator.cookie);
  assert.equal(reactivated.status, 201);
  assert.equal((await member.get()).get("requiredProfileCode"), profile);
  assert.equal((await reactivated.json()).subject.requiredProfileCode, profile);
  assert.equal((await audit.get()).size, 4);
  await ref.update({ status: "final" });
  assert.equal((await remove(admin.cookie)).status, 403);
  assert.equal((await add(admin.cookie)).status, 403);
  assert.equal((await audit.get()).size, 4);
});

test("T15 serializes changes to the subject set with capacity and finalization", async () => {
  const careerId = randomUUID();
  const [admin, coordinator] = await Promise.all([actor("admin"), actor("coordinator", careerId)]);
  const subjectIds = [randomUUID(), randomUUID()];
  const groups = [db.collection("groups").doc(), db.collection("groups").doc()];
  const batch = db.batch();
  for (const id of subjectIds) batch.set(db.collection("subjects").doc(id), { id, name: id, code: "X", careerId, active: true });
  for (const [i, group] of groups.entries()) {
    batch.set(group, { id: group.id, careerId, name: "Membership fixture", cycleId: "fixture", quarter: 1,
      modality: "virtual_modular", shift: "matutino", classroomId: null, status: i ? "review" : "draft" });
    for (let n = 0; n < (i ? 1 : 49); n++) {
      const ref = db.collection("groupSubjects").doc(group.id + "__seed" + n);
      batch.set(ref, { id: ref.id, groupId: group.id, subjectId: "seed" + n, subjectCode: "SEED", status: "active", plannedHoursHundredths: 100 });
      if (i) batch.set(db.collection("assignments").doc(), { groupId: group.id, groupSubjectId: ref.id, status: "active", assignedHoursHundredths: 100 });
    }
  }
  await batch.commit();
  const add = (groupId: string, subjectId: string) => call({ action: "add-group-subject", groupId, subjectId, plannedHoursHundredths: 100 }, coordinator.cookie);
  const cap = await Promise.all(subjectIds.map(id => add(groups[0].id, id)));
  assert.deepEqual(cap.map(r => r.status).sort(), [201, 409]);
  assert.equal((await db.collection("groupSubjects").where("groupId", "==", groups[0].id).get()).size, 50);
  const [added, closed] = await Promise.all([add(groups[1].id, subjectIds[0]),
    call({ action: "transition-group", groupId: groups[1].id, nextStatus: "final" }, admin.cookie)]);
  const finalized = (await groups[1].get()).get("status") === "final";
  assert.deepEqual([added.status, closed.status], finalized ? [403, 200] : [201, 409]);
  assert.equal((await db.collection("groupSubjects").doc(groups[1].id + "__" + subjectIds[0]).get()).exists, !finalized);
});
