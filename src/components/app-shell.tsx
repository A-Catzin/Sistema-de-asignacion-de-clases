"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  BookOpen,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ClipboardCheck,
  DoorOpen,
  FileSpreadsheet,
  GraduationCap,
  Layers,
  LayoutDashboard,
  Menu,
  ShieldCheck,
  Upload,
  Users,
  X,
  type LucideIcon
} from "lucide-react";
import logo from "@/assets/LOGO_TUP.png";
import whiteLogo from "@/assets/LOGO_TUP_BLANCO.webp";
import { ThemeToggle } from "@/components/theme-toggle";
import { APP_MODULES, type AppModuleKey } from "@/domain/auth/module-access";
import { cn } from "@/lib/utils";

export interface ShellActor {
  displayName: string;
  email: string;
  role: "superadmin" | "admin" | "coordinator";
  blockedModules: readonly AppModuleKey[];
}

interface NavSection {
  id: string;
  label: string;
  keys: readonly AppModuleKey[];
}

const NAV_SECTIONS: readonly NavSection[] = [
  { id: "planificar", label: "Planificar clases", keys: ["grupos", "asignaciones", "docentes", "horarios"] },
  { id: "catalogos", label: "Catálogos e historial", keys: ["carreras", "aulas", "cohortes"] },
  { id: "gestion", label: "Revisar y administrar", keys: ["reportes", "datos_incompletos", "admin"] }
];

const MODULE_ICONS: Record<AppModuleKey, LucideIcon> = {
  grupos: Layers,
  asignaciones: CalendarPlus,
  docentes: Users,
  horarios: CalendarDays,
  carreras: GraduationCap,
  aulas: DoorOpen,
  cohortes: BookOpen,
  reportes: FileSpreadsheet,
  datos_incompletos: ClipboardCheck,
  admin: ShieldCheck
};

const TOPBAR_SHORT_LABELS: Record<AppModuleKey, string> = {
  grupos: "Grupos",
  asignaciones: "Asignaciones",
  docentes: "Docentes",
  horarios: "Horarios",
  carreras: "Oferta",
  aulas: "Aulas",
  cohortes: "Cohortes",
  reportes: "Reportes",
  datos_incompletos: "Pendientes",
  admin: "Admin"
};

const ROLE_LABELS: Record<ShellActor["role"], string> = {
  superadmin: "Superadmin",
  admin: "Admin",
  coordinator: "Coordinación"
};

const logoSizes = "(max-width: 639px) 136px, 158px";

function BrandWordmark({ href }: { href: string }) {
  return (
    <Link href={href} className="tup-wordmark focus-ring">
      <Image
        src={logo}
        alt="Tecnológico Universitario Playacar"
        sizes={logoSizes}
        className="dark:hidden"
      />
      <Image
        src={whiteLogo}
        alt="Tecnológico Universitario Playacar"
        sizes={logoSizes}
        className="tup-wordmark-dark hidden dark:block"
      />
    </Link>
  );
}

export function AppShell({
  actor,
  initialDark,
  cookieName,
  children
}: {
  actor: ShellActor | null;
  initialDark: boolean;
  cookieName: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    planificar: true,
    catalogos: true,
    gestion: true
  });

  const isAdmin = actor?.role === "admin" || actor?.role === "superadmin";
  const showAdminSidebar = Boolean(actor && isAdmin && pathname !== "/login");

  const blocked = new Set(actor?.blockedModules ?? []);
  const visibleModules = actor
    ? APP_MODULES.filter((mod) => {
        if (mod.key === "admin" && !isAdmin) return false;
        return !blocked.has(mod.key);
      })
    : [];
  const visibleByKey = new Map(visibleModules.map((mod) => [mod.key, mod]));

  function toggleSection(id: string) {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function isActiveRoute(href: string): boolean {
    if (href === "/dashboard") return pathname === "/dashboard";
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  function renderSidebarSections(onNavigate?: () => void) {
    return (
      <div className="space-y-4">
        <Link
          href="/dashboard"
          onClick={onNavigate}
          className={cn(
            "focus-ring flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm transition-colors",
            isActiveRoute("/dashboard")
              ? "bg-[#1e3a5f]/10 font-semibold text-[#1e3a5f] dark:bg-brandSoft dark:text-brand"
              : "font-medium text-slate-600 hover:bg-[#e8edf5]/60 hover:text-[#1e3a5f] dark:text-slate-300 dark:hover:bg-slate-800"
          )}
        >
          <LayoutDashboard className="size-4 shrink-0" aria-hidden="true" />
          <span>Panel principal</span>
        </Link>

        <Link
          href="/cargar-datos"
          onClick={onNavigate}
          aria-current={isActiveRoute("/cargar-datos") ? "page" : undefined}
          className={cn(
            "focus-ring flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm transition-colors",
            isActiveRoute("/cargar-datos")
              ? "bg-[#1e3a5f]/10 font-semibold text-[#1e3a5f] dark:bg-brandSoft dark:text-brand"
              : "font-medium text-slate-600 hover:bg-[#e8edf5]/60 hover:text-[#1e3a5f] dark:text-slate-300 dark:hover:bg-slate-800"
          )}
        >
          <Upload className="size-4 shrink-0" aria-hidden="true" />
          <span>Carga guiada</span>
        </Link>

        {NAV_SECTIONS.map((section) => {
          const items = section.keys
            .map((key) => visibleByKey.get(key))
            .filter((mod): mod is (typeof APP_MODULES)[number] => Boolean(mod));
          if (items.length === 0) return null;
          const isOpen = openSections[section.id] !== false;

          return (
            <div key={section.id} className="space-y-1">
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => toggleSection(section.id)}
                className="focus-ring flex min-h-[36px] w-full items-center justify-between rounded-lg px-3 text-xs font-semibold uppercase tracking-wider text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <span>{section.label}</span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn("size-3.5 transition-transform", isOpen ? "rotate-0" : "-rotate-90")}
                />
              </button>

              {isOpen ? (
                <ul className="space-y-0.5">
                  {items.map((mod) => {
                    const Icon = MODULE_ICONS[mod.key];
                    const active = isActiveRoute(mod.href);
                    return (
                      <li key={mod.key}>
                        <Link
                          href={mod.href}
                          onClick={onNavigate}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "focus-ring flex min-h-[44px] items-center gap-3 rounded-xl px-3 text-sm transition-colors",
                            active
                              ? "bg-[#1e3a5f]/10 font-semibold text-[#1e3a5f] dark:bg-brandSoft dark:text-brand"
                              : "font-medium text-slate-600 hover:bg-[#e8edf5]/60 hover:text-[#1e3a5f] dark:text-slate-300 dark:hover:bg-slate-800"
                          )}
                        >
                          <Icon className="size-4 shrink-0" aria-hidden="true" />
                          <span className="truncate">{mod.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          );
        })}
      </div>
    );
  }

  if (showAdminSidebar && actor) {
    return (
      <>
        <a className="tup-skip focus-ring" href="#main-content">
          Ir al contenido
        </a>

        {/* Desktop fixed 256px sidebar */}
        <aside
          aria-label="Menú lateral de administración"
          className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-64 lg:flex-col border-r border-slate-200 bg-white shadow-card dark:border-line dark:bg-card"
        >
          <div className="flex h-16 items-center border-b border-slate-100 px-4 dark:border-line">
            <BrandWordmark href="/dashboard" />
          </div>

          <nav aria-label="Navegación principal" className="flex-1 overflow-y-auto px-3 py-4">
            {renderSidebarSections()}
          </nav>

          <div className="border-t border-slate-100 p-3 dark:border-line">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink">{actor.displayName}</p>
                <span className="mt-0.5 inline-flex items-center rounded-full bg-[#fef9ee] px-2 py-0.5 text-[11px] font-semibold text-[#8a5a00] dark:bg-[#2e2412] dark:text-[#f8c76b]">
                  {ROLE_LABELS[actor.role]}
                </span>
              </div>
              <ThemeToggle initialDark={initialDark} cookieName={cookieName} />
            </div>
          </div>
        </aside>

        {/* Mobile top bar for admin */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200 bg-white/85 px-4 backdrop-blur-md lg:hidden dark:border-line dark:bg-slate-900/90">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Abrir menú de navegación"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen(true)}
              className="focus-ring inline-flex size-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-[#e8edf5] hover:text-[#1e3a5f] dark:border-line dark:bg-card dark:text-slate-200"
            >
              <Menu className="size-5" aria-hidden="true" />
            </button>
            <BrandWordmark href="/dashboard" />
          </div>
          <ThemeToggle initialDark={initialDark} cookieName={cookieName} />
        </header>

        {/* Mobile collapsible drawer */}
        {mobileMenuOpen ? (
          <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Menú de navegación">
            <div
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <div className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-lg dark:bg-card">
              <div className="flex h-14 items-center justify-between border-b border-slate-100 px-4 dark:border-line">
                <span className="text-sm font-bold text-[#1e3a5f] dark:text-brand">Navegación</span>
                <button
                  type="button"
                  aria-label="Cerrar menú de navegación"
                  onClick={() => setMobileMenuOpen(false)}
                  className="focus-ring inline-flex size-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <X className="size-5" aria-hidden="true" />
                </button>
              </div>
              <nav aria-label="Navegación móvil" className="flex-1 overflow-y-auto px-3 py-4">
                {renderSidebarSections(() => setMobileMenuOpen(false))}
              </nav>
            </div>
          </div>
        ) : null}

        <div className="min-w-0 lg:pl-64">{children}</div>
      </>
    );
  }

  // Operational roles (coordinator) & public routes (/login): fixed translucent top bar + centered max-w-7xl content
  return (
    <>
      <a className="tup-skip focus-ring" href="#main-content">
        Ir al contenido
      </a>
      <header className="tup-masthead">
        <div className="tup-masthead-inner">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <BrandWordmark href={actor ? "/dashboard" : "/login"} />
            {!actor ? (
              <span className="tup-masthead-label hidden min-[360px]:block">Coordinación académica</span>
            ) : null}
          </div>

          {actor ? (
            <nav
              aria-label="Navegación principal"
              className="hidden min-w-0 flex-1 items-center justify-start gap-1 overflow-x-auto px-2 lg:flex"
            >
              <Link
                href="/dashboard"
                aria-current={isActiveRoute("/dashboard") ? "page" : undefined}
                className={cn(
                  "focus-ring inline-flex min-h-[38px] shrink-0 items-center rounded-xl px-2.5 text-sm transition-colors",
                  isActiveRoute("/dashboard")
                    ? "bg-[#1e3a5f]/10 font-semibold text-[#1e3a5f] dark:bg-brandSoft dark:text-brand"
                    : "font-medium text-slate-600 hover:bg-[#e8edf5]/60 hover:text-[#1e3a5f] dark:text-slate-300"
                )}
              >
                Panel
              </Link>
              <Link
                href="/cargar-datos"
                aria-current={isActiveRoute("/cargar-datos") ? "page" : undefined}
                className={cn(
                  "focus-ring inline-flex min-h-[38px] shrink-0 items-center rounded-xl px-2.5 text-sm transition-colors",
                  isActiveRoute("/cargar-datos")
                    ? "bg-[#1e3a5f]/10 font-semibold text-[#1e3a5f] dark:bg-brandSoft dark:text-brand"
                    : "font-medium text-slate-600 hover:bg-[#e8edf5]/60 hover:text-[#1e3a5f] dark:text-slate-300"
                )}
              >
                Cargar datos
              </Link>
              {visibleModules.map((mod) => {
                const active = isActiveRoute(mod.href);
                return (
                  <Link
                    key={mod.key}
                    href={mod.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "focus-ring inline-flex min-h-[38px] shrink-0 items-center rounded-xl px-2.5 text-sm transition-colors",
                      active
                        ? "bg-[#1e3a5f]/10 font-semibold text-[#1e3a5f] dark:bg-brandSoft dark:text-brand"
                        : "font-medium text-slate-600 hover:bg-[#e8edf5]/60 hover:text-[#1e3a5f] dark:text-slate-300"
                    )}
                  >
                    {TOPBAR_SHORT_LABELS[mod.key]}
                  </Link>
                );
              })}
            </nav>
          ) : null}

          <div className="flex shrink-0 items-center gap-2">
            {actor ? (
              <button
                type="button"
                aria-label="Abrir menú de navegación"
                aria-expanded={mobileMenuOpen}
                onClick={() => setMobileMenuOpen((prev) => !prev)}
                className="focus-ring inline-flex size-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-[#e8edf5] hover:text-[#1e3a5f] lg:hidden dark:border-line dark:bg-card dark:text-slate-200"
              >
                {mobileMenuOpen ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
              </button>
            ) : null}
            <ThemeToggle initialDark={initialDark} cookieName={cookieName} />
          </div>
        </div>

        {actor && mobileMenuOpen ? (
          <nav
            aria-label="Navegación móvil"
            className="border-t border-slate-200 bg-white px-4 py-3 shadow-card lg:hidden dark:border-line dark:bg-card"
          >
            <div className="grid gap-1">
              <Link
                href="/dashboard"
                onClick={() => setMobileMenuOpen(false)}
                className={cn(
                  "focus-ring flex min-h-[44px] items-center rounded-xl px-3 text-sm",
                  isActiveRoute("/dashboard")
                    ? "bg-[#1e3a5f]/10 font-semibold text-[#1e3a5f]"
                    : "font-medium text-slate-600 hover:bg-[#e8edf5]/60"
                )}
              >
                Panel principal
              </Link>
              <Link
                href="/cargar-datos"
                onClick={() => setMobileMenuOpen(false)}
                className={cn(
                  "focus-ring flex min-h-[44px] items-center rounded-xl px-3 text-sm",
                  isActiveRoute("/cargar-datos")
                    ? "bg-[#1e3a5f]/10 font-semibold text-[#1e3a5f]"
                    : "font-medium text-slate-600 hover:bg-[#e8edf5]/60"
                )}
              >
                Carga guiada de datos
              </Link>
              {visibleModules.map((mod) => (
                <Link
                  key={mod.key}
                  href={mod.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className={cn(
                    "focus-ring flex min-h-[44px] items-center rounded-xl px-3 text-sm",
                    isActiveRoute(mod.href)
                      ? "bg-[#1e3a5f]/10 font-semibold text-[#1e3a5f]"
                      : "font-medium text-slate-600 hover:bg-[#e8edf5]/60"
                  )}
                >
                  {mod.label}
                </Link>
              ))}
            </div>
          </nav>
        ) : null}
      </header>
      {children}
    </>
  );
}
