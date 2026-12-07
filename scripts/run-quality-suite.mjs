import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import {
  E2E_SUITE_STEPS,
  INTEGRATION_SUITE_STEPS,
  validateSyntheticTestEnvironment
} from "../src/domain/quality/ci-guardrails.ts";

const require = createRequire(import.meta.url);

function parseArgs(argv) {
  let mode = "all";
  let withBuild = false;
  let onlyId = null;

  for (const arg of argv) {
    if (arg.startsWith("--mode=")) {
      mode = arg.slice("--mode=".length);
    } else if (arg.startsWith("--only=")) {
      onlyId = arg.slice("--only=".length).trim();
    } else if (arg === "--with-build") {
      withBuild = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (mode !== "integration" && mode !== "e2e" && mode !== "all") {
    throw new Error(`Invalid --mode="${mode}". Expected integration, e2e, or all.`);
  }

  return { mode, withBuild, onlyId };
}

function resolvePlaywrightModule(env) {
  if (env.PLAYWRIGHT_MODULE) {
    return env.PLAYWRIGHT_MODULE;
  }

  try {
    return path.dirname(require.resolve("playwright/package.json"));
  } catch {
    // Fall through to local npx cache discovery.
  }

  const npxRoot = path.join(homedir(), ".npm", "_npx");
  if (existsSync(npxRoot)) {
    for (const entry of readdirSync(npxRoot)) {
      const candidate = path.join(npxRoot, entry, "node_modules", "playwright");
      if (existsSync(path.join(candidate, "package.json"))) {
        return candidate;
      }
    }
  }

  return null;
}

function resolveChromiumPath(env) {
  if (env.CHROMIUM_PATH) {
    return env.CHROMIUM_PATH;
  }

  for (const candidate of [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser"
  ]) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return undefined;
}

async function waitForHealth(baseUrl, timeoutMs = 25000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch {
      // Server still booting.
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health to respond 200.`);
}

// Emulator resets are idempotent, so a network failure is retried once.
// The underlying cause is logged because fetch only reports "fetch failed".
async function deleteWithRetry(url) {
  try {
    return await fetch(url, { method: "DELETE" });
  } catch (error) {
    const cause = error?.cause?.code ?? error?.cause?.message ?? String(error?.cause ?? error);
    console.warn(`[RESET] DELETE ${url} failed (${cause}); retrying once...`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    return fetch(url, { method: "DELETE" });
  }
}

async function resetEmulators({ firestoreHost, authHost, projectId }) {
  const [firestoreRes, authRes] = await Promise.all([
    deleteWithRetry(
      `http://${firestoreHost}/emulator/v1/projects/${projectId}/databases/(default)/documents`
    ),
    deleteWithRetry(`http://${authHost}/emulator/v1/projects/${projectId}/accounts`)
  ]);

  if (!firestoreRes.ok) {
    throw new Error(`Firestore emulator reset failed with HTTP ${firestoreRes.status}`);
  }
  if (!authRes.ok) {
    throw new Error(`Auth emulator reset failed with HTTP ${authRes.status}`);
  }
}

async function stopServer(child) {
  if (!child || child.exitCode !== null || child.killed) return;

  await new Promise((resolve) => {
    const forceTimer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        // Already exited.
      }
      resolve();
    }, 3000);

    child.once("exit", () => {
      clearTimeout(forceTimer);
      resolve();
    });

    try {
      child.kill("SIGTERM");
    } catch {
      clearTimeout(forceTimer);
      resolve();
    }
  });
}

function runStep(step, env) {
  const start = Date.now();
  const result = spawnSync(step.command, [...step.args], {
    env,
    stdio: "inherit"
  });
  const elapsedMs = Date.now() - start;

  if (result.status !== 0) {
    console.error(`[FAIL] ${step.id} (${elapsedMs}ms) — ${step.label}`);
    process.exitCode = result.status ?? 1;
    return false;
  }

  console.log(`[PASS] ${step.id} (${elapsedMs}ms) — ${step.label}`);
  return true;
}

async function main() {
  const { mode, withBuild, onlyId } = parseArgs(process.argv.slice(2));

  const projectId = process.env.FIREBASE_PROJECT_ID || "demo-sistema-asignacion";
  const publicProjectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || projectId;
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
  const appHost = process.env.PLANNING_APP_HOST || "127.0.0.1:3100";
  const baseUrl = process.env.BASE_URL || `http://${appHost}`;

  const runEnv = {
    ...process.env,
    FIREBASE_PROJECT_ID: projectId,
    GCLOUD_PROJECT: projectId,
    GOOGLE_CLOUD_PROJECT: projectId,
    METADATA_SERVER_DETECTION: "none",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: publicProjectId,
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "demo-local-api-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN:
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || `${publicProjectId}.firebaseapp.com`,
    NEXT_PUBLIC_FIREBASE_APP_ID:
      process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:000000000000:web:localdemo",
    NEXT_PUBLIC_USE_FIREBASE_EMULATORS: "true",
    NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST:
      process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST || authHost,
    NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST:
      process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST || firestoreHost,
    FIREBASE_AUTH_EMULATOR_HOST: authHost,
    FIRESTORE_EMULATOR_HOST: firestoreHost,
    BOOTSTRAP_ADMIN_TOKEN:
      process.env.BOOTSTRAP_ADMIN_TOKEN || "local-test-bootstrap-token-32chars",
    BASE_URL: baseUrl,
    PLANNING_APP_HOST: appHost
  };

  const validation = validateSyntheticTestEnvironment(runEnv);
  if (!validation.ok) {
    console.error("Refusing to run synthetic quality suite:");
    for (const err of validation.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }

  const allStepsForMode =
    mode === "integration"
      ? INTEGRATION_SUITE_STEPS
      : mode === "e2e"
        ? E2E_SUITE_STEPS
        : [...INTEGRATION_SUITE_STEPS, ...E2E_SUITE_STEPS];

  const steps = onlyId ? allStepsForMode.filter((s) => s.id === onlyId) : allStepsForMode;
  if (steps.length === 0) {
    console.error(`No quality suite steps matched --mode=${mode}${onlyId ? ` --only=${onlyId}` : ""}.`);
    process.exit(1);
  }

  if (mode === "e2e" || mode === "all") {
    const playwrightModule = resolvePlaywrightModule(runEnv);
    if (!playwrightModule) {
      console.error(
        "Playwright module not found. Set PLAYWRIGHT_MODULE or install playwright before running E2E suites."
      );
      process.exit(1);
    }
    runEnv.PLAYWRIGHT_MODULE = playwrightModule;

    const chromiumPath = resolveChromiumPath(runEnv);
    if (chromiumPath) {
      runEnv.CHROMIUM_PATH = chromiumPath;
    }
  }

  if (withBuild || !existsSync(path.resolve(".next/BUILD_ID"))) {
    console.log("[BUILD] Running next build with synthetic emulator NEXT_PUBLIC_* environment...");
    const buildRes = spawnSync("npm", ["run", "build"], {
      env: runEnv,
      stdio: "inherit"
    });
    if (buildRes.status !== 0) {
      process.exit(buildRes.status ?? 1);
    }
  }

  const [hostname, port] = appHost.split(":");
  const nextServer = spawn(
    "node",
    ["node_modules/next/dist/bin/next", "start", "--hostname", hostname, "--port", port],
    {
      env: runEnv,
      stdio: ["ignore", "pipe", "pipe"]
    }
  );

  let serverLogs = "";
  const appendLog = (chunk) => {
    serverLogs = (serverLogs + chunk.toString()).slice(-8000);
  };
  nextServer.stdout.on("data", appendLog);
  nextServer.stderr.on("data", appendLog);

  const handleSignal = async (signal) => {
    await stopServer(nextServer);
    process.exit(signal === "SIGINT" ? 130 : 143);
  };
  process.once("SIGINT", () => void handleSignal("SIGINT"));
  process.once("SIGTERM", () => void handleSignal("SIGTERM"));

  try {
    await waitForHealth(baseUrl);
    console.log(
      `[READY] Next.js server listening on ${baseUrl} (running ${steps.length} isolated steps)...`
    );

    let passed = 0;
    for (const step of steps) {
      if (step.resetBefore) {
        await resetEmulators({ firestoreHost, authHost, projectId });
      }
      const ok = runStep(step, runEnv);
      if (!ok) {
        if (serverLogs.trim().length > 0) {
          console.error("--- Recent Next.js server output ---\n" + serverLogs);
        }
        return;
      }
      passed += 1;
    }

    console.log(`[SUMMARY] All ${passed}/${steps.length} emulator quality steps passed.`);
  } finally {
    await stopServer(nextServer);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exit(1);
});
