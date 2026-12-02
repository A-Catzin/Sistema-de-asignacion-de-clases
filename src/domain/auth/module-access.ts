import type { UserRole } from "@/lib/auth/session-policy";

export const APP_MODULES = [
  { key: "carreras", label: "Oferta académica", href: "/carreras" },
  { key: "docentes", label: "Docentes y carga", href: "/docentes" },
  { key: "aulas", label: "Aulas y bloques", href: "/aulas" },
  { key: "grupos", label: "Planificación de grupos", href: "/grupos" },
  { key: "asignaciones", label: "Asignación de docentes", href: "/asignaciones" },
  { key: "horarios", label: "Horarios", href: "/horarios" },
  { key: "cohortes", label: "Cohortes e historial", href: "/cohortes" },
  { key: "reportes", label: "Reportes y CSV", href: "/reportes" },
  { key: "datos_incompletos", label: "Datos incompletos", href: "/datos-incompletos" },
  { key: "admin", label: "Gestión de usuarios", href: "/admin" }
] as const;

export type AppModuleKey = (typeof APP_MODULES)[number]["key"];

export const APP_MODULE_KEYS: readonly AppModuleKey[] = APP_MODULES.map((item) => item.key);

export type RoleModuleMap = Readonly<Record<AppModuleKey, boolean>>;

export type ModuleAccessPolicy = Readonly<{
  roles: Readonly<{
    admin: RoleModuleMap;
    coordinator: RoleModuleMap;
  }>;
  updatedAtIso?: string;
  updatedByUid?: string;
}>;

export type UserModuleOverrides = Readonly<Partial<Record<AppModuleKey, boolean>>>;

function defaultRoleMap(): Record<AppModuleKey, boolean> {
  return {
    carreras: true,
    docentes: true,
    aulas: true,
    grupos: true,
    asignaciones: true,
    horarios: true,
    cohortes: true,
    reportes: true,
    datos_incompletos: true,
    admin: true
  };
}

export function createDefaultModuleAccessPolicy(): ModuleAccessPolicy {
  return {
    roles: {
      admin: defaultRoleMap(),
      coordinator: defaultRoleMap()
    }
  };
}

export function normalizeRoleModuleMap(raw: unknown): RoleModuleMap {
  const result = defaultRoleMap();
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    for (const key of APP_MODULE_KEYS) {
      if (typeof obj[key] === "boolean") {
        result[key] = obj[key];
      }
    }
  }
  return result;
}

export function normalizeModuleAccessPolicy(raw: unknown): ModuleAccessPolicy {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return createDefaultModuleAccessPolicy();
  }
  const obj = raw as Record<string, unknown>;
  const rolesObj =
    obj.roles && typeof obj.roles === "object" && !Array.isArray(obj.roles)
      ? (obj.roles as Record<string, unknown>)
      : {};

  return {
    roles: {
      admin: normalizeRoleModuleMap(rolesObj.admin),
      coordinator: normalizeRoleModuleMap(rolesObj.coordinator)
    },
    updatedAtIso: typeof obj.updatedAtIso === "string" ? obj.updatedAtIso : undefined,
    updatedByUid: typeof obj.updatedByUid === "string" ? obj.updatedByUid : undefined
  };
}

export function normalizeUserModuleOverrides(raw: unknown): UserModuleOverrides {
  const result: Partial<Record<AppModuleKey, boolean>> = {};
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    for (const key of APP_MODULE_KEYS) {
      if (typeof obj[key] === "boolean") {
        result[key] = obj[key];
      }
    }
  }
  return result;
}

export function resolveModuleAccess(input: Readonly<{
  role: UserRole;
  moduleKey: AppModuleKey;
  policy: ModuleAccessPolicy;
  userOverrides?: UserModuleOverrides | null;
}>): boolean {
  // Superadmin always retains full access to every module.
  if (input.role === "superadmin") {
    return true;
  }

  // Per-user override always takes precedence over the role default (allow or block).
  const userSpecific = input.userOverrides?.[input.moduleKey];
  if (typeof userSpecific === "boolean") {
    return userSpecific;
  }

  return input.policy.roles[input.role][input.moduleKey] ?? true;
}

export function computeBlockedModules(
  role: UserRole,
  policy: ModuleAccessPolicy,
  userOverrides?: UserModuleOverrides | null
): AppModuleKey[] {
  if (role === "superadmin") {
    return [];
  }
  return APP_MODULE_KEYS.filter(
    (moduleKey) => !resolveModuleAccess({ role, moduleKey, policy, userOverrides })
  );
}
