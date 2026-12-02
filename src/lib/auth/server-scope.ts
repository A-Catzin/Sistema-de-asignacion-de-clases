import "server-only";

import {
  assertActiveActor,
  canAccessModule,
  canManageModuleAccess,
  canManageUsersAndAdminCatalogs,
  type ActorScope,
  type AuthzRejection
} from "@/domain/auth/authorization-policy";
import {
  computeBlockedModules,
  normalizeModuleAccessPolicy,
  normalizeUserModuleOverrides,
  type AppModuleKey
} from "@/domain/auth/module-access";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { getCurrentServerSession } from "@/lib/auth/server-session";
import type { SessionFailureReason } from "@/lib/auth/session-policy";

export type ActorScopeResult =
  | { ok: true; actor: NonNullable<ActorScope> }
  | { ok: false; status: 401; reason: SessionFailureReason }
  | { ok: false; status: 403; reason: AuthzRejection };

export async function loadActorScopeForUid(uid: string): Promise<ActorScope> {
  const db = getAdminFirestore();
  const [profileSnap, modulePolicySnap] = await Promise.all([
    db.collection("userProfiles").doc(uid).get(),
    db.collection("systemConfig").doc("moduleAccess").get()
  ]);
  if (!profileSnap.exists) {
    return null;
  }

  const profile = profileSnap.data() as {
    role?: unknown;
    active?: unknown;
    coordinatorActive?: unknown;
    moduleOverrides?: unknown;
  };
  const active = profile.active === true;
  const policy = normalizeModuleAccessPolicy(modulePolicySnap.exists ? modulePolicySnap.data() : null);
  const overrides = normalizeUserModuleOverrides(profile.moduleOverrides);

  if (profile.role === "superadmin" || profile.role === "admin") {
    return {
      uid,
      active,
      role: profile.role,
      coordinatorId: null,
      careerIds: [],
      teacherIds: [],
      blockedModules: computeBlockedModules(profile.role, policy, overrides)
    };
  }

  if (profile.role !== "coordinator") {
    return null;
  }

  const [coordSnap, careersSnap, coordTeachersSnap, responsibleTeachersSnap] = await Promise.all([
    db.collection("coordinators").doc(uid).get(),
    db.collection("coordinatorCareers").where("coordinatorId", "==", uid).get(),
    db.collection("coordinatorTeachers").where("coordinatorId", "==", uid).get(),
    db.collection("teachers").where("responsibleCoordinatorId", "==", uid).get()
  ]);

  const coordinatorActive = coordSnap.exists
    ? coordSnap.data()?.active === true
    : profile.coordinatorActive === true;

  const careerIds = careersSnap.docs
    .map((doc) => String(doc.data().careerId ?? ""))
    .filter(Boolean);

  const teacherIdSet = new Set<string>();
  for (const doc of coordTeachersSnap.docs) {
    const teacherId = doc.data().teacherId;
    if (typeof teacherId === "string" && teacherId) {
      teacherIdSet.add(teacherId);
    }
  }
  for (const doc of responsibleTeachersSnap.docs) {
    teacherIdSet.add(doc.id);
  }

  return {
    uid,
    active,
    role: "coordinator",
    coordinatorId: uid,
    coordinatorActive,
    careerIds: [...new Set(careerIds)],
    teacherIds: [...teacherIdSet],
    blockedModules: computeBlockedModules("coordinator", policy, overrides)
  };
}

export async function getCurrentActorScope(): Promise<ActorScopeResult> {
  const session = await getCurrentServerSession();
  if (!session.ok) {
    return { ok: false, status: 401, reason: session.reason };
  }

  const actor = await loadActorScopeForUid(session.user.uid);
  const decision = assertActiveActor(actor);
  if (!decision.ok) {
    return { ok: false, status: 403, reason: decision.reason };
  }

  return { ok: true, actor: actor! };
}

export async function requireModuleAccess(moduleKey: AppModuleKey): Promise<ActorScopeResult> {
  const scope = await getCurrentActorScope();
  if (!scope.ok) return scope;

  const decision = canAccessModule(scope.actor, moduleKey);
  if (!decision.ok) {
    return { ok: false, status: 403, reason: decision.reason };
  }

  return scope;
}

export async function requireAnyModuleAccess(
  moduleKeys: readonly AppModuleKey[]
): Promise<ActorScopeResult> {
  const scope = await getCurrentActorScope();
  if (!scope.ok) return scope;

  if (moduleKeys.some((moduleKey) => canAccessModule(scope.actor, moduleKey).ok)) {
    return scope;
  }

  return { ok: false, status: 403, reason: "module-blocked" };
}

export async function requireActiveAdmin(): Promise<ActorScopeResult> {
  const scope = await getCurrentActorScope();
  if (!scope.ok) return scope;

  const decision = canManageUsersAndAdminCatalogs(scope.actor);
  if (!decision.ok) {
    return { ok: false, status: 403, reason: decision.reason };
  }

  return scope;
}

export async function requireActiveAdminModule(moduleKey: AppModuleKey): Promise<ActorScopeResult> {
  const admin = await requireActiveAdmin();
  if (!admin.ok) return admin;

  const decision = canAccessModule(admin.actor, moduleKey);
  if (!decision.ok) {
    return { ok: false, status: 403, reason: decision.reason };
  }

  return admin;
}

export async function requireActiveSuperAdmin(): Promise<ActorScopeResult> {
  const scope = await getCurrentActorScope();
  if (!scope.ok) return scope;

  const decision = canManageModuleAccess(scope.actor);
  if (!decision.ok) {
    return { ok: false, status: 403, reason: decision.reason };
  }

  return scope;
}
