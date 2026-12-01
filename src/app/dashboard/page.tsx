import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, UserCheck } from "lucide-react";
import { APP_MODULES, type AppModuleKey } from "@/domain/auth/module-access";
import { LogoutButton } from "@/features/auth/logout-button";
import { getCurrentActorScope } from "@/lib/auth/server-scope";
import { getCurrentServerSession } from "@/lib/auth/server-session";
import { isAdminRole } from "@/lib/auth/session-policy";

export const dynamic = "force-dynamic";

const roleLabels = {
  superadmin: "Superadministrador",
  admin: "Administrador",
  coordinator: "Coordinador"
} as const;

const moduleDescriptions: Record<AppModuleKey, string> = {
  carreras: "Consulta carreras, materias y perfiles requeridos.",
  docentes: "Revisa perfiles, horas y asignaciones por docente.",
  aulas: "Gestiona aulas, plantillas y bloques horarios.",
  grupos: "Organiza grupos, materias y asignaciones.",
  horarios: "Consulta horarios definidos y de trabajo.",
  cohortes: "Consulta trayectorias e historial de materias.",
  reportes: "Revisa asignaciones y descarga reportes CSV.",
  datos_incompletos: "Identifica registros que requieren revisión.",
  admin: "Administra cuentas y accesos según tu rol."
};

export default async function DashboardPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await getCurrentServerSession();
  if (!session.ok) {
    if (session.reason === "missing-session") {
      redirect("/login");
    }
    redirect("/api/auth/clear");
  }

  const scope = await getCurrentActorScope();
  if (!scope.ok) {
    redirect("/api/auth/clear");
  }

  const { user } = session;
  const params = await searchParams;
  const moduleBlockedNotice = params.notice === "module-blocked";
  const blocked = new Set(scope.actor.blockedModules ?? []);

  const visibleModules = APP_MODULES.filter((mod) => {
    if (mod.key === "admin" && !isAdminRole(user.role)) return false;
    return !blocked.has(mod.key);
  });

  return (
    <main id="main-content" tabIndex={-1} className="app-workspace">
      <header className="workspace-heading">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Sesión verificada
            </span>
            <span className="inline-flex items-center rounded-md border border-line-subtle bg-brandSoft px-2.5 py-0.5 text-xs font-semibold text-brand">
              {roleLabels[user.role]}
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Panel principal</h1>
          <p className="text-sm text-muted">
            {user.displayName} · <span className="font-mono text-xs">{user.email}</span>
          </p>
        </div>

        <LogoutButton />
      </header>

      {moduleBlockedNotice ? (
        <div
          role="alert"
          className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
        >
          El módulo solicitado está bloqueado temporalmente para tu cuenta. Consulta con
          Superadministración si necesitas acceso.
        </div>
      ) : null}

      <section aria-labelledby="dashboard-modules">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="dashboard-modules" className="text-lg font-semibold text-ink">
            Módulos habilitados para tu cuenta ({visibleModules.length})
          </h2>
          <Link href="/" className="focus-ring rounded text-sm font-semibold text-brand underline-offset-4 hover:underline">
            Ver estado del entorno local
          </Link>
        </div>
        {visibleModules.length ? (
          <ul className="module-directory">
            {visibleModules.map((mod) => (
              <li key={mod.key}>
                <Link href={mod.href} aria-label={mod.label} className="module-entry focus-ring">
                  <span className="min-w-0">
                    <span className="block text-base font-semibold text-ink">{mod.label}</span>
                    <span className="mt-1 block text-sm text-muted">{moduleDescriptions[mod.key]}</span>
                  </span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-brand" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="border-y border-line py-5 text-sm text-muted">
            Tu cuenta no tiene módulos habilitados. Consulta con Superadministración si necesitas acceso.
          </p>
        )}
      </section>
    </main>
  );
}
