import { describe, expect, it } from "vitest";
import { verifyBootstrapToken } from "../../src/domain/initialization/bootstrap-policy";

describe("T23 controlled initial admin bootstrap token policy", () => {
  it("fails closed when BOOTSTRAP_ADMIN_TOKEN is missing or too short", () => {
    expect(verifyBootstrapToken("any-token-value-123456", undefined)).toEqual({
      ok: false,
      reason: "bootstrap-disabled"
    });
    expect(verifyBootstrapToken("short", "short")).toEqual({
      ok: false,
      reason: "bootstrap-disabled"
    });
  });

  it("rejects missing or mismatched tokens and accepts exact match", () => {
    const secret = "test-bootstrap-token-32-chars-ok";
    expect(verifyBootstrapToken(undefined, secret)).toEqual({
      ok: false,
      reason: "invalid-bootstrap-token"
    });
    expect(verifyBootstrapToken("wrong-bootstrap-token-32-chars-x", secret)).toEqual({
      ok: false,
      reason: "invalid-bootstrap-token"
    });
    expect(verifyBootstrapToken(secret, secret)).toEqual({ ok: true });
  });
});
