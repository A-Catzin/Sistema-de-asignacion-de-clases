// Dedicated loopback demo only. T26/AC40 synthetic scale load, p95 latency, and quota validation benchmark.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { validateSyntheticTestEnvironment } from "../src/domain/quality/ci-guardrails.ts";
import { evaluatePeakWeekQuotaScenario } from "../src/domain/operations/quota-calculator.ts";

async function resetEmulators({ firestoreHost, authHost, projectId }) {
  const [firestoreRes, authRes] = await Promise.all([
    fetch(
      `http://${firestoreHost}/emulator/v1/projects/${projectId}/databases/(default)/documents`,
      { method: "DELETE" }
    ),
    fetch(`http://${authHost}/emulator/v1/projects/${projectId}/accounts`, {
      method: "DELETE"
    })
  ]);
  if (!firestoreRes.ok) throw new Error(`Firestore reset failed: ${firestoreRes.status}`);
  if (!authRes.ok) throw new Error(`Auth reset failed: ${authRes.status}`);
}

async function waitForHealth(baseUrl, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // Server still starting.
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health`);
}

async function stopServer(child) {
  if (!child || child.exitCode !== null || child.killed) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Already exited.
      }
      resolve();
    }, 3000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      child.kill("SIGTERM");
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function commitOpsInBatches(db, ops, batchSize = 450, concurrency = 4) {
  const batches = [];
  for (let i = 0; i < ops.length; i += batchSize) {
    batches.push(ops.slice(i, i + batchSize));
  }
  for (let i = 0; i < batches.length; i += concurrency) {
    const slice = batches.slice(i, i + concurrency);
    await Promise.all(
      slice.map((chunk) => {
        const batch = db.batch();
        for (const op of chunk) {
          batch.set(db.collection(op.col).doc(op.id), op.data);
        }
        return batch.commit();
      })
    );
  }
}

async function signInSessionCookie(authHost, baseUrl, email, password) {
  const tokenRes = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-local-api-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true })
    }
  );
  assert.equal(tokenRes.status, 200, `signIn failed for ${email}`);
  const { idToken } = await tokenRes.json();
  const sessionRes = await fetch(`${baseUrl}/api/auth/session`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Requested-With": "XMLHttpRequest",
      Origin: baseUrl
    },
    body: JSON.stringify({ idToken })
  });
  assert.equal(sessionRes.status, 200, `session cookie creation failed for ${email}`);
  const cookie = sessionRes.headers
    .getSetCookie()
    .find((entry) => entry.startsWith("__session="));
  assert.ok(cookie);
  return cookie.split(";")[0];
}

function summarizeLatencies(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * (sorted.length - 1)))];
  return {
    count: sorted.length,
    p50Ms: Math.round(pick(50)),
    p95Ms: Math.round(pick(95)),
    maxMs: Math.round(sorted[sorted.length - 1])
  };
}

async function measureConcurrent(totalRequests, concurrency, fn) {
  const durations = [];
  const statuses = {};
  let cursor = 0;

  async function worker() {
    while (cursor < totalRequests) {
      const idx = cursor++;
      const t0 = performance.now();
      const status = await fn(idx);
      durations.push(performance.now() - t0);
      statuses[status] = (statuses[status] ?? 0) + 1;
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, totalRequests) }, () => worker()));
  return { ...summarizeLatencies(durations), statuses };
}

async function main() {
  const projectId = process.env.FIREBASE_PROJECT_ID || "demo-sistema-asignacion";
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
  const appHost = process.env.PLANNING_APP_HOST || "127.0.0.1:3100";
  const baseUrl = process.env.BASE_URL || `http://${appHost}`;
  const password = "BenchPassword123!";

  const runEnv = {
    ...process.env,
    FIREBASE_PROJECT_ID: projectId,
    GCLOUD_PROJECT: projectId,
    GOOGLE_CLOUD_PROJECT: projectId,
    METADATA_SERVER_DETECTION: "none",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: projectId,
    NEXT_PUBLIC_FIREBASE_API_KEY: "demo-local-api-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${projectId}.firebaseapp.com`,
    NEXT_PUBLIC_FIREBASE_APP_ID: "1:000000000000:web:localdemo",
    NEXT_PUBLIC_USE_FIREBASE_EMULATORS: "true",
    NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: authHost,
    NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST: firestoreHost,
    FIREBASE_AUTH_EMULATOR_HOST: authHost,
    FIRESTORE_EMULATOR_HOST: firestoreHost,
    BASE_URL: baseUrl,
    PLANNING_APP_HOST: appHost
  };

  const validation = validateSyntheticTestEnvironment(runEnv);
  if (!validation.ok) {
    console.error("Refusing to run T26 benchmark:", validation.errors);
    process.exit(1);
  }

  process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
  process.env.FIRESTORE_EMULATOR_HOST = firestoreHost;

  if (!existsSync(path.resolve(".next/BUILD_ID"))) {
    const buildRes = spawnSync("npm", ["run", "build"], { env: runEnv, stdio: "inherit" });
    if (buildRes.status !== 0) process.exit(buildRes.status ?? 1);
  }

  await resetEmulators({ firestoreHost, authHost, projectId });

  const app = getApps().length > 0 ? getApps()[0] : initializeApp({ projectId });
  const auth = getAuth(app);
  const db = getFirestore(app);
  const nowIso = new Date().toISOString();

  // Seed AC40 scale dataset: 30 users, 10 careers, 120 teachers, 50 classrooms, 200 subjects,
  // 1,100 groups (900 final + 200 draft), 5,500 groupSubjects, 5,500 active assignments.
  const seedStart = performance.now();
  const ops = [];

  const cycleId = "bench-cycle-2027-1";
  ops.push(
    {
      col: "academicCycles",
      id: cycleId,
      data: {
        id: cycleId,
        code: "2027-1",
        name: "Ciclo Benchmark 2027-1",
        status: "active",
        active: true,
        module1Dates: ["2027-02-06", "2027-02-13"],
        module2Dates: ["2027-03-06", "2027-03-13"],
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }
    },
    { col: "systemLocks", id: "activeAcademicCycle", data: { cycleId } },
    {
      col: "scheduleTemplates",
      id: "bench-tpl-esc-mat",
      data: {
        id: "bench-tpl-esc-mat",
        name: "Escolarizado Matutino",
        modality: "escolarizado",
        shift: "matutino",
        active: true,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }
    },
    {
      col: "teacherProfiles",
      id: "BENCH_GEN",
      data: { code: "BENCH_GEN", name: "Perfil General", active: true }
    }
  );

  // 13 weekly blocks (days 1-5, non-overlapping 60-min slots; blocks 0-4 used for seeded rows, 5-12 free for live writes)
  for (let b = 0; b < 13; b++) {
    const dayOfWeek = (b % 5) + 1;
    const slotInDay = Math.floor(b / 5);
    const startMinute = 420 + slotInDay * 60;
    const endMinute = startMinute + 60;
    const hh = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    ops.push({
      col: "scheduleBlocks",
      id: `bench-block-${b}`,
      data: {
        id: `bench-block-${b}`,
        templateId: "bench-tpl-esc-mat",
        modality: "escolarizado",
        shift: "matutino",
        dayOfWeek,
        startMinute,
        endMinute,
        startsAt: hh(startMinute),
        endsAt: hh(endMinute),
        module: 0,
        isCustom: false,
        active: true
      }
    });
  }

  // 30 users (1 superadmin, 2 admins, 10 career coordinators, 17 auxiliary staff)
  const userSpecs = [
    { email: "bench.super@demo.local", role: "superadmin", displayName: "Bench Superadmin" },
    { email: "bench.admin1@demo.local", role: "admin", displayName: "Bench Admin 1" },
    { email: "bench.admin2@demo.local", role: "admin", displayName: "Bench Admin 2" },
    ...Array.from({ length: 10 }, (_, c) => ({
      email: `bench.coord.${c}@demo.local`,
      role: "coordinator",
      displayName: `Bench Coord ${c}`,
      careerIndex: c
    })),
    ...Array.from({ length: 17 }, (_, i) => ({
      email: `bench.staff.${i}@demo.local`,
      role: "coordinator",
      displayName: `Bench Staff ${i}`
    }))
  ];

  const createdUsers = [];
  for (const spec of userSpecs) {
    const record = await auth.createUser({
      email: spec.email,
      password,
      displayName: spec.displayName
    });
    createdUsers.push({ ...spec, uid: record.uid });
    ops.push({
      col: "userProfiles",
      id: record.uid,
      data: {
        email: spec.email,
        displayName: spec.displayName,
        role: spec.role,
        active: true,
        coordinatorActive: spec.role === "coordinator",
        privilegesUpdatedAtMs: 0,
        createdAtIso: nowIso,
        updatedAtIso: nowIso
      }
    });
    if (spec.role === "coordinator") {
      ops.push({
        col: "coordinators",
        id: record.uid,
        data: {
          profileId: record.uid,
          name: spec.displayName,
          normalizedName: spec.displayName.toUpperCase(),
          active: true
        }
      });
    }
  }

  const coords = createdUsers.filter((u) => typeof u.careerIndex === "number");

  // 10 careers, 50 classrooms, 200 subjects, 120 teachers
  for (let c = 0; c < 10; c++) {
    const careerId = `bench-career-${c}`;
    const coordUid = coords[c].uid;
    ops.push(
      {
        col: "careers",
        id: careerId,
        data: {
          id: careerId,
          code: `CAR${String(c + 1).padStart(2, "0")}`,
          name: `Carrera Benchmark ${c + 1}`,
          active: true
        }
      },
      {
        col: "coordinatorCareers",
        id: `${coordUid}__${careerId}`,
        data: { coordinatorId: coordUid, careerId }
      }
    );

    for (let r = 0; r < 5; r++) {
      const roomId = `bench-room-${c}-${r}`;
      ops.push({
        col: "classrooms",
        id: roomId,
        data: { id: roomId, name: `Aula ${c + 1}-${r + 1}`, active: true }
      });
    }

    for (let s = 0; s < 20; s++) {
      const subjectId = `bench-subj-${c}-${s}`;
      ops.push({
        col: "subjects",
        id: subjectId,
        data: {
          id: subjectId,
          careerId,
          code: `C${c}M${String(s + 1).padStart(2, "0")}`,
          name: `Materia ${c + 1}-${s + 1}`,
          quarter: (s % 4) + 1,
          defaultHoursHundredths: 400,
          active: true
        }
      });
    }

    for (let t = 0; t < 12; t++) {
      const teacherId = `bench-teacher-${c}-${t}`;
      ops.push(
        {
          col: "teachers",
          id: teacherId,
          data: {
            id: teacherId,
            name: `Docente ${c + 1}-${t + 1}`,
            email: `docente.${c}.${t}@demo.local`,
            maxHoursHundredths: 4000,
            responsibleCoordinatorId: coordUid,
            active: true
          }
        },
        {
          col: "coordinatorTeachers",
          id: `${coordUid}__${teacherId}`,
          data: { coordinatorId: coordUid, teacherId }
        }
      );
    }
  }

  // Extra isolated resources for live peak concurrent writes (15 disjoint + 6 contended)
  const writeCoord = coords[0];
  const writeCareerId = "bench-career-0";
  const disjointWriteTargets = [];
  for (let i = 0; i < 15; i++) {
    const gId = `bench-write-group-${i}`;
    const tId = `bench-write-teacher-${i}`;
    const rId = `bench-write-room-${i}`;
    const sId = "bench-subj-0-0";
    ops.push(
      {
        col: "teachers",
        id: tId,
        data: {
          id: tId,
          name: `Docente Write ${i}`,
          maxHoursHundredths: 2000,
          responsibleCoordinatorId: writeCoord.uid,
          active: true
        }
      },
      {
        col: "coordinatorTeachers",
        id: `${writeCoord.uid}__${tId}`,
        data: { coordinatorId: writeCoord.uid, teacherId: tId }
      },
      {
        col: "classrooms",
        id: rId,
        data: { id: rId, name: `Aula Write ${i}`, active: true }
      },
      {
        col: "groups",
        id: gId,
        data: {
          id: gId,
          careerId: writeCareerId,
          cycleId,
          name: `WRITE-${i}`,
          quarter: 1,
          modality: "escolarizado",
          shift: "matutino",
          classroomId: rId,
          status: "draft"
        }
      },
      {
        col: "groupSubjects",
        id: `${gId}__${sId}`,
        data: {
          id: `${gId}__${sId}`,
          groupId: gId,
          subjectId: sId,
          subjectCode: "C0M01",
          plannedHoursHundredths: 400,
          status: "active"
        }
      }
    );
    disjointWriteTargets.push({ groupId: gId, teacherId: tId, classroomId: rId, subjectId: sId });
  }

  // 1,100 groups across 10 careers (110/career: 90 final + 20 draft) + 5,500 groupSubjects + 5,500 active assignments
  const sampleFinalGroupIds = [];
  const sampleDraftGroupIds = [];
  for (let c = 0; c < 10; c++) {
    const careerId = `bench-career-${c}`;
    for (let g = 0; g < 110; g++) {
      const groupId = `bench-grp-${c}-${String(g).padStart(3, "0")}`;
      const status = g < 90 ? "final" : "draft";
      const classroomId = `bench-room-${c}-${g % 5}`;
      if (g < 3) sampleFinalGroupIds.push(groupId);
      if (g === 90) sampleDraftGroupIds.push({ careerId, groupId });

      ops.push({
        col: "groups",
        id: groupId,
        data: {
          id: groupId,
          careerId,
          cycleId,
          name: `G${c + 1}-${String(g + 1).padStart(3, "0")}`,
          quarter: (g % 4) + 1,
          modality: "escolarizado",
          shift: "matutino",
          classroomId,
          status
        }
      });

      for (let m = 0; m < 5; m++) {
        const subjectId = `bench-subj-${c}-${m}`;
        const teacherId = `bench-teacher-${c}-${(g + m) % 12}`;
        const blockIdx = m; // blocks 0..4
        const dayOfWeek = (blockIdx % 5) + 1;
        const startMinute = 420;
        const endMinute = 480;
        ops.push(
          {
            col: "groupSubjects",
            id: `${groupId}__${subjectId}`,
            data: {
              id: `${groupId}__${subjectId}`,
              groupId,
              subjectId,
              subjectCode: `C${c}M0${m + 1}`,
              plannedHoursHundredths: 200,
              status: "active"
            }
          },
          {
            col: "assignments",
            id: `bench-asg-${c}-${g}-${m}`,
            data: {
              id: `bench-asg-${c}-${g}-${m}`,
              groupId,
              careerId,
              cycleId,
              groupSubjectId: `${groupId}__${subjectId}`,
              subjectId,
              subjectCode: `C${c}M0${m + 1}`,
              teacherId,
              teacherName: `Docente ${c + 1}-${((g + m) % 12) + 1}`,
              scheduleBlockId: `bench-block-${blockIdx}`,
              classroomId,
              explicitClassroomId: classroomId,
              assignedHoursHundredths: 200,
              dayOfWeek,
              startMinute,
              endMinute,
              module: 0,
              moduleDates: [],
              status: "active",
              createdAtIso: nowIso
            }
          }
        );
      }
    }
  }

  await commitOpsInBatches(db, ops);
  const seedDurationMs = Math.round(performance.now() - seedStart);

  // Start production Next.js server on loopback
  const [hostname, port] = appHost.split(":");
  const nextServer = spawn(
    "node",
    ["node_modules/next/dist/bin/next", "start", "--hostname", hostname, "--port", port],
    { env: runEnv, stdio: ["ignore", "pipe", "pipe"] }
  );

  try {
    await waitForHealth(baseUrl);

    const adminCookie = await signInSessionCookie(authHost, baseUrl, "bench.admin1@demo.local", password);
    const coordCookies = await Promise.all(
      coords.map((c) => signInSessionCookie(authHost, baseUrl, c.email, password))
    );

    // Warmup
    await fetch(`${baseUrl}/api/schedules/defined`, { headers: { Cookie: coordCookies[0] } });

    // 1. Habitual concurrency = 6 simultaneous users
    const habitualMetrics = {
      definedSchedulesList: await measureConcurrent(30, 6, async (i) => {
        const res = await fetch(`${baseUrl}/api/schedules/defined`, {
          headers: { Cookie: coordCookies[i % coordCookies.length] }
        });
        return res.status;
      }),
      definedScheduleDetail: await measureConcurrent(30, 6, async (i) => {
        const groupId = sampleFinalGroupIds[i % sampleFinalGroupIds.length];
        const res = await fetch(`${baseUrl}/api/schedules/defined?groupId=${groupId}`, {
          headers: { Cookie: coordCookies[i % coordCookies.length] }
        });
        return res.status;
      }),
      workScheduleGroup: await measureConcurrent(30, 6, async (i) => {
        const sample = sampleDraftGroupIds[i % sampleDraftGroupIds.length];
        const res = await fetch(
          `${baseUrl}/api/schedules/work?careerId=${sample.careerId}&kind=group&resourceId=${sample.groupId}`,
          { headers: { Cookie: coordCookies[i % coordCookies.length] } }
        );
        return res.status;
      }),
      coordinatorTeachersScoped: await measureConcurrent(18, 6, async (i) => {
        const res = await fetch(`${baseUrl}/api/teachers`, {
          headers: { Cookie: coordCookies[i % coordCookies.length] }
        });
        return res.status;
      }),
      coordinatorReportByGroup: await measureConcurrent(18, 6, async (i) => {
        const sample = sampleDraftGroupIds[i % sampleDraftGroupIds.length];
        const res = await fetch(`${baseUrl}/api/reportes?groupId=${sample.groupId}`, {
          headers: { Cookie: coordCookies[i % coordCookies.length] }
        });
        return res.status;
      }),
      coordinatorReportCareer: await measureConcurrent(12, 6, async (i) => {
        const res = await fetch(`${baseUrl}/api/reportes`, {
          headers: { Cookie: coordCookies[i % coordCookies.length] }
        });
        return res.status;
      }),
      coordinatorIncompleteData: await measureConcurrent(12, 6, async (i) => {
        const res = await fetch(`${baseUrl}/api/datos-incompletos`, {
          headers: { Cookie: coordCookies[i % coordCookies.length] }
        });
        return res.status;
      }),
      adminGlobalReportFullUniversity: await measureConcurrent(2, 1, async () => {
        const res = await fetch(`${baseUrl}/api/reportes`, {
          headers: { Cookie: adminCookie }
        });
        return res.status;
      })
    };

    // 2. Peak concurrency = 15 simultaneous users (AC40 10-20 peak burst)
    const peakMixedReads = await measureConcurrent(30, 15, async (i) => {
      const cIdx = i % coordCookies.length;
      const cookie = coordCookies[cIdx];
      const mod = i % 3;
      const url =
        mod === 0
          ? `${baseUrl}/api/schedules/defined`
          : mod === 1
            ? `${baseUrl}/api/teachers`
            : `${baseUrl}/api/reportes?groupId=${sampleDraftGroupIds[cIdx].groupId}`;
      const res = await fetch(url, { headers: { Cookie: cookie } });
      return res.status;
    });

    const peakDisjointWrites = await measureConcurrent(15, 15, async (i) => {
      const target = disjointWriteTargets[i];
      const res = await fetch(`${baseUrl}/api/assignments`, {
        method: "POST",
        headers: {
          Cookie: coordCookies[0],
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
          Origin: baseUrl
        },
        body: JSON.stringify({
          action: "create",
          groupId: target.groupId,
          subjectId: target.subjectId,
          teacherId: target.teacherId,
          scheduleBlockId: "bench-block-6",
          classroomId: target.classroomId,
          assignedHoursHundredths: 200
        })
      });
      return res.status;
    });

    // 6 contended writes on the SAME classroom and block -> must yield 1x201, 5x409, 0x500
    const contestedRoomId = disjointWriteTargets[0].classroomId;
    const peakContendedWrites = await measureConcurrent(6, 6, async (i) => {
      const target = disjointWriteTargets[i + 1];
      const res = await fetch(`${baseUrl}/api/assignments`, {
        method: "POST",
        headers: {
          Cookie: coordCookies[0],
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
          Origin: baseUrl
        },
        body: JSON.stringify({
          action: "create",
          groupId: target.groupId,
          subjectId: target.subjectId,
          teacherId: target.teacherId,
          scheduleBlockId: "bench-block-7",
          classroomId: contestedRoomId,
          assignedHoursHundredths: 200
        })
      });
      return res.status;
    });

    // Assertions: zero 500s across all benchmarks, 15/15 disjoint 201, 1x201 + 5x409 on contention
    for (const [name, metric] of Object.entries(habitualMetrics)) {
      assert.equal(metric.statuses["500"] ?? 0, 0, `${name} produced HTTP 500`);
      assert.equal(metric.statuses["200"], metric.count, `${name} did not return 100% HTTP 200`);
    }
    assert.equal(peakMixedReads.statuses["200"], 30, "peakMixedReads did not return 30/30 HTTP 200");
    assert.equal(peakDisjointWrites.statuses["201"], 15, "peakDisjointWrites did not return 15/15 HTTP 201");
    assert.equal(peakContendedWrites.statuses["201"], 1, "peakContendedWrites must confirm exactly 1");
    assert.equal(peakContendedWrites.statuses["409"], 5, "peakContendedWrites must reject 5 with 409");
    assert.equal(peakContendedWrites.statuses["500"] ?? 0, 0, "peakContendedWrites must have zero 500s");

    const quota1000FiveDays = evaluatePeakWeekQuotaScenario({
      activeGroups: 1000,
      avgBlocksPerGroup: 13,
      peakWindowDays: 5,
      mutationChurnRatio: 0.25,
      totalUsers: 30,
      habitualConcurrentUsers: 6,
      peakConcurrentUsers: 15,
      coordinatorsCount: 10,
      dailyScopedPageLoadsPerCoordinator: 6,
      avgReadsPerScopedCoordinatorLoad: 350,
      dailyAdminGlobalReportLoads: 0,
      dailyDefinedScheduleLookups: 40
    });
    const quota1300SevenDays = evaluatePeakWeekQuotaScenario({
      activeGroups: 1300,
      avgBlocksPerGroup: 13,
      peakWindowDays: 7,
      mutationChurnRatio: 0.25,
      totalUsers: 30,
      habitualConcurrentUsers: 6,
      peakConcurrentUsers: 20,
      coordinatorsCount: 10,
      dailyScopedPageLoadsPerCoordinator: 6,
      avgReadsPerScopedCoordinatorLoad: 350,
      dailyAdminGlobalReportLoads: 0,
      dailyDefinedScheduleLookups: 50
    });

    const summary = {
      dataset: {
        users: 30,
        careers: 10,
        teachers: 120,
        classrooms: 50,
        subjects: 200,
        groups: 1100,
        groupSubjects: 5500,
        activeAssignments: 5500,
        totalSeededDocs: ops.length,
        seedDurationMs
      },
      habitualConcurrency6: habitualMetrics,
      peakConcurrency15: {
        mixedReads30: peakMixedReads,
        disjointWrites15: peakDisjointWrites,
        contendedWrites6: peakContendedWrites
      },
      quotaModels: {
        groups1000FiveDays: quota1000FiveDays.firestore,
        groups1300SevenDays: quota1300SevenDays.firestore
      }
    };

    console.log("\n=== T26 BENCHMARK RESULTS (LOCAL LOOPBACK EMULATOR) ===");
    console.log(JSON.stringify(summary, null, 2));
  } finally {
    await stopServer(nextServer);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : String(err));
  process.exit(1);
});
