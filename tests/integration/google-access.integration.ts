import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const base = process.env.BASE_URL ?? "http://127.0.0.1:3100";
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const loopback = /^127\.0\.0\.1:[1-9]\d{0,4}$/;
const projectId = process.env.FIREBASE_PROJECT_ID ?? "demo-sistema-asignacion";
assert.ok(loopback.test(authHost ?? "") && loopback.test(firestoreHost ?? ""));
assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base) && projectId.startsWith("demo-"));
const db = getFirestore(initializeApp({ projectId }));
const suffix = randomUUID();

async function google(label: string, verified = true) {
  const sub = `${label}-${suffix}`;
  const response = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-local-api-key`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      requestUri: base,
      postBody: new URLSearchParams({
        providerId: "google.com",
        id_token: JSON.stringify({ sub, email: `${sub}@example.test`, email_verified: verified, name: label })
      }).toString()
    })
  });
  assert.equal(response.status, 200, await response.clone().text());
  return (await response.json()) as { idToken: string; localId: string };
}

const post = (path: string, body: object, extra: Record<string, string> = {}) =>
  fetch(base + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Origin: base, ...extra },
    body: JSON.stringify(body)
  });

async function login(idToken: string) {
  return post("/api/auth/session", { idToken });
}

test("Google identity requires approval and permits passwordless one-time bootstrap", async () => {
  const [admin, applicant, rejected] = await Promise.all([
    google("admin"), google("applicant"), google("rejected")
  ]);
  const request = (idToken: string) => post("/api/auth/access-request", { idToken, intent: "request" });
  const noProfile = await login(applicant.idToken);
  assert.equal(noProfile.status, 403);
  assert.equal(noProfile.headers.get("set-cookie"), null);
  assert.equal((await request("not-a-token")).status, 401);
  const pending = await request(applicant.idToken);
  assert.equal(pending.status, 200);
  assert.equal((await pending.json()).status, "pending");
  assert.equal((await (await request(applicant.idToken)).json()).status, "pending");
  assert.equal((await request(rejected.idToken)).status, 200);
  assert.equal((await db.collection("accessRequests").where("status", "==", "pending").get()).size, 2);
  const decisions = "/api/admin/access-requests";
  assert.equal((await post(decisions, { uid: applicant.localId, decision: "approve" })).status, 401);

  const bootstrap = (idToken: string, key: string) =>
    post("/api/admin/bootstrap", { idToken }, { "X-Bootstrap-Token": key });
  assert.equal((await bootstrap(admin.idToken, "wrong-token")).status, 403);
  const secret = process.env.BOOTSTRAP_ADMIN_TOKEN ?? "local-test-bootstrap-token-32chars";
  assert.equal((await bootstrap(admin.idToken, secret)).status, 201);
  assert.equal((await bootstrap(rejected.idToken, secret)).status, 409);
  const adminLogin = await login(admin.idToken);
  assert.equal(adminLogin.status, 200);
  const cookie = adminLogin.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const asAdmin = { Cookie: cookie };
  const listed = await fetch(base + decisions, { headers: asAdmin });
  assert.equal(listed.status, 200);
  assert.equal((await listed.json()).requests.length, 2);

  const approvals = await Promise.all([
    post(decisions, { uid: applicant.localId, decision: "approve" }, asAdmin),
    post(decisions, { uid: applicant.localId, decision: "approve" }, asAdmin)
  ]);
  assert.deepEqual(approvals.map((response) => response.status).sort(), [200, 409]);
  const approved = await login(applicant.idToken);
  assert.equal(approved.status, 200);
  assert.equal((await approved.json()).user.role, "coordinator");
  const applicantCookie = approved.headers.get("set-cookie")?.split(";")[0];
  assert.ok(applicantCookie);
  assert.equal((await post(decisions, { uid: rejected.localId, decision: "approve" }, { Cookie: applicantCookie })).status, 403);

  assert.equal((await post(decisions, { uid: rejected.localId, decision: "reject" }, asAdmin)).status, 200);
  assert.equal((await (await request(rejected.idToken)).json()).status, "rejected");
  assert.equal((await login(rejected.idToken)).status, 403);
  assert.equal((await db.collection("userProfiles").doc(rejected.localId).get()).exists, false);
});

test("Google access rejects invalid identities and unauthorized decisions without changing stored data", async () => {
  const requestPath = "/api/auth/access-request", decisions = "/api/admin/access-requests";
  const unverified = await google("unverified", false);
  assert.equal((await post(requestPath, {idToken: unverified.idToken,intent:"request"})).status,401);
  const applicant = await google("extra");
  const payload={idToken:applicant.idToken,intent:"request"};
  assert.equal((await post(requestPath,payload,{Origin:"https://other-origin.example.test"})).status,403);
  const status = await post(requestPath,{...payload,intent:"status"});
  assert.equal((await status.json()).status,"not-requested");
  assert.equal(status.headers.get("set-cookie"),null);
  assert.equal((await db.collection("accessRequests").doc(applicant.localId).get()).exists,false);
  const pending=await post(requestPath,payload);
  assert.equal(pending.headers.get("set-cookie"),null);
  assert.equal((await db.collection("userProfiles").doc(applicant.localId).get()).exists,false);
  const reqRef=db.collection("accessRequests").doc(applicant.localId);
  const before=(await reqRef.get()).data();
  const admin=await google("normal-admin");
  const profileRef=db.collection("userProfiles").doc(admin.localId);
  const profile={email:"admin@example.test",displayName:"Admin",role:"admin",active:true,coordinatorActive:false,privilegesUpdatedAtMs:0};
  await profileRef.set(profile);
  const logged=await login(admin.idToken); assert.equal(logged.status,200);
  const Cookie=logged.headers.get("set-cookie")!.split(";")[0];
  const headers={Cookie};
  assert.equal((await post(decisions,{uid:applicant.localId,decision:"approve",role:"admin"},headers)).status,403);
  assert.equal((await post(decisions,{uid:applicant.localId,decision:"approve"}, {...headers,Origin:"https://other-origin.example.test"})).status,403);
  await profileRef.update({moduleOverrides:{admin:false}});
  assert.equal((await post(decisions,{uid:applicant.localId,decision:"approve"},headers)).status,403);
  assert.equal((await fetch(base+decisions,{headers})).status,403);
  assert.deepEqual((await reqRef.get()).data(),before);
  await profileRef.update({moduleOverrides:{admin:true}});
  assert.equal((await post(decisions,{uid:applicant.localId,decision:"approve"},headers)).status,200);
  const approved=(await reqRef.get()).data();
  const targetRef=db.collection("userProfiles").doc(applicant.localId);
  const targetBefore=(await targetRef.get()).data();
  assert.equal((await post(decisions,{uid:applicant.localId,decision:"reject"},headers)).status,409);
  assert.deepEqual((await reqRef.get()).data(),approved);
  assert.deepEqual((await targetRef.get()).data(),targetBefore);
  await targetRef.update({active:false});
  assert.equal((await login(applicant.idToken)).status,403);
  assert.equal((await post(requestPath,payload)).status,409);
  const collision=await google("collision");
  await post(requestPath,{idToken:collision.idToken,intent:"request"});
  const collisionRef=db.collection("userProfiles").doc(collision.localId);
  await collisionRef.set({...profile,role:"coordinator",marker:"keep"});
  assert.equal((await post(decisions,{uid:collision.localId,decision:"approve"},headers)).status,409);
  assert.equal((await collisionRef.get()).data()!.marker,"keep");
  const rejected=await google("immutable-reject");
  await post(requestPath,{idToken:rejected.idToken,intent:"request"});
  assert.equal((await post(decisions,{uid:rejected.localId,decision:"reject"},headers)).status,200);
  const rejectedRef=db.collection("accessRequests").doc(rejected.localId);
  const rejectedBefore=(await rejectedRef.get()).data();
  assert.equal((await post(decisions,{uid:rejected.localId,decision:"approve"},headers)).status,409);
  await post(requestPath,{idToken:rejected.idToken,intent:"request"});
  assert.deepEqual((await rejectedRef.get()).data(),rejectedBefore);
});
