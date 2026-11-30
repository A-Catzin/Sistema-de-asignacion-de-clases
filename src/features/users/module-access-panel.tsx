"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Lock, SlidersHorizontal } from "lucide-react";
import type { ManagedModuleUserSummary } from "@/application/users/module-access-service";
import { Button } from "@/components/ui/button";
import {
  APP_MODULES,
  type AppModuleKey,
  type ModuleAccessPolicy
} from "@/domain/auth/module-access";

type OverrideChoice = "inherit" | "allow" | "block";

function toOverrideChoice(value: boolean | undefined): OverrideChoice {
  if (value === true) return "allow";
  if (value === false) return "block";
  return "inherit";
}

export function ModuleAccessPanel({
  initialPolicy,
  initialUsers
}: Readonly<{
  initialPolicy: ModuleAccessPolicy;
  initialUsers: readonly ManagedModuleUserSummary[];
}>) {
  const router = useRouter();
  const [policy, setPolicy] = useState<ModuleAccessPolicy>(initialPolicy);
  const [users, setUsers] = useState<ManagedModuleUserSummary[]>([...initialUsers]);
  const [selectedUid, setSelectedUid] = useState<string>(initialUsers[0]?.uid ?? "");
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const selectedUser = users.find((item) => item.uid === selectedUid) ?? null;

  async function refreshConfig(message: string) {
    const res = await fetch("/api/admin/modules", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as {
        policy: ModuleAccessPolicy;
        users: ManagedModuleUserSummary[];
      };
      setPolicy(data.policy);
      setUsers(data.users);
    }
    router.refresh();
    setFeedback({ kind: "success", text: message });
  }

  function toggleRoleModule(role: "admin" | "coordinator", moduleKey: AppModuleKey, nextEnabled: boolean) {
    setFeedback(null);
    startTransition(async () => {
      const res = await fetch("/api/admin/modules", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest"
        },
        body: JSON.stringify({
          role,
          modules: {
            ...policy.roles[role],
            [moduleKey]: nextEnabled
          }
        })
      });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: payload?.error ?? "No se pudo actualizar el acceso general del rol."
        });
        return;
      }
      await refreshConfig("Acceso general por rol actualizado.");
    });
  }

  function updateSingleUserOverride(
    uid: string,
    moduleKey: AppModuleKey,
    nextChoice: OverrideChoice
  ) {
    const target = users.find((item) => item.uid === uid);
    if (!target) return;

    const overrides: Record<AppModuleKey, OverrideChoice> = {} as Record<
      AppModuleKey,
      OverrideChoice
    >;
    for (const mod of APP_MODULES) {
      overrides[mod.key] =
        mod.key === moduleKey ? nextChoice : toOverrideChoice(target.moduleOverrides[mod.key]);
    }

    setFeedback(null);
    startTransition(async () => {
      const res = await fetch(`/api/admin/modules/users/${uid}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest"
        },
        body: JSON.stringify({ overrides })
      });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: payload?.error ?? "No se pudo guardar la excepción del usuario."
        });
        return;
      }
      await refreshConfig("Excepción de módulo para el usuario guardada.");
    });
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={
            feedback.kind === "error"
              ? "rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
              : "rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      <section className="rounded-xl border border-line bg-card p-6 shadow-subtle">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-brand" aria-hidden="true" />
          <h2 className="text-base font-semibold text-ink">
            Control general de módulos por rol (solo Superadministrador)
          </h2>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Activa o bloquea módulos de forma general para Administradores y Coordinadores. El
          Superadministrador siempre mantiene acceso total.
        </p>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs uppercase text-muted-foreground">
                <th className="py-2 pr-4">Módulo</th>
                <th className="py-2 pr-4">Administrador</th>
                <th className="py-2">Coordinador</th>
              </tr>
            </thead>
            <tbody>
              {APP_MODULES.map((mod) => {
                const adminEnabled = policy.roles.admin[mod.key];
                const coordEnabled = policy.roles.coordinator[mod.key];
                return (
                  <tr key={mod.key} className="border-b border-line-subtle last:border-b-0">
                    <td className="py-2.5 pr-4 font-medium text-ink">{mod.label}</td>
                    <td className="py-2.5 pr-4">
                      <Button
                        disabled={isPending}
                        type="button"
                        variant={adminEnabled ? "secondary" : "primary"}
                        onClick={() => toggleRoleModule("admin", mod.key, !adminEnabled)}
                      >
                        {adminEnabled ? "Habilitado · Bloquear" : "Bloqueado · Activar"}
                      </Button>
                    </td>
                    <td className="py-2.5">
                      <Button
                        disabled={isPending}
                        type="button"
                        variant={coordEnabled ? "secondary" : "primary"}
                        onClick={() => toggleRoleModule("coordinator", mod.key, !coordEnabled)}
                      >
                        {coordEnabled ? "Habilitado · Bloquear" : "Bloqueado · Activar"}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-line bg-card p-6 shadow-subtle">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-brand" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-ink">
                Excepciones de módulos por usuario específico
              </h2>
              <p className="text-xs text-muted-foreground">
                Una regla asignada directamente a un usuario siempre prevalece sobre la regla
                general de su rol.
              </p>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-ink">
            Usuario:
            <select
              aria-label="Seleccionar usuario para excepciones de módulos"
              value={selectedUid}
              onChange={(event) => setSelectedUid(event.target.value)}
              className="focus-ring rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
            >
              {users.length === 0 ? (
                <option value="">Sin usuarios configurables</option>
              ) : (
                users.map((user) => (
                  <option key={user.uid} value={user.uid}>
                    {user.displayName} ({user.role === "admin" ? "Admin" : "Coord"})
                  </option>
                ))
              )}
            </select>
          </label>
        </div>

        {selectedUser ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {APP_MODULES.map((mod) => {
              const choice = toOverrideChoice(selectedUser.moduleOverrides[mod.key]);
              const roleDefault = policy.roles[selectedUser.role][mod.key];
              return (
                <div
                  key={mod.key}
                  className="rounded-lg border border-line-subtle bg-panel p-3 text-xs"
                >
                  <div className="font-semibold text-ink">{mod.label}</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    Rol ({selectedUser.role}): {roleDefault ? "Habilitado" : "Bloqueado"}
                  </div>
                  <select
                    aria-label={`Regla de ${mod.label} para ${selectedUser.displayName}`}
                    disabled={isPending}
                    value={choice}
                    onChange={(event) =>
                      updateSingleUserOverride(
                        selectedUser.uid,
                        mod.key,
                        event.target.value as OverrideChoice
                      )
                    }
                    className="focus-ring mt-2 w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs text-foreground"
                  >
                    <option value="inherit">Heredar del rol</option>
                    <option value="allow">Permitir siempre (override)</option>
                    <option value="block">Bloquear siempre (override)</option>
                  </select>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-4 rounded-md border border-line-subtle bg-panel px-4 py-3 text-sm text-muted">
            No hay administradores o coordinadores registrados para configurar excepciones.
          </p>
        )}
      </section>
    </div>
  );
}
