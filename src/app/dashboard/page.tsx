import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight, BookOpen, CalendarDays, CalendarPlus, ClipboardCheck, DoorOpen, FileSpreadsheet,
  GraduationCap, Layers, ShieldCheck, Upload, UserCheck, Users, type LucideIcon
} from "lucide-react";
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

const moduleGroups = ["Planificar clases", "Catálogos e historial", "Revisar y administrar"] as const;
type ModuleGroup = (typeof moduleGroups)[number];

const moduleDetails: Record<AppModuleKey, { group: ModuleGroup; description: string; icon: LucideIcon }> = {
  grupos: { group: "Planificar clases", description: "Organiza grupos, materias y asignaciones.", icon: Layers },
  asignaciones: { group: "Planificar clases", description: "Asigna docentes, bloques horarios y materias por grupo.", icon: CalendarPlus },
  docentes: { group: "Planificar clases", description: "Revisa perfiles, horas y carga por docente.", icon: Users },
  horarios: { group: "Planificar clases", description: "Consulta horarios definidos y de trabajo.", icon: CalendarDays },
  carreras: { group: "Catálogos e historial", description: "Consulta carreras, materias y perfiles requeridos.", icon: GraduationCap },
  aulas: { group: "Catálogos e historial", description: "Gestiona aulas, plantillas y bloques horarios.", icon: DoorOpen },
  cohortes: { group: "Catálogos e historial", description: "Consulta trayectorias e historial de materias.", icon: BookOpen },
  reportes: { group: "Revisar y administrar", description: "Revisa asignaciones y descarga reportes CSV.", icon: FileSpreadsheet },
  datos_incompletos: { group: "Revisar y administrar", description: "Identifica registros que requieren revisión.", icon: ClipboardCheck },
  admin: { group: "Revisar y administrar", description: "Administra cuentas y accesos según tu rol.", icon: ShieldCheck }
};

const csvImporters = [
  { module: "carreras", kind: "careers", label: "Importar carreras" },
  { module: "carreras", kind: "subjects", label: "Importar materias" },
  { module: "docentes", kind: "teachers", label: "Importar docentes" },
  { module: "aulas", kind: "classrooms", label: "Importar aulas" },
  { module: "grupos", kind: "groups", label: "Importar grupos" }
] as const;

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

  const visibleImports = csvImporters.flatMap((item) => {
    if ((item.kind === "careers" || item.kind === "classrooms") && !isAdminRole(user.role)) return [];
    const visibleModule = visibleModules.find(({ key }) => key === item.module);
    return visibleModule ? [{ ...item, href: `${visibleModule.href}#importar-${item.kind}` }] : [];
  });

  return (
    <main id="main-content" tabIndex={-1} className="app-workspace">
      <header className="dashboard-welcome">
        <div className="min-w-0 space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">Panel principal</h1>
          <p className="text-sm leading-6 text-muted">Hola, {user.displayName}. Elige qué quieres hacer hoy.</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Sesión verificada
            </span>
            <span className="inline-flex items-center rounded-md border border-line-subtle bg-brandSoft px-2.5 py-0.5 text-xs font-semibold text-brand">
              {roleLabels[user.role]}
            </span>
          </div>
          <p className="text-xs text-muted">{user.email}</p>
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
        </div>
        {visibleModules.length ? (
          <nav aria-labelledby="dashboard-modules" className="grid gap-6 sm:gap-7">
            {moduleGroups.map((group) => {
              const modules = visibleModules.filter(({ key }) => moduleDetails[key].group === group);
              if (!modules.length) return null;
              return (
                <div key={group}>
                  <h3 className="mb-3 text-sm font-semibold text-brand">{group}</h3>
                  <ul className="module-directory">
                    {modules.map((mod) => {
                      const { description, icon: Icon } = moduleDetails[mod.key];
                      return (
                        <li key={mod.key}>
                          <Link href={mod.href} aria-label={mod.label} className="module-entry focus-ring">
                            <Icon aria-hidden="true" data-module-icon className="mt-0.5 h-5 w-5 shrink-0 text-brand" />
                            <span className="min-w-0">
                              <span className="block text-base font-semibold text-ink">{mod.label}</span>
                              <span className="mt-1.5 block text-sm leading-5 text-muted">{description}</span>
                            </span>
                            <ArrowRight aria-hidden="true" className="mt-1 h-4 w-4 shrink-0 text-brand" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </nav>
        ) : (
          <p className="border-y border-line py-5 text-sm text-muted">
            Tu cuenta no tiene módulos habilitados. Consulta con Superadministración si necesitas acceso.
          </p>
        )}
      </section>

      {visibleImports.length > 0 ? (
        <section aria-labelledby="dashboard-imports" className="border-t border-line pt-5">
          <div className="flex items-center gap-2">
            <Upload aria-hidden="true" className="size-4 text-brand" />
            <h2 id="dashboard-imports" className="font-semibold text-ink">Importar CSV</h2>
          </div>
          <p className="mt-1 text-sm text-muted">Abre el formulario de cada catálogo para descargar su plantilla o cargar un archivo CSV.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {visibleImports.map(({ kind, href, label }) => (
              <Link key={kind} href={href} className="focus-ring inline-flex min-h-10 items-center rounded-md border border-line bg-panel px-3 text-sm font-semibold text-brand hover:bg-brandSoft">
                {label}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </main>
  );
}
