import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldAlert, Users } from "lucide-react";
import { getModuleAccessOverview } from "@/application/users/module-access-service";
import { listManagedUsers } from "@/application/users/provisioning";
import {
  canAccessModule,
  canManageUsersAndAdminCatalogs
} from "@/domain/auth/authorization-policy";
import { ModuleAccessPanel } from "@/features/users/module-access-panel";
import { UserManagementPanel } from "@/features/users/user-management-panel";
import { getCurrentActorScope } from "@/lib/auth/server-scope";

export const dynamic = "force-dynamic";

export default async function AdminUsersPage() {
  const scope = await getCurrentActorScope();
  if (!scope.ok) {
    if (scope.status === 401 && scope.reason === "missing-session") {
      redirect("/login");
    }
    redirect("/api/auth/clear");
  }

  const adminCheck = canManageUsersAndAdminCatalogs(scope.actor);
  const moduleCheck = canAccessModule(scope.actor, "admin");
  if (!adminCheck.ok || !moduleCheck.ok) {
    return (
      <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col justify-center px-4 py-10">
        <section className="rounded-xl border border-red-200 bg-card p-6 shadow-subtle dark:border-red-800">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 text-destructive" aria-hidden="true" />
            <div className="space-y-2">
              <h1 className="text-lg font-bold text-ink">Acceso restringido</h1>
              <p className="text-sm text-muted">
                {!moduleCheck.ok
                  ? "El módulo de gestión de usuarios está bloqueado para tu cuenta."
                  : "Solo las cuentas activas con rol de administrador pueden aprovisionar usuarios y modificar permisos."}
              </p>
              <Link
                href="/dashboard"
                className="focus-ring inline-flex rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-ink hover:bg-brandSoft"
              >
                Volver al panel principal
              </Link>
            </div>
          </div>
        </section>
      </main>
    );
  }

  const [listResult, moduleOverview] = await Promise.all([
    listManagedUsers(scope.actor),
    scope.actor.role === "superadmin" ? getModuleAccessOverview(scope.actor) : Promise.resolve(null)
  ]);
  const initialUsers = listResult.ok ? listResult.users : [];

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-card p-6 shadow-subtle">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-md border border-line-subtle bg-brandSoft px-2.5 py-0.5 text-xs font-semibold text-brand">
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            {scope.actor.role === "superadmin" ? "Superadministración" : "Administración"}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Aprovisionamiento y control de cuentas
          </h1>
        </div>
        <Link
          href="/dashboard"
          className="focus-ring rounded-md border border-line bg-panel px-3 py-2 text-xs font-semibold text-ink hover:bg-brandSoft"
        >
          Volver al panel
        </Link>
      </header>

      {scope.actor.role === "superadmin" && moduleOverview?.ok ? (
        <ModuleAccessPanel
          initialPolicy={moduleOverview.policy}
          initialUsers={moduleOverview.users}
        />
      ) : null}

      <UserManagementPanel
        currentActorRole={scope.actor.role}
        currentAdminUid={scope.actor.uid}
        initialUsers={initialUsers}
      />
    </main>
  );
}
