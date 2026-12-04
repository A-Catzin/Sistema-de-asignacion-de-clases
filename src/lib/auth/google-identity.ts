import "server-only";

import type { DecodedIdToken } from "firebase-admin/auth";
import { getAdminAuth } from "@/infrastructure/firebase/admin";
import { isLoopbackHost } from "@/lib/env";
import { isIdTokenFresh } from "@/lib/auth/session-policy";

export function isVerifiedGoogleIdentity(token: DecodedIdToken): token is DecodedIdToken & { email: string } {
  return token.firebase.sign_in_provider === "google.com" &&
    token.email_verified === true && typeof token.email === "string" && token.email.length > 0;
}

// Retain password-based fixtures only with the explicitly configured Auth emulator.
export function allowsLocalPasswordAuth(): boolean {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  return Boolean(host && isLoopbackHost(host));
}

export async function readFreshGoogleIdentity(idToken: string) {
  const token = await getAdminAuth().verifyIdToken(idToken, true).catch(() => null);
  if (!token || !isVerifiedGoogleIdentity(token) || !isIdTokenFresh(token.auth_time)) return null;
  const email = token.email.trim().toLowerCase();
  const displayName = typeof token.name === "string" ? token.name.trim().slice(0, 160) : "";
  if (!email) return null;
  return { uid: token.uid, email, displayName: displayName || email };
}
