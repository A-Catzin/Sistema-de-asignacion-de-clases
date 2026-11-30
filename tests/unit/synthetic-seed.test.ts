import { describe, expect, it } from "vitest";
import { validateInitialCatalogBundle } from "../../src/domain/initialization/initial-data-plan";
import {
  assertLocalEmulatorSeedEnvironment,
  buildSyntheticDemoBundle
} from "../../src/domain/initialization/synthetic-seed";

describe("T24 synthetic local seed bundle and loopback-only safety guard", () => {
  it("produces a synthetic bundle that passes T22 validateInitialCatalogBundle cleanly", () => {
    const bundle = buildSyntheticDemoBundle();
    expect(validateInitialCatalogBundle(bundle)).toEqual({ ok: true, errors: [] });
    expect(bundle.careers.length).toBeGreaterThanOrEqual(2);
    expect(bundle.subjects.length).toBeGreaterThanOrEqual(2);
    expect(bundle.teachers.length).toBeGreaterThanOrEqual(2);
  });

  it("refuses to run outside loopback emulators or non-demo project ids", () => {
    expect(() =>
      assertLocalEmulatorSeedEnvironment({
        FIREBASE_PROJECT_ID: "demo-sistema-asignacion",
        FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
        FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080"
      })
    ).not.toThrow();

    expect(() =>
      assertLocalEmulatorSeedEnvironment({
        FIREBASE_PROJECT_ID: "prod-universidad",
        FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
        FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080"
      })
    ).toThrow(/demo-/i);

    expect(() =>
      assertLocalEmulatorSeedEnvironment({
        FIREBASE_PROJECT_ID: "demo-sistema-asignacion",
        FIREBASE_AUTH_EMULATOR_HOST: "10.0.0.5:9099",
        FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080"
      })
    ).toThrow(/loopback/i);

    expect(() =>
      assertLocalEmulatorSeedEnvironment({
        FIREBASE_PROJECT_ID: "demo-sistema-asignacion",
        FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099"
      })
    ).toThrow(/loopback/i);
  });
});
