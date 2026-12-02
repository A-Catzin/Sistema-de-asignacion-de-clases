import { describe, expect, it } from "vitest";
import {
  APP_MODULES,
  computeBlockedModules,
  createDefaultModuleAccessPolicy,
  resolveModuleAccess
} from "../../src/domain/auth/module-access";

describe("Superadmin role and module access precedence (user override > role default)", () => {
  it("defaults all 10 modules (including asignaciones) to enabled for admin and coordinator", () => {
    const policy = createDefaultModuleAccessPolicy();
    expect(APP_MODULES.some((mod) => mod.key === "asignaciones" && mod.href === "/asignaciones")).toBe(true);
    for (const mod of APP_MODULES) {
      expect(policy.roles.admin[mod.key]).toBe(true);
      expect(policy.roles.coordinator[mod.key]).toBe(true);
    }
  });

  it("always allows superadmin regardless of role blocks or overrides", () => {
    const policy = createDefaultModuleAccessPolicy();
    expect(
      resolveModuleAccess({
        role: "superadmin",
        moduleKey: "admin",
        policy,
        userOverrides: { admin: false }
      })
    ).toBe(true);
    expect(computeBlockedModules("superadmin", policy, { reportes: false })).toEqual([]);
  });

  it("applies role-level blocks and lets per-user overrides win in both directions", () => {
    const base = createDefaultModuleAccessPolicy();
    const policy = {
      roles: {
        admin: { ...base.roles.admin, reportes: false },
        coordinator: { ...base.roles.coordinator, grupos: false, horarios: true }
      }
    };

    // Role-level block applies when user has no override.
    expect(
      resolveModuleAccess({
        role: "coordinator",
        moduleKey: "grupos",
        policy
      })
    ).toBe(false);

    // Per-user allow overrides role-level block.
    expect(
      resolveModuleAccess({
        role: "coordinator",
        moduleKey: "grupos",
        policy,
        userOverrides: { grupos: true }
      })
    ).toBe(true);

    // Per-user block overrides role-level allow.
    expect(
      resolveModuleAccess({
        role: "coordinator",
        moduleKey: "horarios",
        policy,
        userOverrides: { horarios: false }
      })
    ).toBe(false);

    expect(
      computeBlockedModules("coordinator", policy, { grupos: true, horarios: false })
    ).toEqual(["horarios"]);

    expect(computeBlockedModules("admin", policy, undefined)).toEqual(["reportes"]);
  });
});
