import { describe, expect, it } from "vitest";
import {
  E2E_SUITE_STEPS,
  INTEGRATION_SUITE_STEPS,
  validateSyntheticTestEnvironment
} from "@/domain/quality/ci-guardrails";

describe("CI & synthetic emulator guardrails (T25)", () => {
  const validEnv = {
    FIREBASE_PROJECT_ID: "demo-sistema-asignacion",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-sistema-asignacion",
    FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
    FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080",
    NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
    BASE_URL: "http://127.0.0.1:3100",
    PLANNING_APP_HOST: "127.0.0.1:3100"
  };

  it("accepts strictly synthetic demo-* and loopback emulator configuration", () => {
    const result = validateSyntheticTestEnvironment(validEnv);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("rejects non-demo project IDs to prevent touching production Firebase projects", () => {
    const res1 = validateSyntheticTestEnvironment({
      ...validEnv,
      FIREBASE_PROJECT_ID: "prod-universidad"
    });
    expect(res1.ok).toBe(false);
    expect(res1.errors.some((e) => e.includes("FIREBASE_PROJECT_ID"))).toBe(true);

    const res2 = validateSyntheticTestEnvironment({
      ...validEnv,
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: "staging-universidad"
    });
    expect(res2.ok).toBe(false);
    expect(res2.errors.some((e) => e.includes("NEXT_PUBLIC_FIREBASE_PROJECT_ID"))).toBe(true);
  });

  it("rejects non-loopback emulator or application hosts", () => {
    const res1 = validateSyntheticTestEnvironment({
      ...validEnv,
      FIRESTORE_EMULATOR_HOST: "firestore.googleapis.com:443"
    });
    expect(res1.ok).toBe(false);
    expect(res1.errors.some((e) => e.includes("FIRESTORE_EMULATOR_HOST"))).toBe(true);

    const res2 = validateSyntheticTestEnvironment({
      ...validEnv,
      BASE_URL: "https://app.universidad.edu"
    });
    expect(res2.ok).toBe(false);
    expect(res2.errors.some((e) => e.includes("BASE_URL"))).toBe(true);

    const res3 = validateSyntheticTestEnvironment({
      ...validEnv,
      PLANNING_APP_HOST: "10.0.0.12:3100"
    });
    expect(res3.ok).toBe(false);
    expect(res3.errors.some((e) => e.includes("PLANNING_APP_HOST"))).toBe(true);
  });

  it("rejects ambient production credential environment variables", () => {
    for (const key of [
      "GOOGLE_APPLICATION_CREDENTIALS",
      "FIREBASE_SERVICE_ACCOUNT_KEY",
      "FIREBASE_TOKEN"
    ]) {
      const result = validateSyntheticTestEnvironment({
        ...validEnv,
        [key]: "/secret/prod-key.json"
      });
      expect(result.ok).toBe(false);
      expect(result.errors.some((e) => e.includes(key))).toBe(true);
    }
  });

  it("registers all 13 isolated HTTP integration steps and 3 browser E2E suites with clean reset", () => {
    expect(INTEGRATION_SUITE_STEPS).toHaveLength(13);
    expect(E2E_SUITE_STEPS).toHaveLength(3);

    const allSteps = [...INTEGRATION_SUITE_STEPS, ...E2E_SUITE_STEPS];
    const ids = new Set(allSteps.map((step) => step.id));
    expect(ids.size).toBe(allSteps.length);

    for (const step of allSteps) {
      expect(step.label.trim().length).toBeGreaterThan(0);
      expect(step.command).toBe("node");
      expect(step.args.length).toBeGreaterThan(0);
      expect(step.resetBefore).toBe(true);
    }

    const joinedArgs = allSteps.map((s) => s.args.join(" "));
    expect(joinedArgs.some((a) => a.includes("auth-session.integration.ts"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("bootstrap-and-accounts.integration.ts"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("provisioning-and-scope.integration.ts"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("superadmin-modules.integration.ts"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("academic-offer.integration.ts"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("teachers-and-load.integration.ts"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("schedules-and-classrooms.integration.ts"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("planning-persistence.integration.ts") && a.includes("T15"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("planning-persistence.integration.ts") && a.includes("^T19"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("planning-persistence.integration.ts") && a.includes("^T20"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("reports-and-incomplete.integration.ts"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("clean-initialization.integration.ts"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("tests/browser/planning.smoke.mjs"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("tests/browser/reports-and-superadmin.smoke.mjs"))).toBe(true);
    expect(joinedArgs.some((a) => a.includes("tests/browser/accessibility-and-responsive.smoke.mjs"))).toBe(true);
  });
});
