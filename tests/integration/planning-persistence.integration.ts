import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const loopback = /^127\.0\.0\.1:[1-9]\d{0,4}$/;
const appHost = process.env.PLANNING_APP_HOST ?? "127.0.0.1:3100";
const base = "http://" + appHost;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
if (![appHost, authHost, firestoreHost].every(host => loopback.test(host))) throw new Error("Loopback app and emulators are required.");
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
  // A group can move to the active cycle only if it does not have assignment history.
  await storedGroup.update({ cycleId: draftCycle.cycle.id });
  const assignmentHistory = db.collection("assignments").doc();
  const historicalRow = { groupId: group.id, cycleId: draftCycle.cycle.id, status: "cancelled" };
  await assignmentHistory.set(historicalRow);
  const rejectedMove = await edit({ cycleId: cycle.id }, admin.cookie);
  assert.equal(rejectedMove.status, 409);
  assert.equal((await rejectedMove.json()).reason, "group-has-assignment-history");
  assert.equal((await storedGroup.get()).get("cycleId"), draftCycle.cycle.id);
  assert.deepEqual((await assignmentHistory.get()).data(), historicalRow);
  assert.equal((await auditQuery.get()).size, beforeEdits);
  await assignmentHistory.delete();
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


test("T16 assigns, edits and cancels with server validation and atomic audit", async () => {
  const id = randomUUID(), other = randomUUID(), secondBlock = randomUUID();
  const [admin, coord, foreign] = await Promise.all([actor("admin"), actor("coordinator", id), actor("coordinator", other)]);
  const fixture = db.batch();
  const put = (collection: string, key: string, data: object) => fixture.set(db.collection(collection).doc(key), data);
  const template = { active: true, modality: "sabatino", shift: "matutino" };
  const slot = { ...template, templateId: id, dayOfWeek: 6, startMinute: 540, endMinute: 600, module: 1, isCustom: false };
  put("groups", id, { id, careerId: id, cycleId: id, status: "draft", name: "Grupo T16", quarter: 1, ...template, classroomId: id });
  put("careers", id, { id, active: true, name: id }); put("subjects", id, { id, careerId: id, active: true, code: "S1", name: id });
  put("groupSubjects", id+"__"+id, { groupId: id, subjectId: id, status: "active", requiredProfileCode: "MATCH" });
  put("academicCycles", id, { id, name: "Ciclo T16", code: id, status: "draft", active: false, module1Dates: ["2027-01-09"], module2Dates: ["2027-01-23"] });
  put("classrooms", id, { id, active:true, name: id }); put("scheduleTemplates", id, template);
  put("scheduleBlocks", id, slot); put("scheduleBlocks", secondBlock, { ...slot, module: 2 });
  for (const tid of [id,other]) {
    put("teachers", tid, { id: tid, active:true, name: tid, maxHoursHundredths: 200 });
    put("coordinatorTeachers", coord.uid+"__"+tid, { coordinatorId: coord.uid, teacherId: tid });
  }
  put("teacherAvailableProfiles", id+"__MATCH", { teacherId: id, profileCode: "MATCH" });
  await fixture.commit();
  const draft = { action: "create", groupId: id, subjectId: id, teacherId:id, scheduleBlockId:id, assignedHoursHundredths:200 };
  const post = (data: object, cookie: string) => fetch(base+"/api/assignments", { method:"POST", headers:{
    Cookie:cookie, Origin:base, "X-Requested-With":"XMLHttpRequest", "Content-Type":"application/json" }, body:JSON.stringify(data) });
  assert.equal((await post(draft, foreign.cookie)).status,403);
  assert.equal((await post({...draft, teacherId:other}, coord.cookie)).status,409);
  const contenders = await Promise.all([post(draft, coord.cookie), post(draft, admin.cookie)]);
  assert.deepEqual(contenders.map(r=>r.status).sort(), [201,409]);
  const { assignment } = await contenders.find(r=>r.status===201)!.json();
  assert.equal(assignment.classroomId,id);
  assert.deepEqual(assignment.moduleDates,["2027-01-09"]);
  const ref = db.collection("assignments").doc(assignment.id);
  const audits = db.collection("auditEvents").where("entityId","==",ref.id);
  const before=(await ref.get()).data();
  const update={...draft,action:"update",assignmentId:ref.id};
  const secondGroup = randomUUID(), otherRoom = randomUUID(), overlap = randomUUID();
  const group = db.collection("groups").doc(secondGroup);
  await Promise.all([
    group.set({ ...((await db.collection("groups").doc(id).get()).data()), id: secondGroup }),
    db.collection("academicCycles").doc(other).set({ id:other, name:"Segundo ciclo", code:other, status:"draft", active:false }),
    db.collection("groupSubjects").doc(secondGroup+"__"+id).set({groupId:secondGroup, subjectId:id, status:"active"}),
    db.collection("classrooms").doc(otherRoom).set({id:otherRoom, name:"Alterna", active:true}),
    db.collection("scheduleBlocks").doc(overlap).set({...slot,startMinute:570,endMinute:630})
  ]);
  const proposal={...draft,groupId:secondGroup,scheduleBlockId:overlap,assignedHoursHundredths:1};
  // Different block IDs in the same cycle: isolate each of the three occupied resources.
  assert.match((await (await post({...proposal,classroomId:otherRoom},admin.cookie)).json()).error,/cruce/);
  assert.match((await (await post({...proposal,teacherId:other},admin.cookie)).json()).error,/cruce/);
  // In another cycle, the same teacher and room can reuse the overlapping block.
  await group.update({ cycleId: other });
  const newCycleResult = await post({ ...proposal, assignedHoursHundredths: 200 }, admin.cookie);
  assert.equal(newCycleResult.status, 201);
  const { assignment: newCycleAssignment } = await newCycleResult.json();
  assert.equal(newCycleAssignment.cycleId, other);
  assert.deepEqual((await ref.get()).data(), before);
  const newCycleRef = db.collection("assignments").doc(newCycleAssignment.id);
  await newCycleRef.delete();
  await group.update({ cycleId: id });
  await db.collection("teacherAvailableProfiles").doc(other+"__MATCH").set({ teacherId:other, profileCode:"MATCH" });
  assert.match((await (await post({...proposal,groupId:id,classroomId:otherRoom,teacherId:other},admin.cookie)).json()).error,/cruce/);
  const distinctModule=await post({...proposal,scheduleBlockId:secondBlock,teacherId:other},admin.cookie);
  assert.equal(distinctModule.status,201);
  const distinctResult = await distinctModule.json();
  assert.equal(distinctResult.warning, undefined);
  const distinctId = distinctResult.assignment.id;
  const datesOverride = { ...proposal, scheduleBlockId: secondBlock, teacherId: other, specialDates: ["2027-01-09"] };
  const warned = await post({ ...datesOverride, action: "update", assignmentId: distinctId }, admin.cookie);
  assert.equal(warned.status, 200);
  assert.match((await warned.json()).warning, /cruce.*módulos/i);
  assert.deepEqual((await db.collection("assignments").doc(distinctId).get()).get("moduleDates"), ["2027-01-09"]);
  assert.equal((await post({action:"cancel",groupId:secondGroup,assignmentId:distinctId},admin.cookie)).status,200);
  const unlinked=await actor("coordinator",id);
  assert.equal((await post({action:"cancel",groupId:id,assignmentId:ref.id},unlinked.cookie)).status,403);
  assert.equal((await post({...update,assignedHoursHundredths:0},admin.cookie)).status,400);

  assert.equal((await post({...update,assignedHoursHundredths:201},coord.cookie)).status,409);
  assert.deepEqual((await ref.get()).data(),before); assert.equal((await audits.get()).size,1);
  await db.collection("teacherAvailableProfiles").doc(other+"__MATCH").set({ teacherId:other, profileCode:"MATCH" });
  assert.equal((await post({...update,teacherId:other,scheduleBlockId:secondBlock,specialDates:["2027-01-30"]},coord.cookie)).status,200);
  assert.deepEqual((await ref.get()).get("moduleDates"),["2027-01-30"]);
  assert.equal((await ref.get()).get("teacherId"),other);
  const cancel = { action:"cancel", groupId:id, assignmentId:ref.id };
  await db.collection("groups").doc(id).update({status:"final"});
  assert.equal((await post(cancel,admin.cookie)).status,403);
  await db.collection("groups").doc(id).update({status:"review"});
  assert.equal((await post(cancel,coord.cookie)).status,200);
  assert.equal((await ref.get()).get("status"),"cancelled");
  assert.equal((await post(cancel,admin.cookie)).status,409);
  assert.equal((await audits.get()).size,3);
  assert.equal((await post({...draft,teacherId:other,scheduleBlockId:secondBlock},coord.cookie)).status,201);
});


test("T16 protects previous teacher scope and serializes contested resources", async () => {
  const id = randomUUID(),
    tid = randomUUID(),
    tid2 = randomUUID();
  const admin = await actor("admin"),
    coord = await actor("coordinator", id),
    outsider = await actor("coordinator", randomUUID());
  const batch = db.batch();
  const put = (c: string, k: string, v: object) => batch.set(db.collection(c).doc(k), v);
  const template = { active: true, modality: "escolarizado", shift: "matutino" };
  put("careers", id, { id, name: "Carrera de prueba", code: id, active: true });
  put("subjects", id, { id, name: "Materia de prueba", careerId: id, active: true, code: "VERIFY" });
  put("academicCycles", id, { id, module1Dates: [], module2Dates: [] });
  put("scheduleTemplates", id, { id, ...template });
  for (const t of [tid, tid2]) put("teachers", t, { id: t, active: true, name: "Synthetic", maxHoursHundredths: 200 });
  put("coordinatorTeachers", `${coord.uid}__${tid2}`, { coordinatorId: coord.uid, teacherId: tid2 });
  const groups = [randomUUID(), randomUUID(), randomUUID()];
  const blocks = [randomUUID(), randomUUID(), randomUUID()];
  for (let i = 0; i < 3; i++) {
    put("groups", groups[i], {
      id: groups[i],
      careerId: id,
      cycleId: id,
      status: "draft",
      classroomId: null,
      ...template,
    });
    put("groupSubjects", groups[i] + "__" + id, {
      groupId: groups[i],
      subjectId: id,
      status: "active",
      requiredProfileCode: null,
    });
    put("scheduleBlocks", blocks[i], {
      ...template,
      templateId: id,
      dayOfWeek: 1,
      startMinute: 540 + i * 60,
      endMinute: 600 + i * 60,
      module: 0,
      isCustom: false,
    });
  }
  await batch.commit();
  const post = (d: object, cookie = admin.cookie) =>
    fetch(base + "/api/assignments", {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: base,
        "X-Requested-With": "XMLHttpRequest",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(d),
    });
  const draft = (g = groups[0], b = blocks[0], t = tid, h = 100) => ({
    action: "create",
    groupId: g,
    subjectId: id,
    teacherId: t,
    scheduleBlockId: b,
    assignedHoursHundredths: h,
  });
  const first = await post(draft());
  assert.equal(first.status, 201);
  const a = (await first.json()).assignment;
  const ref = db.collection("assignments").doc(a.id),
    aq = db.collection("auditEvents").where("entityId", "==", a.id);
  const before = (await ref.get()).data(),
    auditBefore = (await aq.get()).docs.map((d) => d.data());
  for (const c of [coord, outsider]) {
    const result = await post({ ...draft(groups[0], blocks[1], tid2), action: "update", assignmentId: a.id }, c.cookie);
    assert.equal(result.status, 403);
    assert.deepEqual((await ref.get()).data(), before);
    assert.deepEqual(
      (await aq.get()).docs.map((d) => d.data()),
      auditBefore,
    );
  }
  const mismatch = await post({ ...draft(groups[1]), action: "update", assignmentId: a.id });
  assert.equal(mismatch.status, 404);
  assert.deepEqual((await ref.get()).data(), before);
  assert.deepEqual(
    (await aq.get()).docs.map((d) => d.data()),
    auditBefore,
  );
  // Distinct non-overlapping rows compete for the remaining 100 hundredths of teacher load.
  const contenders = await Promise.all([
    post(draft(groups[1], blocks[1], tid, 100)),
    post(draft(groups[2], blocks[2], tid, 100)),
  ]);
  assert.deepEqual(contenders.map((r) => r.status).sort(), [201, 409]);
  const rows = (await db.collection("assignments").where("teacherId", "==", tid).where("status", "==", "active").get())
    .docs;
  assert.equal(
    rows.reduce((n, d) => n + d.get("assignedHoursHundredths"), 0),
    200,
  );
  assert.equal(rows.length, 2);
  const cancel = await post({ action: "cancel", groupId: a.groupId, assignmentId: a.id });
  assert.equal(cancel.status, 200);
  await db.collection("groups").doc(a.groupId).delete();
  const orphan = await post({ ...draft(), action: "update", assignmentId: a.id });
  assert.equal(orphan.status, 404);
  assert.equal((await ref.get()).get("status"), "cancelled");
  assert.equal((await aq.get()).size, 2);
  // Two independent group IDs and blocks with the same effective room overlap.
  const room = randomUUID(),
    g4 = randomUUID(),
    g5 = randomUUID(),
    b4 = randomUUID(),
    b5 = randomUUID();
  const more = db.batch();
  more.set(db.collection("classrooms").doc(room), { id: room, name: "Synthetic shared room", active: true });
  for (const [g, b, start] of [
    [g4, b4, 600],
    [g5, b5, 630],
  ] as const) {
    more.set(db.collection("groups").doc(g), {
      id: g,
      careerId: id,
      cycleId: id,
      status: "draft",
      classroomId: room,
      ...template,
    });
    more.set(db.collection("groupSubjects").doc(g + "__" + id), {
      groupId: g,
      subjectId: id,
      status: "active",
      requiredProfileCode: null,
    });
    more.set(db.collection("scheduleBlocks").doc(b), {
      ...template,
      templateId: id,
      dayOfWeek: 2,
      startMinute: start,
      endMinute: start + 60,
      module: 0,
      isCustom: false,
    });
  }
  await more.commit();
  const race = await Promise.all([post(draft(g4, b4, tid2, 1)), post(draft(g5, b5, tid, 1))]);
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
  const occupied = await db
    .collection("assignments")
    .where("classroomId", "==", room)
    .where("status", "==", "active")
    .get();
  assert.equal(occupied.size, 1);

  const sourceGroup = randomUUID(),
    targetGroup = randomUUID(),
    oldTeacher = randomUUID(),
    newTeacher = randomUUID(),
    raceBlock = randomUUID();
  const f = db.batch();
  for (const t of [oldTeacher, newTeacher])
    f.set(db.collection("teachers").doc(t), { id: t, active: true, name: "Synthetic race", maxHoursHundredths: 500 });
  for (const g of [sourceGroup, targetGroup]) {
    f.set(db.collection("groups").doc(g), {
      id: g,
      careerId: id,
      cycleId: id,
      status: "draft",
      classroomId: null,
      ...template,
    });
    f.set(db.collection("groupSubjects").doc(g + "__" + id), {
      groupId: g,
      subjectId: id,
      status: "active",
      requiredProfileCode: null,
    });
  }
  f.set(db.collection("scheduleBlocks").doc(raceBlock), {
    ...template,
    templateId: id,
    dayOfWeek: 3,
    startMinute: 540,
    endMinute: 600,
    module: 0,
    isCustom: false,
  });
  await f.commit();
  const initial = await post(draft(sourceGroup, raceBlock, oldTeacher));
  assert.equal(initial.status, 201);
  const aid = (await initial.json()).assignment.id;
  const [edited, created] = await Promise.all([
    post({ ...draft(sourceGroup, raceBlock, newTeacher), action: "update", assignmentId: aid }),
    post(draft(targetGroup, raceBlock, oldTeacher)),
  ]);
  assert.equal(edited.status, 200);
  assert.ok([201, 409].includes(created.status));
  const oldRows = await db
    .collection("assignments")
    .where("teacherId", "==", oldTeacher)
    .where("status", "==", "active")
    .get();
  assert.equal(oldRows.size, created.status === 201 ? 1 : 0);
  assert.equal((await db.collection("assignments").doc(aid).get()).get("teacherId"), newTeacher);
  assert.equal((await db.collection("auditEvents").where("entityId", "==", aid).get()).size, 2);
  if (created.status === 409) assert.equal((await post(draft(targetGroup, raceBlock, oldTeacher))).status, 201);
});

test("T17 assignment contention preserves results, occupancy, load and audit", async (t) => {
  const admin = await actor("admin");
  const post = (data: object) =>
    fetch(base + "/api/assignments", {
      method: "POST",
      headers: {
        Cookie: admin.cookie,
        Origin: base,
        "X-Requested-With": "XMLHttpRequest",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
  const statuses = (responses: Response[]) => responses.map((r) => r.status).sort();

  async function fixture(count: number, inheritedRoom = false) {
    const id = randomUUID(),
      room = randomUUID(),
      cycle = randomUUID(),
      batch = db.batch();
    const put = (collection: string, key: string, data: object) =>
      batch.set(db.collection(collection).doc(key), { id: key, ...data });
    const pattern = { modality: "sabatino", shift: "matutino", active: true };
    put("careers", id, { name: "T17 test career", code: id, active: true });
    put("academicCycles", cycle, {
      name: "T17 fixture cycle",
      code: cycle,
      status: "draft",
      active: false,
      module1Dates: ["2027-02-06"],
      module2Dates: ["2027-02-20"],
    });
    put("classrooms", room, { name: "T17 test room", active: true });
    put("scheduleTemplates", id, pattern);
    for (const [index, startMinute, module] of [
      [0, 540, 1],
      [1, 570, 1],
      [2, 540, 2],
      [3, 660, 1],
      [4, 750, 1],
    ]) {
      put("scheduleBlocks", id + "-b" + index, {
        ...pattern,
        templateId: id,
        dayOfWeek: 6,
        module,
        startMinute,
        endMinute: startMinute + 60,
        isCustom: false,
      });
    }
    const create = (g: number, teacher: number, b: number, subject = g) => ({
      action: "create",
      groupId: id + "-g" + g,
      subjectId: id + "-s" + subject,
      teacherId: id + "-t" + teacher,
      scheduleBlockId: id + "-b" + b,
      assignedHoursHundredths: 100,
    });
    for (let i = 0; i < count; i++) {
      const { groupId, teacherId, subjectId } = create(i, i, 0);
      put("groups", groupId, {
        ...pattern,
        careerId: id,
        name: "T17 group " + i,
        quarter: 1,
        status: "draft",
        cycleId: cycle,
        classroomId: inheritedRoom ? room : null,
      });
      put("teachers", teacherId, { name: "T17 teacher " + i, active: true, maxHoursHundredths: 400 });
      put("subjects", subjectId, { careerId: id, code: "S" + i, name: "T17 subject " + i, active: true });
      put("groupSubjects", groupId + "__" + subjectId, { groupId, subjectId, status: "active" });
      if (i > 0) {
        const otherGroup = create(0, i, 0, i).groupId;
        put("groupSubjects", otherGroup + "__" + subjectId, { groupId: otherGroup, subjectId, status: "active" });
      }
    }
    await batch.commit();
    const assignments = db.collection("assignments").where("careerId", "==", id);
    const audit = () => db.collection("auditEvents").where("after.careerId", "==", id).get();
    const assertEvents = async (expected: string[]) => {
      const rows = await audit();
      assert.deepEqual(rows.docs.map((row) => row.get("eventType")).sort(), [...expected].sort());
      for (const row of rows.docs) {
        assert.ok((await db.collection("assignments").doc(row.get("entityId")).get()).exists);
        assert.equal(row.get("after.id"), row.get("entityId"));
      }
    };
    return { create, assignments, assertEvents };
  }

  for (const resource of ["teacher", "group", "room", "unique", "hours"] as const) {
    await t.test("only one incompatible " + resource + " create confirms", async () => {
      const n = resource === "room" ? 6 : 2;
      const { create, assignments, assertEvents } = await fixture(n, resource === "room");
      const drafts = Array.from({ length: n }, (_, i) => {
        if (resource === "teacher") return create(i, 0, i);
        if (resource === "group") return create(0, i, i, i);
        if (resource === "unique") return create(0, i, 0);
        if (resource === "hours") return { ...create(i, 0, 3 + i), assignedHoursHundredths: 300 };
        return create(i, i, i % 2);
      });
      const responses = await Promise.all(drafts.map(post));
      assert.deepEqual(statuses(responses), [201, ...Array(n - 1).fill(409)], resource);
      const winnerIndex = responses.findIndex((r) => r.status === 201);
      const saved = await assignments.get();
      assert.equal(saved.size, 1);
      assert.equal(saved.docs[0].get("status"), "active");
      assert.equal(saved.docs[0].get("assignedHoursHundredths"), drafts[winnerIndex].assignedHoursHundredths);
      assert.equal(saved.docs[0].get("teacherId"), drafts[winnerIndex].teacherId);
      assert.equal(saved.docs[0].get("groupId"), drafts[winnerIndex].groupId);
      await assertEvents(["assignment.create"]);
    });
  }

  await t.test("incompatible concurrent edits preserve the losing row", async () => {
    const { create, assignments, assertEvents } = await fixture(3);
    const initial = await Promise.all([post(create(0, 0, 3)), post(create(1, 1, 4))]);
    assert.deepEqual(statuses(initial), [201, 201]);
    const before = await Promise.all(initial.map(async (res) => (await res.json()).assignment));
    const edited = await Promise.all(
      before.map((row, i) =>
        post({
          ...create(i, 2, i),
          action: "update",
          assignmentId: row.id,
        }),
      ),
    );
    assert.deepEqual(statuses(edited), [200, 409]);
    const result = new Map((await assignments.get()).docs.map((row) => [row.id, row.data()]));
    for (let i = 0; i < before.length; i++) {
      if (edited[i].status === 409) assert.deepEqual(result.get(before[i].id), before[i]);
      else assert.equal(result.get(before[i].id)?.teacherId, create(i, 2, i).teacherId);
    }
    assert.equal(result.size, 2);
    await assertEvents(["assignment.create", "assignment.create", "assignment.update"]);
  });

  await t.test("cancellation racing a replacement leaves a serial outcome and one release", async () => {
    const { create, assignments, assertEvents } = await fixture(2);
    const initial = await post(create(0, 0, 0));
    assert.equal(initial.status, 201);
    const previous = (await initial.json()).assignment;
    const cancel = { action: "cancel", groupId: previous.groupId, assignmentId: previous.id };
    const replacement = create(1, 0, 1);
    const [a, b, add] = await Promise.all([post(cancel), post(cancel), post(replacement)]);
    assert.deepEqual(statuses([a, b]), [200, 409]);
    assert.ok([201, 409].includes(add.status), "replacement: " + add.status);
    if (add.status === 409) assert.equal((await post(replacement)).status, 201);
    const rows = (await assignments.get()).docs;
    assert.equal(rows.length, 2);
    assert.equal(rows.find((row) => row.id === previous.id)?.get("status"), "cancelled");
    const active = rows.filter((row) => row.get("status") === "active");
    assert.equal(active.length, 1);
    assert.equal(active[0].get("groupId"), replacement.groupId);
    assert.equal(active[0].get("assignedHoursHundredths"), 100);
    await assertEvents(["assignment.create", "assignment.cancel", "assignment.create"]);
  });

  await t.test("different modules can commit concurrently and report a shared date", async () => {
    const { create, assignments, assertEvents } = await fixture(2, true);
    const responses = await Promise.all([
      post(create(0, 0, 0)),
      post({
        ...create(1, 0, 2),
        specialDates: ["2027-02-06"],
      }),
    ]);
    assert.deepEqual(statuses(responses), [201, 201]);
    const bodies = await Promise.all(responses.map((r) => r.json()));
    assert.equal(bodies.filter((body) => typeof body.warning === "string").length, 1);
    assert.deepEqual((await assignments.get()).docs.map((row) => row.get("module")).sort(), [1, 2]);
    await assertEvents(["assignment.create", "assignment.create"]);
  });

  for (const n of [6, 20]) {
    await t.test(n + " disjoint requests all commit", async () => {
      const { create, assignments, assertEvents } = await fixture(n);
      const start = performance.now();
      const responses = await Promise.all(Array.from({ length: n }, (_, i) => post(create(i, i, 0))));
      t.diagnostic(
        n +
          " independent HTTP submissions finished in " +
          Math.round(performance.now() - start) +
          " ms (local emulator)",
      );
      assert.deepEqual(statuses(responses), Array(n).fill(201));
      assert.equal((await assignments.get()).size, n);
      await assertEvents(Array(n).fill("assignment.create"));
    });
  }
});

test("T18 cohort history preserves linked records and enforces career and quarter scope", async () => {
  const careerId = randomUUID(),
    otherCareer = randomUUID();
  const [admin, coordinator, outsider] = await Promise.all([
    actor("admin"),
    actor("coordinator", careerId),
    actor("coordinator", otherCareer),
  ]);
  const endpoint = base + "/api/cohorts";
  const post = (data: object, cookie = coordinator.cookie) =>
    fetch(endpoint, {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: base,
        "X-Requested-With": "XMLHttpRequest",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
  const get = (id: string, cookie = coordinator.cookie) =>
    fetch(endpoint + "?cohortId=" + id, { headers: { Cookie: cookie } });
  const fixture = db.batch(),
    [past, newPast, linked, current, foreign] = Array.from({ length: 5 }, () => randomUUID());
  for (const id of [careerId, otherCareer]) {
    fixture.set(db.collection("careers").doc(id), { id, code: id, name: "T18 fixture career", active: true });
  }
  for (const [id, owner, quarter] of [
    [past, careerId, 1],
    [newPast, careerId, 1],
    [linked, careerId, 1],
    [current, careerId, 2],
    [foreign, otherCareer, 1],
  ] as const) {
    fixture.set(db.collection("subjects").doc(id), {
      id,
      careerId: owner,
      code: id,
      name: "T18 fixture subject",
      active: true,
      quarter,
    });
  }
  await fixture.commit();
  const create = {
    action: "create",
    careerId,
    name: "Cohorte de prueba",
    currentQuarter: 2,
    modality: "sabatino",
    shift: "matutino",
  };
  assert.equal((await post(create, outsider.cookie)).status, 403);
  const created = await post(create);
  assert.equal(created.status, 201);
  const { cohort } = await created.json();
  assert.equal(cohort.initialGroupId, null);
  assert.equal((await db.collection("groups").where("cohortGroupId", "==", cohort.id).get()).size, 0);
  assert.equal((await get(cohort.id, outsider.cookie)).status, 403);
  assert.equal((await get(cohort.id)).status, 200);

  const rows = db.collection("cohortSubjectHistory");
  const linkedRow = {
    id: cohort.id + "__" + linked,
    cohortGroupId: cohort.id,
    subjectId: linked,
    quarter: 1,
    groupId: randomUUID(),
  };
  await rows.doc(linkedRow.id).create(linkedRow);
  const update = (subjectIds: string[], cookie = coordinator.cookie) =>
    post({ action: "replace-manual-history", cohortId: cohort.id, subjectIds }, cookie);
  assert.equal((await update([past, past, linked])).status, 200);
  assert.equal((await rows.where("cohortGroupId", "==", cohort.id).get()).size, 2);
  const state = async () => (await rows.where("cohortGroupId", "==", cohort.id).get()).docs.map((d) => d.data());
  const audits = db
    .collection("auditEvents")
    .where("entityId", "==", cohort.id)
    .where("eventType", "==", "cohort.history.manual_change");
  const before = await state();
  const snapshot = async () => JSON.stringify({
    cohort: (await db.collection("cohorts").doc(cohort.id).get()).data(),
    history: (await rows.where("cohortGroupId", "==", cohort.id).get()).docs.map(d => [d.id, d.data()]).sort(),
    audit: (await db.collection("auditEvents").where("entityId", "==", cohort.id).get()).docs.map(d => [d.id, d.data()]).sort()
  });
  const hashBeforeNoop = await snapshot();
  assert.equal((await update([past, past])).status, 200);
  assert.equal(await snapshot(), hashBeforeNoop, "no-op must not mutate history, cohort or audit");
  assert.deepEqual(await Promise.all([update([past]), update([past])]).then(rs => rs.map(r => r.status)), [200, 200]);
  assert.equal(await snapshot(), hashBeforeNoop, "racing no-ops must not emit audit or revise state");
  assert.equal((await update([current])).status, 409);
  assert.equal((await update([foreign])).status, 409);
  assert.equal((await update([], outsider.cookie)).status, 403);
  assert.deepEqual(await state(), before);
  assert.equal(await snapshot(), hashBeforeNoop, "all rejected commands preserve complete stored state and audit");
  assert.equal((await audits.get()).size, 1);

  const groupId = randomUUID();
  await db
    .collection("groups")
    .doc(groupId)
    .create({ id: groupId, name: "Fixture", careerId, cohortGroupId: cohort.id, status: "draft" });
  const member = db.collection("groupSubjects").doc(groupId + "__" + newPast);
  await member.create({ groupId, subjectId: newPast, status: "active" });
  assert.equal((await update([newPast])).status, 409);
  assert.deepEqual(await state(), before);
  await member.update({ status: "inactive" });
  assert.equal((await update([newPast])).status, 200);
  assert.deepEqual((await rows.doc(linkedRow.id).get()).data(), linkedRow);
  assert.equal((await rows.doc(cohort.id + "__" + past).get()).exists, false);
  assert.equal((await rows.doc(cohort.id + "__" + newPast).get()).exists, true);
  const snapshots = (await audits.get()).docs.map((d) => d.data());
  assert.deepEqual(snapshots.find((d) => d.before.subjectIds.includes(past))?.after.subjectIds, [newPast]);

  const beforeRaceAudits = (await audits.get()).size;
  const sameRacing = await Promise.all(Array.from({length: 8}, () => update([past])));
  assert.ok(sameRacing.every(r => r.status === 200));
  assert.equal((await audits.get()).size, beforeRaceAudits + 1, "eight identical racing writes produce exactly one audit mutation");
  const racing = await Promise.all([update([past]), update([newPast])]);
  assert.deepEqual(
    racing.map((result) => result.status),
    [200, 200],
  );
  const raced = await state();
  assert.equal(raced.length, 2);
  assert.deepEqual(
    raced.find((row) => row.groupId !== null),
    linkedRow,
  );
  assert.ok([past, newPast].includes(raced.find((row) => row.groupId === null)?.subjectId));
  const transition = (status: string, cookie = coordinator.cookie) =>
    post({ action: "transition", cohortId: cohort.id, status }, cookie);
  assert.equal((await transition("completed")).status, 403);
  assert.equal((await transition("completed", admin.cookie)).status, 200);
  assert.equal((await update([])).status, 403);
  assert.equal((await update([], admin.cookie)).status, 200);
  assert.deepEqual(await state(), [linkedRow]);
  const completedSnapshot = await snapshot();
  assert.equal((await update([past])).status, 403);
  assert.equal((await transition("completed", admin.cookie)).status, 409);
  assert.equal(await snapshot(), completedSnapshot);
  assert.equal((await transition("archived")).status, 403);
  assert.equal((await transition("archived", admin.cookie)).status, 200);
  const archivedSnapshot = await snapshot();
  assert.equal((await transition("completed", admin.cookie)).status, 409);
  assert.equal((await transition("archived", admin.cookie)).status, 409);
  assert.equal((await update([past])).status, 403);
  assert.equal(await snapshot(), archivedSnapshot);
  assert.equal((await update([past], admin.cookie)).status, 200);
  assert.deepEqual((await rows.doc(linkedRow.id).get()).data(), linkedRow);
});

test("T18 initial group links explicitly once and excludes completed subjects", async () => {
  const careerId = randomUUID(),
    outside = randomUUID(),
    cycleId = randomUUID();
  const [admin, coordinator, outsider] = await Promise.all([
    actor("admin"),
    actor("coordinator", careerId),
    actor("coordinator", outside),
  ]);
  const cohortCommand = (data: object, cookie = coordinator.cookie) =>
    fetch(base + "/api/cohorts", {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: base,
        "X-Requested-With": "XMLHttpRequest",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    });
  const batch = db.batch(),
    [past, current, competing] = Array.from({ length: 3 }, () => randomUUID());
  batch.create(db.collection("careers").doc(careerId), {
    id: careerId,
    code: careerId,
    name: "T18 link career",
    active: true,
  });
  batch.create(db.collection("careers").doc(outside), {
    id: outside,
    code: outside,
    name: "T18 outside career",
    active: true,
  });
  batch.create(db.collection("academicCycles").doc(cycleId), {
    id: cycleId,
    code: cycleId,
    name: "T18 link cycle",
    active: true,
    status: "active",
  });
  for (const [id, quarter] of [
    [past, 1],
    [current, 2],
    [competing, 1],
  ] as const)
    batch.create(db.collection("subjects").doc(id), {
      id,
      careerId,
      code: id,
      name: "T18 link subject",
      active: true,
      quarter,
    });
  await batch.commit();
  try {
    const create = {
      action: "create",
      careerId,
      name: "Cohorte T18",
      currentQuarter: 2,
      modality: "sabatino",
      shift: "matutino",
    };
    const created = await cohortCommand(create);
    assert.equal(created.status, 201);
    const { cohort } = await created.json();
    const ref = db.collection("cohorts").doc(cohort.id);
    const correction = (subjectIds: string[]) =>
      cohortCommand({ action: "replace-manual-history", cohortId: cohort.id, subjectIds });
    assert.equal((await correction([past])).status, 200);
    const link = {
      action: "create-group",
      cohortGroupId: cohort.id,
      careerId,
      cycleId,
      name: "Grupo inicial",
      quarter: 2,
      modality: create.modality,
      shift: create.shift,
      subjects: [{ subjectId: current, plannedHoursHundredths: 200 }],
    };
    const snapshot = async () => {
      const queries = [
        db.collection("groups").where("careerId", "in", [careerId, outside]),
        db.collection("groupSubjects").where("subjectId", "in", [past, current, competing]),
        db.collection("auditEvents").where("actorUid", "in", [admin.uid, coordinator.uid, outsider.uid]),
        db.collection("cohortSubjectHistory").where("cohortGroupId", "==", cohort.id),
      ];
      return {
        cohort: (await ref.get()).data(),
        collections: await Promise.all(
          queries.map(async (q) =>
            (await q.get()).docs.map((d) => ({ id: d.id, data: d.data() })).sort((a, b) => a.id.localeCompare(b.id)),
          ),
        ),
      };
    };
    const rejected = async (invoke: () => Promise<Response>, status: number) => {
      const before = await snapshot();
      assert.equal((await invoke()).status, status);
      assert.deepEqual(await snapshot(), before, "Rejected command changed audit/membership/cohort/history");
    };
    await rejected(() => call(link, outsider.cookie), 403);
    for (const fields of [
      { careerId: outside },
      { modality: "escolarizado" },
      { shift: "vespertino" },
      { quarter: 1 },
      { subjects: [{ subjectId: past, plannedHoursHundredths: 100 }] },
    ]) {
      await rejected(() => call({ ...link, ...fields }, admin.cookie), 409);
    }
    await rejected(
      () => call({ ...link, subjects: [{ subjectId: randomUUID(), plannedHoursHundredths: 100 }] }, admin.cookie),
      400,
    );
    const linked = db.collection("groups").where("cohortGroupId", "==", cohort.id);
    assert.equal((await linked.get()).size, 0);
    assert.equal((await ref.get()).get("initialGroupId"), null);
    const results = await Promise.all([call(link, coordinator.cookie), call(link, coordinator.cookie)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    const groups = await linked.get();
    assert.equal(groups.size, 1);
    const groupId = groups.docs[0].id;
    assert.equal((await ref.get()).get("initialGroupId"), groupId);
    const audit = db
      .collection("auditEvents")
      .where("entityId", "==", cohort.id)
      .where("eventType", "==", "cohort.link_initial_group");
    assert.equal((await audit.get()).size, 1);
    const add = (subjectId: string) =>
      call({ action: "add-group-subject", groupId, subjectId, plannedHoursHundredths: 100 }, coordinator.cookie);
    await rejected(() => add(past), 409);
    await rejected(
      () => call({ action: "update-group", groupId, changes: { shift: "vespertino" } }, admin.cookie),
      409,
    );
    const raced = await Promise.all([add(competing), correction([past, competing])]);
    const racedStatuses: [number, number] = [raced[0].status, raced[1].status];
    const racedBodies = await Promise.all(raced.map((response) => response.text()));
    assert.ok(
      [
        [201, 409],
        [409, 200],
      ].some(([left, right]) => racedStatuses[0] === left && racedStatuses[1] === right),
      `Expected [201, 409] or [409, 200] for concurrent add-group-subject vs replace-manual-history, got ${JSON.stringify(racedStatuses)} with bodies ${JSON.stringify(racedBodies)}`,
    );
    const [activeCompeting, historyCompeting] = await Promise.all([
      db.collection("groupSubjects").doc(`${groupId}__${competing}`).get(),
      db.collection("cohortSubjectHistory").where("cohortGroupId", "==", cohort.id).where("subjectId", "==", competing).get(),
    ]);
    assert.equal(activeCompeting.data()?.status === "active", racedStatuses[0] === 201);
    assert.equal(!historyCompeting.empty, racedStatuses[1] === 200);
    const pending = await cohortCommand({ ...create, name: "No inicializada" });
    const { cohort: archived } = await pending.json();
    const unlinkedInput = { ...link, cohortGroupId: undefined };
    const unlinkedResponse = await call(unlinkedInput, coordinator.cookie);
    assert.equal(unlinkedResponse.status, 201);
    const unlinkedBody = await unlinkedResponse.json();
    assert.equal("cohortGroupId" in unlinkedBody.group, false);
    assert.equal((await db.collection("cohorts").doc(archived.id).get()).get("initialGroupId"), null);
    assert.equal((await db.collection("groups").where("cohortGroupId", "==", archived.id).get()).size, 0);
    assert.equal(
      (await cohortCommand({ action: "transition", cohortId: archived.id, status: "archived" }, admin.cookie)).status,
      200,
    );
    assert.equal((await call({ ...link, cohortGroupId: archived.id }, coordinator.cookie)).status, 409);
    assert.equal((await db.collection("groups").where("cohortGroupId", "==", archived.id).get()).size, 0);
  } finally {
    await db.collection("academicCycles").doc(cycleId).update({ status: "draft", active: false });
  }
});

test("T19 activation atomically closes the old cycle and queues one durable job", async () => {
  const [admin, coordinator] = await Promise.all([actor("admin"), actor("coordinator", randomUUID())]);
  const makeCycle = async (status: "draft" | "active") => {
    const input = { action: "create-cycle", code: randomUUID(), name: "T19 cycle fixture", status };
    const response = await call(input, admin.cookie);
    assert.equal(response.status, 201);
    return (await response.json()).cycle.id as string;
  };
  const collection = db.collection("academicCycles");
  const active = await collection.where("status", "==", "active").get();
  assert.ok(active.size <= 1);
  const oldId = active.empty ? await makeCycle("active") : active.docs[0].id;
  const [targetId, otherId] = await Promise.all([makeCycle("draft"), makeCycle("draft")]);
  const lock = db.collection("systemLocks").doc("activeAcademicCycle");
  const jobs = db.collection("cycleActivationJobs");
  const audits = db.collection("auditEvents").where("eventType", "==", "cycle.activate");
  const post = (cycleId: string, cookie?: string, csrf = true) =>
    fetch(base + "/api/cycle-activation", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cookie ? { Cookie: cookie } : {}),
        ...(csrf ? { Origin: base, "X-Requested-With": "XMLHttpRequest" } : {}),
      },
      body: JSON.stringify({ cycleId }),
    });
  const old = (await collection.doc(oldId).get()).data();
  assert.equal((await post(targetId)).status, 401);
  assert.equal((await post(targetId, coordinator.cookie)).status, 403);
  assert.equal((await post(targetId, admin.cookie, false)).status, 403);
  assert.deepEqual((await collection.doc(oldId).get()).data(), old);
  assert.equal((await jobs.doc(targetId).get()).exists, false);
  assert.equal((await audits.where("entityId", "==", targetId).get()).size, 0);

  await lock.update({ cycleId: targetId });
  const mismatch = await post(targetId, admin.cookie);
  assert.equal(mismatch.status, 409);
  assert.equal((await mismatch.json()).reason, "cycle-state-inconsistent");
  assert.deepEqual((await collection.doc(oldId).get()).data(), old);
  assert.equal((await jobs.doc(targetId).get()).exists, false);
  assert.equal((await audits.where("entityId", "==", targetId).get()).size, 0);
  await lock.update({ cycleId: oldId });
  const results = await Promise.all([
    post(targetId, admin.cookie),
    post(targetId, admin.cookie),
    post(otherId, admin.cookie),
  ]);
  assert.deepEqual(
    results.map((result) => result.status).sort(),
    results[2].status === 201 ? [201, 409, 409] : [200, 201, 409],
  );
  const winner = results[2].status === 201 ? otherId : targetId;
  const loser = winner === targetId ? otherId : targetId;
  assert.equal((await collection.doc(oldId).get()).get("status"), "finalized");
  assert.equal((await collection.doc(oldId).get()).get("active"), false);
  assert.equal((await collection.doc(loser).get()).get("status"), "draft");
  assert.equal((await collection.doc(winner).get()).get("active"), true);
  assert.equal((await lock.get()).get("cycleId"), winner);
  assert.deepEqual(
    (await collection.where("status", "==", "active").get()).docs.map((doc) => doc.id),
    [winner],
  );
  assert.deepEqual(
    (await collection.where("active", "==", true).get()).docs.map((doc) => doc.id),
    [winner],
  );
  const job = (await jobs.doc(winner).get()).data();
  assert.equal(job?.status, "pending");
  assert.equal(job?.previousCycleId, oldId);
  assert.equal((await jobs.doc(loser).get()).exists, false);
  assert.equal((await post(winner, admin.cookie)).status, 200);
  assert.equal((await post(oldId, admin.cookie)).status, 409);
  assert.deepEqual((await jobs.doc(winner).get()).data(), job);
  const events = await audits.where("entityId", "==", winner).get();
  assert.equal(events.size, 1);
  assert.equal(events.docs[0].get("correlationId"), job?.correlationId);
  assert.equal(events.docs[0].get("before.previousActiveCycleId"), oldId);
  assert.equal(events.docs[0].get("actorUid"), admin.uid);
  const unsafe = await call(
    { action: "create-cycle", code: randomUUID(), name: "T19 competing active", status: "active" },
    admin.cookie,
  );
  assert.equal(unsafe.status, 409);
});

test("T19 advance resumes after a pending cohort without duplicating groups or history", async () => {
  const [admin, coord] = await Promise.all([actor("admin"), actor("coordinator", randomUUID())]);
  const createCycle = async (status: "draft" | "active") => {
    const response = await call(
      { action: "create-cycle", code: randomUUID(), name: "T19 advancement", status },
      admin.cookie,
    );
    assert.equal(response.status, 201);
    return (await response.json()).cycle.id as string;
  };
  const submit = (cycleId: string, advance = false, cookie = admin.cookie) =>
    fetch(base + "/api/cycle-activation" + (advance ? "/advance" : ""), {
      method: "POST",
      headers: {
        Cookie: cookie,
        Origin: base,
        "X-Requested-With": "XMLHttpRequest",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ cycleId }),
    });
  const active = await db.collection("academicCycles").where("status", "==", "active").get();
  assert.ok(active.size <= 1);
  let cycleId: string, oldId: string;
  if (
    active.size &&
    (await db.collection("cycleActivationJobs").doc(active.docs[0].id).get()).get("status") === "pending"
  ) {
    cycleId = active.docs[0].id;
    oldId = (await db.collection("cycleActivationJobs").doc(cycleId).get()).get("previousCycleId");
  } else {
    oldId = active.empty ? await createCycle("active") : active.docs[0].id;
    cycleId = await createCycle("draft");
    assert.equal((await submit(cycleId)).status, 201);
  }
  const marker = randomUUID(),
    readyCareer = randomUUID(),
    blockedCareer = randomUUID(),
    batch = db.batch();
  const set = (collection: string, key: string, fields: object) =>
    batch.create(db.collection(collection).doc(key), { id: key, ...fields });
  const readyCohort = marker + "-0__x";
  const legacyPair = { cohortGroupId: marker + "-0", subjectId: "x__" + marker + "-s0", quarter: 1, groupId: null };
  const legacyKey = legacyPair.cohortGroupId + "__" + legacyPair.subjectId;
  set("cohortSubjectHistory", legacyKey, legacyPair);
  const mode = { modality: "escolarizado", shift: "matutino" };
  for (const [i, careerId] of [readyCareer, blockedCareer].entries()) {
    const cohortId = i === 0 ? readyCohort : marker + "-1",
      initialGroupId = marker + "-g" + i,
      previousSubject = marker + "-s" + i;
    set("careers", careerId, { name: "T19 fixture", code: careerId, active: true });
    set("cohorts", cohortId, {
      ...mode,
      name: "Cohorte T19",
      careerId,
      initialGroupId,
      currentQuarter: 1,
      status: "active",
    });
    set("groups", initialGroupId, {
      ...mode,
      name: "Grupo anterior",
      careerId,
      cycleId: oldId,
      cohortGroupId: cohortId,
      quarter: 1,
      classroomId: null,
      status: "final",
    });
    set("groupSubjects", initialGroupId + "__" + previousSubject, {
      groupId: initialGroupId,
      subjectId: previousSubject,
      subjectCode: "S1",
      status: "active",
      plannedHoursHundredths: 200,
    });
    set("subjects", previousSubject, {
      careerId,
      code: "S1",
      name: "Primera materia",
      quarter: 1,
      active: true,
      defaultHoursHundredths: 200,
    });
    const nextQuarter = i === 0 ? 2 : 3;
    set("subjects", marker + "-next" + i, {
      careerId,
      code: "S" + nextQuarter,
      name: "Siguiente materia",
      quarter: nextQuarter,
      active: true,
      defaultHoursHundredths: 225,
    });
  }
  set("cohorts", marker + "-2", {
    ...mode,
    name: "Sin grupo",
    careerId: readyCareer,
    initialGroupId: null,
    currentQuarter: 1,
    status: "active",
  });
  set("cohorts", marker + "-3", {
    ...mode,
    name: "Último cuatrimestre",
    careerId: readyCareer,
    initialGroupId: marker + "-graduating",
    currentQuarter: 2,
    status: "active",
  });
  set("groups", marker + "-graduating", {
    ...mode,
    name: "Último grupo",
    careerId: readyCareer,
    cycleId: oldId,
    cohortGroupId: marker + "-3",
    quarter: 2,
    classroomId: null,
    status: "final",
  });
  await batch.commit();
  assert.equal((await submit(cycleId, true, coord.cookie)).status, 403);
  const tick = async () => {
    const result = await submit(cycleId, true);
    assert.equal(result.status, 200);
    return (await result.json()).job;
  };
  await Promise.all([tick(), tick()]);
  let job = await tick();
  for (let i = 0; !job.scanComplete && i < 12; i++) job = await tick();
  assert.equal(job.scanComplete, true);
  assert.equal(job.status, "pending");
  assert.equal(job.counts.created, 1);
  assert.equal(job.counts.pending, 1);
  assert.equal(job.counts.needsInitial, 1);
  assert.equal(job.counts.graduated, 1);
  assert.equal(
    (
      await db
        .collection("cohorts")
        .doc(marker + "-3")
        .get()
    ).get("status"),
    "completed",
  );
  const targetGroups = db.collection("groups").where("cycleId", "==", cycleId);
  const grouped = await targetGroups.get();
  assert.equal(grouped.size, 1);
  assert.equal(grouped.docs[0].get("cohortGroupId"), readyCohort);
  const newMembers = await db.collection("groupSubjects").where("groupId", "==", grouped.docs[0].id).get();
  assert.equal(newMembers.docs[0].get("plannedHoursHundredths"), 225);
  const readyHistory = db.collection("cohortSubjectHistory").where("cohortGroupId", "==", readyCohort);
  const [createdHistory, preserved] = await Promise.all([
    readyHistory.get(),
    db.collection("cohortSubjectHistory").doc(legacyKey).get(),
  ]);
  assert.equal(createdHistory.size, 1);
  assert.equal(createdHistory.docs[0].get("groupId"), marker + "-g0");
  assert.deepEqual(preserved.data(), { id: legacyKey, ...legacyPair });

  // Repair only the blocked synthetic curriculum, then retry the same job.
  await db
    .collection("subjects")
    .doc(marker + "-next1")
    .update({ quarter: 2 });
  await Promise.all([tick(), tick()]);
  job = await tick();
  assert.equal(job.status, "completed");
  assert.deepEqual(job.counts, { created: 2, graduated: 1, skipped: 0, pending: 0, needsInitial: 1 });
  assert.equal((await targetGroups.get()).size, 2);
  assert.equal(
    (
      await db
        .collection("cohortSubjectHistory")
        .where("cohortGroupId", "==", marker + "-1")
        .get()
    ).size,
    1,
  );
  assert.equal(
    (
      await db
        .collection("cohorts")
        .doc(marker + "-1")
        .get()
    ).get("currentQuarter"),
    2,
  );
  const events = db
    .collection("auditEvents")
    .where("eventType", "==", "cohort.advance")
    .where("correlationId", "==", job.correlationId);
  assert.equal((await events.get()).size, 2);
  const outcomes = db.collection("cycleActivationJobs").doc(cycleId).collection("outcomes");
  const snapshot = async () =>
    Promise.all(
      [
        targetGroups,
        events,
        outcomes,
        db.collection("cohortSubjectHistory").where("cohortGroupId", "in", [readyCohort, marker + "-1"]),
      ].map(async (query) => (await query.get()).docs.map((doc) => [doc.id, doc.data()])),
    );
  const before = await snapshot();
  assert.equal((await submit(randomUUID(), true)).status, 404);
  assert.equal((await submit(cycleId, true, coord.cookie)).status, 403);
  for (const replay of await Promise.all(Array.from({ length: 5 }, () => tick()))) assert.deepEqual(replay, job);
  assert.deepEqual(await snapshot(), before);
});

test("T20 defined schedules are read-only across careers and omit private records", async () => {
  const prefix = randomUUID(),
    careerId = prefix + "-foreign",
    local = prefix + "-local";
  const [admin, coord] = await Promise.all([actor("admin"), actor("coordinator", local)]);
  const batch = db.batch();
  const put = (c: string, k: string, data: object) => batch.create(db.collection(c).doc(k), { id: k, ...data });
  const ids = {
    final: prefix + "-final",
    archived: prefix + "-archived",
    draft: prefix + "-draft",
    review: prefix + "-review",
  };
  const classroomId = prefix + "-room",
    subjectId = prefix + "-subject";
  put("classrooms", classroomId, { name: "Aula de horario", active: false, privateNote: "room-secret" });
  put("subjects", subjectId, { careerId, code: "MAT01", name: "Materia definida", credits: 9, active: false });
  for (const [status, groupId] of Object.entries(ids)) {
    put("groups", groupId, {
      careerId,
      cycleId: prefix + "-cycle",
      status,
      name: "Grupo " + status + prefix,
      quarter: 1,
      modality: "sabatino",
      shift: "matutino",
      classroomId,
      privateNote: "group-secret",
    });
    put("assignments", groupId + "-a", {
      careerId,
      groupId,
      status: "active",
      teacherId: "hidden-teacher-id",
      teacherName: "Docente del horario",
      subjectId,
      subjectCode: "MAT01",
      classroomId,
      module: 1,
      moduleDates: ["2027-02-06"],
      dayOfWeek: 6,
      startMinute: 540,
      endMinute: 600,
      assignedHoursHundredths: 100,
      updatedByUid: "hidden-editor",
    });
  }
  put("assignments", ids.final + "-cancelled", {
    groupId: ids.final,
    subjectId,
    subjectCode: "CANCEL",
    status: "cancelled",
    teacherName: "cancelled-name",
    dayOfWeek: 6,
    startMinute: 600,
    endMinute: 660,
    module: 1,
    moduleDates: ["2027-02-06"],
  });
  for (let i = 0; i < 25; i++)
    put("groups", prefix + "-page-" + String(i).padStart(2, "0"), {
      careerId,
      cycleId: prefix + "-cycle",
      name: "Grupo adicional " + i,
      status: "final",
    });
  put("deletedGroupHistory", prefix + "-deleted", { name: "deleted-secret", status: "final", careerId });
  await batch.commit();
  const endpoint = base + "/api/schedules/defined";
  const get = (query: string, cookie?: string) =>
    fetch(endpoint + query, { headers: cookie ? { Cookie: cookie } : {} });
  const sample = [
    db.collection("groups").doc(ids.final),
    db.collection("groups").doc(ids.review),
    db.collection("assignments").doc(ids.final + "-a"),
    db.collection("assignments").doc(ids.final + "-cancelled"),
  ];
  const linkedAudits = db.collection("auditEvents").where("entityId", "in", Object.values(ids));
  const state = async () => [
    (await db.getAll(...sample)).map((row) => row.data()),
    (await linkedAudits.get()).docs.map((row) => row.data()),
  ];
  const before = await state();
  assert.equal((await get("")).status, 401);
  assert.equal((await get("?groupId=" + ids.final + "&groupId=" + ids.draft, coord.cookie)).status, 400);
  assert.equal((await get("?day=7&groupId=" + ids.final, coord.cookie)).status, 400);
  assert.equal((await get("?groupId=" + ids.draft, coord.cookie)).status, 404);
  assert.equal((await get("?groupId=" + ids.draft, admin.cookie)).status, 404);
  assert.equal((await get("?groupId=" + ids.review, coord.cookie)).status, 404);
  assert.equal((await get("?groupId=" + prefix + "-deleted", coord.cookie)).status, 404);
  const forged = await get("?cursor=" + ids.draft, coord.cookie);
  assert.equal(forged.status, 200);
  assert.ok(
    (await forged.json()).groups.every((group: { status: string }) => ["final", "archived"].includes(group.status)),
  );
  const visible = new Set<string>();
  let cursor: string | null = null;
  do {
    const response = await get(cursor ? "?cursor=" + cursor : "", coord.cookie);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    const { groups, nextCursor } = await response.json();
    assert.ok(groups.length <= 25);
    for (const group of groups) {
      assert.equal(visible.has(group.id), false);
      assert.ok(["final", "archived"].includes(group.status));
      assert.deepEqual(Object.keys(group).sort(), ["id", "name", "status"]);
      visible.add(group.id);
    }
    cursor = nextCursor;
  } while (cursor);
  assert.ok(visible.has(ids.final) && visible.has(ids.archived));
  assert.ok(!visible.has(ids.draft) && !visible.has(ids.review));
  for (const groupId of [ids.final, ids.archived]) {
    const response = await get("?groupId=" + groupId + "&day=6", coord.cookie);
    assert.equal(response.status, 200);
    const { rows } = await response.json();
    assert.deepEqual(rows, [
      {
        subjectCode: "MAT01",
        subjectName: "Materia definida",
        teacherName: "Docente del horario",
        classroomName: "Aula de horario",
        dayOfWeek: 6,
        startMinute: 540,
        endMinute: 600,
        module: 1,
        moduleDates: ["2027-02-06"],
      },
    ]);
    assert.deepEqual((await (await get("?groupId=" + groupId + "&day=5", coord.cookie)).json()).rows, []);
  }
  assert.equal((await fetch(endpoint + "?groupId=" + ids.final, { method: "POST" })).status, 405);
  const scopedPlanning = await fetch(base + "/api/planning?groupId=" + ids.final, {
    headers: { Cookie: coord.cookie },
  });
  assert.equal(scopedPlanning.status, 403);
  await db.collection("userProfiles").doc(coord.uid).update({ active: false });
  assert.equal((await get("?groupId=" + ids.final, coord.cookie)).status, 401);
  assert.deepEqual(await state(), before);
});

test("T20 work schedules respect the selected career when teacher and room are shared", async () => {
  const prefix = randomUUID();
  const own = prefix + "-own",
    foreign = prefix + "-foreign";
  const [admin, viewer] = await Promise.all([actor("admin"), actor("coordinator", own)]);
  const sharedTeacher = prefix + "-teacher",
    otherTeacher = prefix + "-unlinked",
    room = prefix + "-room";
  const batch = db.batch();
  const put = (collection: string, id: string, fields: object) =>
    batch.create(db.collection(collection).doc(id), { id, ...fields });
  put("coordinatorTeachers", viewer.uid + "__" + sharedTeacher, {
    coordinatorId: viewer.uid,
    teacherId: sharedTeacher,
  });
  put("teachers", sharedTeacher, { name: "Docente compartido", active: true, maxHoursHundredths: 500 });
  put("classrooms", room, { name: "Aula compartida", active: true });
  const cases = [
    { label: "own-draft", careerId: own, status: "draft", teacherId: sharedTeacher, at: 540 },
    { label: "own-review", careerId: own, status: "review", teacherId: otherTeacher, at: 600 },
    { label: "foreign-draft", careerId: foreign, status: "draft", teacherId: sharedTeacher, at: 660 },
    { label: "own-final", careerId: own, status: "final", teacherId: sharedTeacher, at: 720 },
    { label: "own-cancelled", careerId: own, status: "review", teacherId: sharedTeacher, at: 780 },
    { label: "foreign-forged", careerId: foreign, status: "review", teacherId: sharedTeacher, at: 840 },
  ];
  for (const fixture of cases) {
    const { label, careerId, status, teacherId, at } = fixture,
      groupId = prefix + "-" + label;
    put("groups", groupId, { name: label, status, careerId });
    put("subjects", groupId, { careerId, code: label, name: "Materia " + label, quarter: 1, active: true });
    put("assignments", groupId, {
      groupId,
      careerId: label === "foreign-forged" ? own : careerId,
      status: label === "own-cancelled" ? "cancelled" : "active",
      teacherId,
      subjectId: groupId,
      subjectCode: label,
      teacherName: "Docente " + label,
      classroomId: room,
      dayOfWeek: 1,
      startMinute: at,
      endMinute: at + 60,
      module: 0,
      moduleDates: [],
      updatedByUid: "private-edit",
    });
  }
  await batch.commit();
  const endpoint = base + "/api/schedules/work";
  const get = (filter: Record<string, string>, cookie?: string) =>
    fetch(endpoint + "?" + new URLSearchParams(filter), { headers: cookie ? { Cookie: cookie } : {} });
  const request = (kind: string, resourceId: string, careerId = own, cookie = viewer.cookie, day = "1") =>
    get({ kind, resourceId, careerId, day }, cookie);
  assert.equal((await get({})).status, 401);
  assert.equal((await request("teacher", sharedTeacher, foreign)).status, 403);
  assert.equal((await request("teacher", otherTeacher)).status, 403);
  assert.equal((await request("group", prefix + "-foreign-draft")).status, 404);
  assert.equal((await request("group", prefix + "-own-final")).status, 404);
  const ownedAssignment = db.collection("assignments").doc(prefix + "-own-draft");
  const before = (await ownedAssignment.get()).data();
  const teacher = await request("teacher", sharedTeacher);
  const ownGroup = await request("group", prefix + "-own-draft");
  const roomRows = await request("classroom", room);
  const adminForeign = await request("classroom", room, foreign, admin.cookie);
  const otherDay = await request("teacher", sharedTeacher, own, viewer.cookie, "2");
  for (const response of [teacher, ownGroup, roomRows, adminForeign, otherDay]) {
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  }
  const decode = async (response: Response) => {
    const body = await response.json();
    assert.ok(!JSON.stringify(body).includes("private-edit"));
    return body.rows.map((row: { subjectCode: string }) => row.subjectCode);
  };
  assert.deepEqual(await decode(teacher), ["own-draft"]);
  assert.deepEqual(await decode(ownGroup), ["own-draft"]);
  assert.deepEqual(await decode(roomRows), ["own-draft", "own-review"]);
  assert.deepEqual(await decode(adminForeign), ["foreign-draft"]);
  assert.deepEqual(await decode(otherDay), []);
  assert.deepEqual((await ownedAssignment.get()).data(), before);
  await ownedAssignment.update({ startMinute: -1 });
  assert.equal((await request("teacher", sharedTeacher)).status, 409);
  assert.equal((await request("teacher", sharedTeacher, foreign)).status, 403);
});
