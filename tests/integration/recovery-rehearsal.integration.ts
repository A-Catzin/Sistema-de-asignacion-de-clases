import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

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
const db = getFirestore(app);

async function snapshotCounts(): Promise<Record<string, number>> {
  const cols = await db.listCollections();
  const counts: Record<string, number> = {};
  for (const col of cols.sort((a, b) => a.id.localeCompare(b.id))) {
    const snap = await col.get();
    counts[col.id] = snap.size;
  }
  return counts;
}

test("T28 isolated backup, verification, destructive incident, and full restore rehearsal (AC39)", async () => {
  const env = {
    ...process.env,
    FIREBASE_AUTH_EMULATOR_HOST: authEmulatorHost,
    FIRESTORE_EMULATOR_HOST: firestoreEmulatorHost,
    FIREBASE_PROJECT_ID: projectId
  };

  // 1. Seed a clean synthetic dataset in the isolated emulator.
  execFileSync("node", ["scripts/seed-emulator.ts"], { env, stdio: "pipe" });

  const baselineCounts = await snapshotCounts();
  assert.ok((baselineCounts.userProfiles ?? 0) >= 3, "Baseline must contain seeded userProfiles");
  assert.ok((baselineCounts.careers ?? 0) >= 1, "Baseline must contain seeded careers");
  assert.ok((baselineCounts.groups ?? 0) >= 1, "Baseline must contain seeded groups");
  assert.ok((baselineCounts.assignments ?? 0) >= 1, "Baseline must contain seeded assignments");
  assert.ok((baselineCounts.coordinatorCareers ?? 0) >= 1, "Baseline must contain coordinatorCareers");

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "tup-t28-rehearsal-"));
  const backupPath = path.join(tempDir, "backup-rehearsal.json.gz");

  try {
    // 2. Export logical backup (.json.gz) using $0-compatible Admin SDK tool.
    const exportStdout = execFileSync(
      "node",
      ["scripts/backup-restore.ts", "export", `--project=${projectId}`, `--out=${backupPath}`],
      { env, encoding: "utf8" }
    );
    const exportSummary = JSON.parse(exportStdout) as {
      documentCount: number;
      sha256: string;
      bytes: number;
    };
    assert.ok(exportSummary.documentCount > 0, "Backup must contain documents");
    assert.match(exportSummary.sha256, /^[0-9a-f]{64}$/);
    assert.ok(exportSummary.bytes > 0);

    // 3. Verify integrity (SHA-256 + counts + schema).
    const verifyStdout = execFileSync(
      "node",
      ["scripts/backup-restore.ts", "verify", `--in=${backupPath}`],
      { env, encoding: "utf8" }
    );
    const verifySummary = JSON.parse(verifyStdout) as { ok: boolean; sha256: string; warnings: string[] };
    assert.equal(verifySummary.ok, true);
    assert.equal(verifySummary.sha256, exportSummary.sha256);
    assert.deepEqual(verifySummary.warnings, []);

    // 4. Verify fail-closed guard rejects restore without matching --confirm-restore.
    let guardFailed = false;
    try {
      execFileSync(
        "node",
        ["scripts/backup-restore.ts", "restore", `--in=${backupPath}`, `--project=${projectId}`],
        { env, stdio: "pipe" }
      );
    } catch {
      guardFailed = true;
    }
    assert.equal(guardFailed, true, "Restore without --confirm-restore must fail closed");

    // 5. Simulate destructive incident: wipe critical collections and inject a rogue document.
    for (const colName of ["assignments", "groups", "userProfiles", "coordinatorCareers"]) {
      const snap = await db.collection(colName).get();
      const batch = db.batch();
      for (const doc of snap.docs) {
        batch.delete(doc.ref);
      }
      await batch.commit();
    }
    await db.collection("careers").doc("rogue-after-incident").set({
      code: "ROGUE",
      name: "Corrupted record",
      active: true
    });

    assert.equal((await db.collection("assignments").get()).size, 0);
    assert.equal((await db.collection("userProfiles").get()).size, 0);
    assert.equal((await db.collection("careers").doc("rogue-after-incident").get()).exists, true);

    // 6. Execute full restore with --wipe-existing and measure recovery duration.
    const restoreStdout = execFileSync(
      "node",
      [
        "scripts/backup-restore.ts",
        "restore",
        `--in=${backupPath}`,
        `--project=${projectId}`,
        `--confirm-restore=${projectId}`,
        "--wipe-existing"
      ],
      { env, encoding: "utf8" }
    );
    const restoreSummary = JSON.parse(restoreStdout) as {
      ok: boolean;
      restoredCount: number;
      durationMs: number;
    };
    assert.equal(restoreSummary.ok, true);
    assert.equal(restoreSummary.restoredCount, exportSummary.documentCount);

    // 7. Verify exact collection counts and removal of rogue post-incident data.
    const restoredCounts = await snapshotCounts();
    assert.deepEqual(restoredCounts, baselineCounts);
    assert.equal((await db.collection("careers").doc("rogue-after-incident").get()).exists, false);

    // 8. Verify referential integrity (assignments -> groups -> careers/cycles) and access scopes.
    const [groupsSnap, assignmentsSnap, careersSnap, cyclesSnap, profilesSnap, coordCareersSnap] =
      await Promise.all([
        db.collection("groups").get(),
        db.collection("assignments").get(),
        db.collection("careers").get(),
        db.collection("academicCycles").get(),
        db.collection("userProfiles").get(),
        db.collection("coordinatorCareers").get()
      ]);

    const careerIds = new Set(careersSnap.docs.map((d) => d.id));
    const cycleIds = new Set(cyclesSnap.docs.map((d) => d.id));
    const groupIds = new Set(groupsSnap.docs.map((d) => d.id));
    const profileIds = new Set(profilesSnap.docs.map((d) => d.id));

    for (const groupDoc of groupsSnap.docs) {
      const data = groupDoc.data();
      assert.ok(careerIds.has(String(data.careerId)), `Group ${groupDoc.id} missing career`);
      assert.ok(cycleIds.has(String(data.cycleId)), `Group ${groupDoc.id} missing cycle`);
    }
    for (const asgDoc of assignmentsSnap.docs) {
      const data = asgDoc.data();
      assert.ok(groupIds.has(String(data.groupId)), `Assignment ${asgDoc.id} missing group`);
    }
    for (const scopeDoc of coordCareersSnap.docs) {
      const data = scopeDoc.data();
      assert.ok(profileIds.has(String(data.coordinatorId)), `Scope ${scopeDoc.id} missing coordinator`);
      assert.ok(careerIds.has(String(data.careerId)), `Scope ${scopeDoc.id} missing career`);
    }

    const roles = new Set(profilesSnap.docs.map((d) => String(d.data().role)));
    assert.ok(roles.has("admin"), "Restored profiles must retain admin access");
    assert.ok(roles.has("coordinator"), "Restored profiles must retain coordinator access");

    console.log(
      JSON.stringify({
        rehearsal: "T28_PASS",
        restoredDocuments: restoreSummary.restoredCount,
        collections: Object.keys(restoredCounts).length,
        restoreDurationMs: restoreSummary.durationMs
      })
    );
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
