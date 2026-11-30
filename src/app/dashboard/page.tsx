import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck, UserCheck } from "lucide-react";
import { APP_MODULES } from "@/domain/auth/module-access";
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
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-card p-6 shadow-subtle">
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

      <section className="rounded-xl border border-line bg-card p-6 shadow-subtle">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 text-brand" aria-hidden="true" />
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-ink">
              Módulos habilitados para tu cuenta ({visibleModules.length})
            </h2>
            <p className="text-sm text-muted">
              Tu identidad y tus permisos de módulo fueron verificados en el servidor mediante
              sesión{" "}
              <code className="rounded bg-panel px-1.5 py-0.5 font-mono text-xs text-ink">
                HttpOnly
              </code>
              .
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              {visibleModules.map((mod) => (
                <Link
                  key={mod.key}
                  href={mod.href}
                  className={
                    mod.key === "admin"
                      ? "focus-ring rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-brandDeep"
                      : "focus-ring rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-ink hover:bg-brandSoft"
                  }
                >
                  {mod.label}
                </Link>
              ))}
              <Link
                href="/"
                className="focus-ring rounded text-xs font-medium text-brand hover:underline"
              >
                Ver estado del entorno local
              </Link>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
