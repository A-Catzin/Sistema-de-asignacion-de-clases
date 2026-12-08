import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildRequestErrorEntry,
  formatLogEntry,
  redactSensitiveText,
  stripQuery
} from "../../src/infrastructure/observability/logger";
import { createReadinessChecker } from "../../src/infrastructure/observability/readiness";

const rootDir = path.resolve(__dirname, "../..");

describe("T27 structured logging", () => {
  it("redacts emails, bearer tokens and long opaque tokens", () => {
    const text =
      "user ana.lopez@tecplayacar.edu.mx failed with Bearer abc.def.ghi and token eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJl";
    const redacted = redactSensitiveText(text);
    expect(redacted).not.toContain("ana.lopez");
    expect(redacted).not.toContain("abc.def.ghi");
    expect(redacted).not.toContain("eyJhbGciOiJSUzI1NiJ9");
    expect(redacted).toContain("[email]");
    expect(redacted).toContain("[token]");
  });

  it("keeps Firestore index guidance readable while truncating long messages", () => {
    const message = "9 FAILED_PRECONDITION: The query requires an index.";
    expect(redactSensitiveText(message)).toBe(message);
    expect(redactSensitiveText("x".repeat(2000)).length).toBeLessThanOrEqual(500);
  });

  it("drops the query string from request paths", () => {
    expect(stripQuery("/reportes?email=ana@example.com&page=2")).toBe("/reportes");
    expect(stripQuery("/api/health")).toBe("/api/health");
  });

  it("formats one JSON line with a Cloud Logging severity", () => {
    const line = formatLogEntry({ severity: "ERROR", message: "boom", event: "test" });
    expect(line).not.toContain("\n");
    expect(JSON.parse(line)).toEqual({ severity: "ERROR", message: "boom", event: "test" });
  });

  it("builds a request error entry without headers, cookies or query strings", () => {
    const error = Object.assign(new Error("lookup failed for ana@example.com"), { digest: "123" });
    const entry = buildRequestErrorEntry(
      error,
      {
        path: "/grupos?token=secret",
        method: "POST",
        headers: { cookie: "__session=abc", authorization: "Bearer xyz" }
      },
      { routerKind: "App Router", routePath: "/grupos", routeType: "action" }
    );
    const serialized = JSON.stringify(entry);
    expect(entry).toMatchObject({
      severity: "ERROR",
      event: "request-error",
      errorName: "Error",
      digest: "123",
      method: "POST",
      path: "/grupos",
      routePath: "/grupos",
      routeType: "action"
    });
    expect(serialized).not.toContain("__session");
    expect(serialized).not.toContain("Bearer");
    expect(serialized).not.toContain("secret");
    expect(serialized).not.toContain("ana@example.com");
  });
});

describe("T27 readiness checks", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reports ready with HTTP 200 when Firestore and Auth respond", async () => {
    const check = createReadinessChecker({
      probes: { firestore: async () => {}, auth: async () => {} },
      log: () => {}
    });
    const result = await check();
    expect(result.httpStatus).toBe(200);
    expect(result.body).toEqual({ status: "ready", checks: { firestore: "ok", auth: "ok" } });
  });

  it("reports not-ready with HTTP 503 and logs the failure without exposing it", async () => {
    const log = vi.fn();
    const check = createReadinessChecker({
      probes: {
        firestore: async () => {
          throw new Error("PERMISSION_DENIED for ana@example.com");
        },
        auth: async () => {}
      },
      log
    });
    const result = await check();
    expect(result.httpStatus).toBe(503);
    expect(result.body).toEqual({ status: "not-ready", checks: { firestore: "fail", auth: "ok" } });
    expect(JSON.stringify(result.body)).not.toContain("PERMISSION_DENIED");
    expect(log).toHaveBeenCalledTimes(1);
    const entry = log.mock.calls[0][0];
    expect(entry).toMatchObject({ severity: "ERROR", event: "readiness-check-failed", check: "firestore" });
    expect(JSON.stringify(entry)).not.toContain("ana@example.com");
  });

  it("fails a probe that exceeds the timeout", async () => {
    const check = createReadinessChecker({
      probes: { firestore: () => new Promise(() => {}), auth: async () => {} },
      timeoutMs: 20,
      log: () => {}
    });
    const result = await check();
    expect(result.body.checks.firestore).toBe("fail");
    expect(result.httpStatus).toBe(503);
  });

  it("reuses a recent result so repeated calls do not multiply Firestore reads", async () => {
    let now = 1_000;
    const firestore = vi.fn(async () => {});
    const check = createReadinessChecker({
      probes: { firestore, auth: async () => {} },
      cacheMs: 30_000,
      now: () => now,
      log: () => {}
    });
    await Promise.all([check(), check(), check()]);
    await check();
    expect(firestore).toHaveBeenCalledTimes(1);
    now += 30_001;
    await check();
    expect(firestore).toHaveBeenCalledTimes(2);
  });
});

describe("T27 observability wiring", () => {
  it("registers onRequestError in src/instrumentation.ts", () => {
    const source = readFileSync(path.join(rootDir, "src/instrumentation.ts"), "utf8");
    expect(source).toContain("export async function onRequestError");
  });

  it("guards the Firebase readiness probes with server-only", () => {
    const source = readFileSync(path.join(rootDir, "src/app/api/health/ready/route.ts"), "utf8");
    expect(source.trimStart().startsWith('import "server-only";')).toBe(true);
    expect(source).toContain('"Cache-Control": "no-store"');
  });
});

describe("T27 Firestore index manifest", () => {
  type IndexField = { fieldPath: string; order?: string };
  const manifest = JSON.parse(readFileSync(path.join(rootDir, "firestore.indexes.json"), "utf8")) as {
    indexes: Array<{ collectionGroup: string; queryScope: string; fields: IndexField[] }>;
  };
  const signatures = manifest.indexes.map(
    (index) =>
      `${index.collectionGroup}:${index.queryScope}:${index.fields
        .map((field) => `${field.fieldPath}:${field.order}`)
        .join(",")}`
  );

  it("declares the composite indexes used by the filtered audit query", () => {
    expect(signatures).toEqual(
      expect.arrayContaining([
        "auditEvents:COLLECTION:entityType:ASCENDING,occurredAtIso:DESCENDING",
        "auditEvents:COLLECTION:entityId:ASCENDING,occurredAtIso:DESCENDING",
        "auditEvents:COLLECTION:entityType:ASCENDING,entityId:ASCENDING,occurredAtIso:DESCENDING"
      ])
    );
  });

  it("orders and limits every audit query in Firestore", () => {
    const source = readFileSync(path.join(rootDir, "src/infrastructure/audit/audit-store.ts"), "utf8");
    expect(source).toContain('query.orderBy("occurredAtIso", "desc").limit(clampedLimit).get()');
    expect(source).not.toContain("await query.get()");
  });
});
