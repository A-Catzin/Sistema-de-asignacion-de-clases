import { createHash, timingSafeEqual } from "node:crypto";

const MIN_BOOTSTRAP_TOKEN_LENGTH = 16;

export type BootstrapTokenDecision =
  | { ok: true }
  | { ok: false; reason: "bootstrap-disabled" | "invalid-bootstrap-token" };

function sha256Buffer(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function verifyBootstrapToken(
  providedToken: string | null | undefined,
  configuredToken: string | undefined
): BootstrapTokenDecision {
  const expected = configuredToken?.trim() ?? "";
  if (expected.length < MIN_BOOTSTRAP_TOKEN_LENGTH) {
    return { ok: false, reason: "bootstrap-disabled" };
  }

  const provided = providedToken?.trim() ?? "";
  if (!provided) {
    return { ok: false, reason: "invalid-bootstrap-token" };
  }

  const match = timingSafeEqual(sha256Buffer(provided), sha256Buffer(expected));
  return match ? { ok: true } : { ok: false, reason: "invalid-bootstrap-token" };
}
