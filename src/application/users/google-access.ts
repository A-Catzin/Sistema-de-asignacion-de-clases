import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { buildAuditRecord } from "@/domain/audit/audit-catalog";
import { canAccessModule, canManageUserTarget, canManageUsersAndAdminCatalogs, type ActorScope } from "@/domain/auth/authorization-policy";
import { queueAuditEventInTransaction } from "@/infrastructure/audit/audit-store";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { readFreshGoogleIdentity } from "@/lib/auth/google-identity";
import { normalizeKey } from "./provisioning";

const accessRequest = z.object({
  email: z.string().min(1),
  displayName: z.string().min(1),
  status: z.enum(["pending", "approved", "rejected"]),
  requestedAtIso: z.string()
});
const fail = (httpStatus: number, error: string) => ({ httpStatus, body: { ok: false, error } });
const done = <T extends object>(value: T, httpStatus = 200) => ({ httpStatus, body: { ok: true, ...value } });
const canReview = (actor: ActorScope) =>
  canManageUsersAndAdminCatalogs(actor).ok && canAccessModule(actor, "admin").ok;

export async function requestGoogleAccess(idToken: string, submit: boolean) {
  const identity = await readFreshGoogleIdentity(idToken);
  if (!identity) return fail(401, "Inicia sesión nuevamente con una cuenta de Google verificada.");
  const db = getAdminFirestore();
  const profile = db.collection("userProfiles").doc(identity.uid);
  const request = db.collection("accessRequests").doc(identity.uid);
  return db.runTransaction(async (tx) => {
    const [profileRow, requestRow] = await Promise.all([tx.get(profile), tx.get(request)]);
    if (profileRow.exists) return fail(409, "La cuenta ya tiene un perfil. Si está inactiva, comunícate con administración.");
    if (requestRow.exists) {
      const previous = accessRequest.safeParse(requestRow.data());
      return previous.success
        ? done({ status: previous.data.status })
        : fail(409, "No se pudo consultar la solicitud. Comunícate con administración.");
    }
    if (!submit) return done({ status: "not-requested" });
    tx.create(request, {
      email: identity.email,
      displayName: identity.displayName,
      status: "pending",
      requestedAtIso: new Date().toISOString()
    });
    return done({ status: "pending" });
  });
}

export async function listPendingAccessRequests(actor: ActorScope) {
  if (!canReview(actor)) return [];
  const snapshot = await getAdminFirestore().collection("accessRequests")
    .where("status", "==", "pending").limit(100).get();
  return snapshot.docs.flatMap((doc) => {
    const parsed = accessRequest.safeParse(doc.data());
    return parsed.success ? [{ uid: doc.id, ...parsed.data }] : [];
  }).sort((a, b) => a.requestedAtIso.localeCompare(b.requestedAtIso));
}

const decisionInput = z.object({
  uid: z.string().min(1).max(128).regex(/^[^/]+$/).refine((value) => value !== "." && value !== ".."),
  decision: z.enum(["approve", "reject"]),
  role: z.enum(["coordinator", "admin"]).default("coordinator")
});

export async function decideGoogleAccess(actor: NonNullable<ActorScope>, raw: unknown) {
  const parsed = decisionInput.safeParse(raw);
  if (!parsed.success) return fail(400, "La decisión es inválida.");
  const { uid, decision, role } = parsed.data;
  if (!canReview(actor) || !canManageUserTarget(actor, role).ok ||
      (decision === "approve" && role === "admin" && actor.role !== "superadmin")) {
    return fail(403, "No tienes permiso para aprobar esta cuenta con ese rol.");
  }
  const db = getAdminFirestore();
  const request = db.collection("accessRequests").doc(uid);
  const profile = db.collection("userProfiles").doc(uid);
  const coordinator = db.collection("coordinators").doc(uid);
  return db.runTransaction(async (tx) => {
    const [requestRow, currentProfile, currentCoordinator] = await Promise.all([
      tx.get(request), tx.get(profile), tx.get(coordinator)
    ]);
    const data = accessRequest.safeParse(requestRow.data());
    if (!data.success || data.data.status !== "pending" || currentProfile.exists || currentCoordinator.exists) {
      return fail(409, "La solicitud ya no está pendiente o la cuenta ya tiene un perfil.");
    }
    const now = new Date().toISOString();
    const status = decision === "approve" ? "approved" : "rejected";
    tx.update(request, { status, decidedAtIso: now, decidedByUid: actor.uid });
    if (decision === "approve") {
      const { email, displayName } = data.data;
      tx.create(profile, {
        email, displayName, role, active: true, coordinatorActive: role === "coordinator",
        privilegesUpdatedAtMs: 0, createdAtIso: now, updatedAtIso: now
      });
      if (role === "coordinator") {
        tx.create(coordinator, {
          profileId: uid, name: displayName, normalizedName: normalizeKey(displayName),
          active: true, createdAtIso: now, updatedAtIso: now
        });
      }
    }
    queueAuditEventInTransaction(tx, buildAuditRecord({
      id: randomUUID(), correlationId: randomUUID(), eventType: "user.access.decide",
      entityType: "user_profile", entityId: uid, actorUid: actor.uid, actorRole: actor.role,
      occurredAtIso: now, before: { status: "pending" },
      after: { status, ...(decision === "approve" ? { role } : {}) }
    }));
    return done({ status });
  });
}

export async function bootstrapGoogleAdmin(idToken: string) {
  const identity = await readFreshGoogleIdentity(idToken);
  if (!identity) return fail(401, "Inicia sesión con una cuenta de Google verificada.");
  const db = getAdminFirestore();
  const profiles = db.collection("userProfiles");
  const profile = profiles.doc(identity.uid);
  const lock = db.collection("systemBootstrap").doc("initialAdmin");
  const request = db.collection("accessRequests").doc(identity.uid);
  return db.runTransaction(async (tx) => {
    const [locked, existing, existingAdmin, existingRequest] = await Promise.all([
      tx.get(lock), tx.get(profile), tx.get(profiles.where("role", "in", ["superadmin", "admin"]).limit(1)), tx.get(request)
    ]);
    if (locked.exists || existing.exists || !existingAdmin.empty) {
      return fail(409, "La configuración inicial no está disponible.");
    }
    const now = new Date().toISOString();
    const { uid, email, displayName } = identity;
    tx.create(profile, {
      email, displayName, role: "superadmin", active: true, coordinatorActive: false,
      privilegesUpdatedAtMs: 0, createdAtIso: now, updatedAtIso: now
    });
    tx.create(lock, { status: "completed", adminUid: uid, completedAtIso: now });
    if (existingRequest.exists) tx.update(request, { status: "approved", decidedAtIso: now, decidedByUid: uid });
    queueAuditEventInTransaction(tx, buildAuditRecord({
      id: randomUUID(), correlationId: randomUUID(), eventType: "user.bootstrap",
      entityType: "user_profile", entityId: uid, actorUid: uid, actorRole: "superadmin",
      occurredAtIso: now, before: null, after: { role: "superadmin", active: true }
    }));
    return done({ user: { uid, email, displayName, role: "superadmin" } }, 201);
  });
}
