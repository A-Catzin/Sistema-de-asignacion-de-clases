import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight, BookOpen, CalendarDays, CalendarPlus, ClipboardCheck, DoorOpen, FileSpreadsheet,
  GraduationCap, Layers, ShieldCheck, Upload, UserCheck, Users, type LucideIcon
} from "lucide-react";
import { APP_MODULES, type AppModuleKey } from "@/domain/auth/module-access";
import { CatalogWorkbookPanel } from "@/features/catalog-import/catalog-workbook-panel";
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
            <span className="chip-success">
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Sesión verificada
            </span>
            <span className="chip-gold">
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
          className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900 shadow-subtle dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200"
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
                            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#e8edf5] text-[#1e3a5f] dark:bg-brandSoft dark:text-brand">
                              <Icon aria-hidden="true" data-module-icon className="h-5 w-5" />
                            </span>
                            <span className="min-w-0">
                              <span className="block text-base font-semibold text-ink">{mod.label}</span>
                              <span className="mt-1 block text-sm leading-5 text-muted">{description}</span>
                            </span>
                            <ArrowRight aria-hidden="true" className="mt-2 h-4 w-4 shrink-0 text-slate-400" />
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
        <section
          aria-labelledby="guided-import-heading"
          className="sed-card flex flex-wrap items-center justify-between gap-4 p-6"
        >
          <div className="flex items-start gap-3.5">
            <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#fef9ee] text-[#8a5a00] dark:bg-[#2e2412] dark:text-[#f8c76b]">
              <Upload aria-hidden="true" className="size-5" />
            </span>
            <div className="space-y-1">
              <h2 id="guided-import-heading" className="text-base font-bold text-ink">
                ¿Primera vez cargando datos del ciclo?
              </h2>
              <p className="max-w-xl text-sm text-muted">
                Usa el asistente paso a paso para subir carreras, materias, docentes, aulas y grupos en el orden correcto sin errores.
              </p>
            </div>
          </div>
          <Link
            href="/cargar-datos"
            className="focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1e3a5f] px-5 text-sm font-semibold text-white shadow-subtle transition-colors hover:bg-[#182e4c]"
          >
            Abrir asistente de carga
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </section>
      ) : null}

      {visibleImports.length > 0 ? (
        <section aria-labelledby="dashboard-imports" className="sed-card p-6">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-9 items-center justify-center rounded-xl bg-[#e8edf5] text-[#1e3a5f] dark:bg-brandSoft dark:text-brand">
              <Upload aria-hidden="true" className="size-4" />
            </span>
            <div>
              <h2 id="dashboard-imports" className="text-base font-semibold text-ink">Importar CSV</h2>
              <p className="text-sm text-muted">Abre el módulo correspondiente para descargar su plantilla oficial o subir un archivo.</p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2.5">
            {visibleImports.map(({ kind, href, label }) => (
              <Link key={kind} href={href} className="focus-ring inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-[#1e3a5f] shadow-subtle transition-colors hover:border-[#d1dbeb] hover:bg-[#e8edf5] dark:border-line dark:bg-secondary dark:text-brand">
                {label}
              </Link>
            ))}
          </div>
          {isAdminRole(user.role) ? <CatalogWorkbookPanel /> : null}
        </section>
      ) : null}
    </main>
  );
}
