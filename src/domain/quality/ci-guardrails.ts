export type QualitySuiteStep = Readonly<{
  id: string;
  label: string;
  command: "node";
  args: readonly string[];
  resetBefore: true;
}>;

export type SyntheticEnvValidationResult = Readonly<{
  ok: boolean;
  errors: readonly string[];
}>;

const LOOPBACK_HOSTPORT_PATTERN = /^(?:127\.0\.0\.1|localhost|\[::1\]):[1-9]\d{0,4}$/;
const DEMO_PROJECT_ID_PATTERN = /^demo-[a-z0-9-]+$/;

export const FORBIDDEN_PRODUCTION_CREDENTIAL_VARS = [
  "GOOGLE_APPLICATION_CREDENTIALS",
  "FIREBASE_SERVICE_ACCOUNT_KEY",
  "FIREBASE_TOKEN"
] as const;

export const INTEGRATION_SUITE_STEPS: readonly QualitySuiteStep[] = [
  {
    id: "auth-session",
    label: "T07/T08 Auth, server session cookies, CSRF & revocation",
    command: "node",
    args: ["tests/integration/auth-session.integration.ts"],
    resetBefore: true
  },
  {
    id: "google-access",
    label: "Google sign-in, passwordless bootstrap and reviewed access requests",
    command: "node",
    args: ["tests/integration/google-access.integration.ts"],
    resetBefore: true
  },
  {
    id: "bootstrap-accounts",
    label: "T23 Controlled initial admin bootstrap & concurrency lock",
    command: "node",
    args: ["tests/integration/bootstrap-and-accounts.integration.ts"],
    resetBefore: true
  },
  {
    id: "provisioning-scope",
    label: "T09/T10/T11 Admin provisioning, RBAC scope & atomic audit",
    command: "node",
    args: ["tests/integration/provisioning-and-scope.integration.ts"],
    resetBefore: true
  },
  {
    id: "superadmin-modules",
    label: "RF-04b Superadmin hierarchy & per-role/per-user module access",
    command: "node",
    args: ["tests/integration/superadmin-modules.integration.ts"],
    resetBefore: true
  },
  {
    id: "academic-offer",
    label: "T12 Academic offer catalog, subject codes & scope",
    command: "node",
    args: ["tests/integration/academic-offer.integration.ts"],
    resetBefore: true
  },
  {
    id: "teachers-load",
    label: "T13 Teachers catalog, maxHours floor & AC31 breakdown",
    command: "node",
    args: ["tests/integration/teachers-and-load.integration.ts"],
    resetBefore: true
  },
  {
    id: "schedules-classrooms",
    label: "T14 Classrooms, schedule templates, blocks & modules 0|1|2",
    command: "node",
    args: ["tests/integration/schedules-and-classrooms.integration.ts"],
    resetBefore: true
  },
  {
    id: "planning-assignments-cohorts",
    label: "T15-T18 Planning, assignments, concurrency & cohorts",
    command: "node",
    args: [
      "--test",
      "--test-name-pattern=^(T15|AC26|T16|T17|T18)",
      "tests/integration/planning-persistence.integration.ts"
    ],
    resetBefore: true
  },
  {
    id: "cycle-activation",
    label: "T19 Cycle activation & idempotent cohort advancement",
    command: "node",
    args: [
      "--test",
      "--test-name-pattern=^T19",
      "tests/integration/planning-persistence.integration.ts"
    ],
    resetBefore: true
  },
  {
    id: "schedules-views",
    label: "T20 Defined university schedules & scoped work schedules",
    command: "node",
    args: [
      "--test",
      "--test-name-pattern=^T20",
      "tests/integration/planning-persistence.integration.ts"
    ],
    resetBefore: true
  },
  {
    id: "reports-csv",
    label: "T21 Scoped reports, 10-column CSV & incomplete-data audit",
    command: "node",
    args: ["tests/integration/reports-and-incomplete.integration.ts"],
    resetBefore: true
  },
  {
    id: "clean-initialization",
    label: "T24 Idempotent clean synthetic seed & zero duplicates",
    command: "node",
    args: ["tests/integration/clean-initialization.integration.ts"],
    resetBefore: true
  }
];

export const E2E_SUITE_STEPS: readonly QualitySuiteStep[] = [
  {
    id: "e2e-planning",
    label: "E2E Chromium desktop/mobile planning, cohorts, cycles & schedules (T15-T20)",
    command: "node",
    args: ["--test", "tests/browser/planning.smoke.mjs"],
    resetBefore: true
  },
  {
    id: "e2e-reports-superadmin",
    label: "E2E Chromium desktop/mobile login, reports/CSV & superadmin module access (T21-T24)",
    command: "node",
    args: ["--test", "tests/browser/reports-and-superadmin.smoke.mjs"],
    resetBefore: true
  },
  {
    id: "e2e-a11y-responsive",
    label: "E2E Chromium WCAG 2.2 AA contrast, semantics, keyboard & mobile responsiveness (T26)",
    command: "node",
    args: ["--test", "tests/browser/accessibility-and-responsive.smoke.mjs"],
    resetBefore: true
  }
];

function isLoopbackUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:") return false;
    return (
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "localhost" ||
      parsed.hostname === "[::1]" ||
      parsed.hostname === "::1"
    );
  } catch {
    return false;
  }
}

export function validateSyntheticTestEnvironment(
  env: Readonly<Record<string, string | undefined>>
): SyntheticEnvValidationResult {
  const errors: string[] = [];

  for (const forbiddenVar of FORBIDDEN_PRODUCTION_CREDENTIAL_VARS) {
    const value = env[forbiddenVar];
    if (typeof value === "string" && value.trim().length > 0) {
      errors.push(`${forbiddenVar} must not be set during synthetic emulator test runs.`);
    }
  }

  const projectId = env.FIREBASE_PROJECT_ID?.trim() ?? "";
  if (!DEMO_PROJECT_ID_PATTERN.test(projectId)) {
    errors.push(
      `FIREBASE_PROJECT_ID must be a synthetic demo-* project id (received "${projectId || "(empty)"}").`
    );
  }

  const publicProjectId = env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  if (publicProjectId !== undefined && publicProjectId.length > 0 && !DEMO_PROJECT_ID_PATTERN.test(publicProjectId)) {
    errors.push(
      `NEXT_PUBLIC_FIREBASE_PROJECT_ID must be a synthetic demo-* project id (received "${publicProjectId}").`
    );
  }

  for (const hostKey of [
    "FIREBASE_AUTH_EMULATOR_HOST",
    "FIRESTORE_EMULATOR_HOST",
    "NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST",
    "PLANNING_APP_HOST"
  ] as const) {
    const hostValue = env[hostKey]?.trim();
    if (!hostValue || !LOOPBACK_HOSTPORT_PATTERN.test(hostValue)) {
      errors.push(`${hostKey} must be a loopback host:port (received "${hostValue || "(empty)"}").`);
    }
  }

  const baseUrl = env.BASE_URL?.trim() ?? "";
  if (!isLoopbackUrl(baseUrl)) {
    errors.push(`BASE_URL must be an http:// loopback URL (received "${baseUrl || "(empty)"}").`);
  }

  return {
    ok: errors.length === 0,
    errors
  };
}
