import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { buildAuditRecord } from "@/domain/audit/audit-catalog";
import {
  canManageModuleAccess,
  type ActorScope
} from "@/domain/auth/authorization-policy";
import {
  APP_MODULE_KEYS,
  normalizeModuleAccessPolicy,
  normalizeUserModuleOverrides,
  type AppModuleKey,
  type ModuleAccessPolicy,
  type UserModuleOverrides
} from "@/domain/auth/module-access";
import { queueAuditEventInTransaction } from "@/infrastructure/audit/audit-store";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";

export type ModuleAccessFailure = {
  ok: false;
  status: 400 | 401 | 403 | 404;
  reason: string;
  error: string;
};

export type ManagedModuleUserSummary = Readonly<{
  uid: string;
  email: string;
  displayName: string;
  role: "admin" | "coordinator";
  active: boolean;
  moduleOverrides: UserModuleOverrides;
}>;

const moduleKeyEnum = z.enum([
  "carreras",
  "docentes",
  "aulas",
  "grupos",
  "asignaciones",
  "horarios",
  "cohortes",
  "reportes",
  "datos_incompletos",
  "admin"
]);

const rolePolicyPatchSchema = z.object({
  role: z.enum(["admin", "coordinator"]),
  modules: z.partialRecord(moduleKeyEnum, z.boolean())
});

const userOverridesPatchSchema = z.object({
  overrides: z.partialRecord(moduleKeyEnum, z.enum(["inherit", "allow", "block"]))
});

function forbidden(reason: string): ModuleAccessFailure {
  return {
    ok: false,
    status: reason === "unauthenticated-or-inactive" ? 401 : 403,
    reason,
    error: "Solo el superadministrador puede configurar el acceso a módulos."
  };
}

export async function getModuleAccessOverview(
  actor: ActorScope
): Promise<
  | { ok: true; policy: ModuleAccessPolicy; users: ManagedModuleUserSummary[] }
  | ModuleAccessFailure
> {
  const authz = canManageModuleAccess(actor);
  if (!authz.ok) return forbidden(authz.reason);

  const db = getAdminFirestore();
  const [policySnap, profilesSnap] = await Promise.all([
    db.collection("systemConfig").doc("moduleAccess").get(),
    db.collection("userProfiles").get()
  ]);

  const policy = normalizeModuleAccessPolicy(policySnap.exists ? policySnap.data() : null);
  const users: ManagedModuleUserSummary[] = profilesSnap.docs
    .map((doc) => {
      const data = doc.data();
      if (data.role !== "admin" && data.role !== "coordinator") return null;
      return {
        uid: doc.id,
        email: String(data.email ?? ""),
        displayName: String(data.displayName ?? doc.id),
        role: data.role as "admin" | "coordinator",
        active: data.active === true,
        moduleOverrides: normalizeUserModuleOverrides(data.moduleOverrides)
      };
    })
    .filter((item): item is ManagedModuleUserSummary => item !== null)
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  return { ok: true, policy, users };
}

export async function updateRoleModuleAccess(
  actor: ActorScope,
  rawInput: unknown,
  correlationId: string = randomUUID()
): Promise<{ ok: true; policy: ModuleAccessPolicy } | ModuleAccessFailure> {
  const authz = canManageModuleAccess(actor);
  if (!authz.ok) return forbidden(authz.reason);

  const parsed = rolePolicyPatchSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      reason: "validation-error",
      error: "Configuración de módulos inválida."
    };
  }

  const db = getAdminFirestore();
  const docRef = db.collection("systemConfig").doc("moduleAccess");

  return db.runTransaction(async (tx) => {
    const existingSnap = await tx.get(docRef);
    const previous = normalizeModuleAccessPolicy(existingSnap.exists ? existingSnap.data() : null);
    const nowIso = new Date().toISOString();

    const nextRoleMap = { ...previous.roles[parsed.data.role] };
    for (const [key, enabled] of Object.entries(parsed.data.modules)) {
      if (typeof enabled === "boolean") {
        nextRoleMap[key as AppModuleKey] = enabled;
      }
    }

    const nextPolicy: ModuleAccessPolicy = {
      roles: {
        admin: parsed.data.role === "admin" ? nextRoleMap : previous.roles.admin,
        coordinator: parsed.data.role === "coordinator" ? nextRoleMap : previous.roles.coordinator
      },
      updatedAtIso: nowIso,
      updatedByUid: actor!.uid
    };

    tx.set(docRef, nextPolicy);
    queueAuditEventInTransaction(
      tx,
      buildAuditRecord({
        id: randomUUID(),
        eventType: "module_access.role.update",
        entityType: "module_access",
        entityId: `role:${parsed.data.role}`,
        actorUid: actor!.uid,
        actorRole: actor!.role,
        correlationId,
        occurredAtIso: nowIso,
        before: { role: parsed.data.role, modules: previous.roles[parsed.data.role] },
        after: { role: parsed.data.role, modules: nextRoleMap }
      })
    );

    return { ok: true as const, policy: nextPolicy };
  });
}

export async function updateUserModuleOverrides(
  actor: ActorScope,
  targetUid: string,
  rawInput: unknown,
  correlationId: string = randomUUID()
): Promise<{ ok: true; uid: string; moduleOverrides: UserModuleOverrides } | ModuleAccessFailure> {
  const authz = canManageModuleAccess(actor);
  if (!authz.ok) return forbidden(authz.reason);

  const parsed = userOverridesPatchSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      ok: false,
      status: 400,
      reason: "validation-error",
      error: "Excepciones de módulos por usuario inválidas."
    };
  }

  const db = getAdminFirestore();
  const profileRef = db.collection("userProfiles").doc(targetUid);

  return db.runTransaction(async (tx) => {
    const profileSnap = await tx.get(profileRef);
    if (!profileSnap.exists) {
      return {
        ok: false as const,
        status: 404 as const,
        reason: "user-not-found",
        error: "El usuario seleccionado no existe."
      };
    }

    const data = profileSnap.data() as { role?: unknown; moduleOverrides?: unknown };
    if (data.role === "superadmin") {
      return {
        ok: false as const,
        status: 400 as const,
        reason: "cannot-restrict-superadmin",
        error: "No se pueden restringir módulos a un superadministrador."
      };
    }

    const previousOverrides = normalizeUserModuleOverrides(data.moduleOverrides);
    const nextOverrides: Partial<Record<AppModuleKey, boolean>> = { ...previousOverrides };

    for (const key of APP_MODULE_KEYS) {
      const mode = parsed.data.overrides[key];
      if (mode === "inherit") {
        delete nextOverrides[key];
      } else if (mode === "allow") {
        nextOverrides[key] = true;
      } else if (mode === "block") {
        nextOverrides[key] = false;
      }
    }

    const nowIso = new Date().toISOString();
    tx.update(profileRef, {
      moduleOverrides: nextOverrides,
      updatedAtIso: nowIso
    });

    queueAuditEventInTransaction(
      tx,
      buildAuditRecord({
        id: randomUUID(),
        eventType: "module_access.user.update",
        entityType: "module_access",
        entityId: `user:${targetUid}`,
        actorUid: actor!.uid,
        actorRole: actor!.role,
        correlationId,
        occurredAtIso: nowIso,
        before: { moduleOverrides: previousOverrides },
        after: { moduleOverrides: nextOverrides }
      })
    );

    return { ok: true as const, uid: targetUid, moduleOverrides: nextOverrides };
  });
}
