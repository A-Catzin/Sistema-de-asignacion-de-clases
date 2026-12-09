import { describe, expect, it } from "vitest";
import {
  assertRestoreSafety,
  buildBackupBundle,
  deserializeFirestoreValue,
  verifyBackupBundle
} from "@/domain/recovery/backup-bundle";

describe("backup-bundle (T28 recovery domain)", () => {
  it("builds a deterministic SHA-256 bundle and preserves Firestore special types", () => {
    const fakeTimestamp = {
      seconds: 1733700000,
      nanoseconds: 123000000,
      toDate: () => new Date(1733700000 * 1000)
    };
    const bundle = buildBackupBundle({
      projectId: "demo-sistema-asignacion",
      createdAt: "2026-12-09T12:00:00.000Z",
      collections: {
        userProfiles: {
          "uid-admin": {
            role: "admin",
            active: true,
            createdAt: fakeTimestamp,
            tags: ["core", "t28"]
          }
        },
        careers: { "car-isc": { code: "ISC", name: "Sistemas", active: true } },
        academicCycles: { "cyc-2026-1": { code: "2026-1", active: true } },
        groups: { "grp-1": { careerId: "car-isc", cycleId: "cyc-2026-1" } },
        assignments: { "asg-1": { groupId: "grp-1", hours: 1.5 } }
      }
    });

    const verified = verifyBackupBundle(bundle);
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    expect(verified.warnings).toEqual([]);
    expect(verified.bundle.documentCount).toBe(5);

    const restored = deserializeFirestoreValue(verified.bundle.collections.userProfiles["uid-admin"], {
      createTimestamp: (seconds, nanoseconds) => ({ kind: "ts", seconds, nanoseconds })
    }) as Record<string, unknown>;
    expect(restored.createdAt).toEqual({
      kind: "ts",
      seconds: 1733700000,
      nanoseconds: 123000000
    });
    expect(restored.tags).toEqual(["core", "t28"]);
  });

  it("rejects tampered backup payloads via SHA-256 verification", () => {
    const bundle = buildBackupBundle({
      projectId: "demo-sistema-asignacion",
      createdAt: "2026-12-09T12:00:00.000Z",
      collections: {
        userProfiles: { "uid-1": { role: "coordinator", active: true } }
      }
    });

    const tampered = structuredClone(bundle);
    tampered.collections.userProfiles["uid-1"].role = "superadmin";

    const verified = verifyBackupBundle(tampered);
    expect(verified.ok).toBe(false);
    if (verified.ok) return;
    expect(verified.error).toMatch(/SHA-256/i);
  });

  it("enforces fail-closed restore guards for confirmation and production targets", () => {
    expect(
      assertRestoreSafety({
        targetProjectId: "demo-sistema-asignacion",
        confirmProjectId: "wrong-project",
        emulatorHost: "127.0.0.1:8080"
      }).ok
    ).toBe(false);

    expect(
      assertRestoreSafety({
        targetProjectId: "tup-prod",
        confirmProjectId: "tup-prod",
        emulatorHost: undefined,
        allowProduction: false
      }).ok
    ).toBe(false);

    expect(
      assertRestoreSafety({
        targetProjectId: "demo-sistema-asignacion",
        confirmProjectId: "demo-sistema-asignacion",
        emulatorHost: "127.0.0.1:8080"
      }).ok
    ).toBe(true);

    expect(
      assertRestoreSafety({
        targetProjectId: "tup-prod",
        confirmProjectId: "tup-prod",
        emulatorHost: undefined,
        allowProduction: true
      }).ok
    ).toBe(true);
  });
});
