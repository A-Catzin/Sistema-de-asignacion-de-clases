import type { DecodedIdToken } from "firebase-admin/auth";
import { afterEach, expect, it, vi } from "vitest";
import { allowsLocalPasswordAuth, isVerifiedGoogleIdentity } from "@/lib/auth/google-identity";

vi.mock("server-only", () => ({}));
vi.mock("@/infrastructure/firebase/admin", () => ({ getAdminAuth: vi.fn() }));

afterEach(() => vi.unstubAllEnvs());

it("only enables password fixtures with an explicit loopback Auth emulator", () => {
  for (const host of [undefined, "", "auth.example.test:9099", "0.0.0.0:9099"]) {
    vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", host);
    expect(allowsLocalPasswordAuth()).toBe(false);
  }
  for (const host of ["127.0.0.1:19299", "localhost:19299", "[::1]:19299"]) {
    vi.stubEnv("FIREBASE_AUTH_EMULATOR_HOST", host);
    expect(allowsLocalPasswordAuth()).toBe(true);
  }
});

it("requires a verified Google provider and email", () => {
  const token = {
    firebase: { sign_in_provider: "google.com" }, email_verified: true, email: "verified@example.test"
  } as DecodedIdToken;
  expect(isVerifiedGoogleIdentity(token)).toBe(true);
  expect(isVerifiedGoogleIdentity({ ...token, email_verified: false })).toBe(false);
  expect(isVerifiedGoogleIdentity({ ...token, email: "" })).toBe(false);
  for (const provider of ["password", "custom"]) {
    expect(isVerifiedGoogleIdentity({ ...token, firebase: { ...token.firebase, sign_in_provider: provider } })).toBe(false);
  }
});
