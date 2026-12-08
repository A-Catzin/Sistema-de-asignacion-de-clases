import Image from "next/image";
import { redirect } from "next/navigation";
import logo from "@/assets/LOGO_TUP.png";
import whiteLogo from "@/assets/LOGO_TUP_BLANCO.webp";
import { GoogleLogin } from "@/features/auth/google-login";
import { LoginFeatureCarousel } from "@/features/auth/login-feature-carousel";
import { LoginForm } from "@/features/auth/login-form";
import { allowsLocalPasswordAuth } from "@/lib/auth/google-identity";
import { getCurrentServerSession } from "@/lib/auth/server-session";
import type { SessionNotice } from "@/lib/auth/session-policy";

export const dynamic = "force-dynamic";

const noticeMessages: Record<SessionNotice, string> = {
  "session-expired": "Tu sesión venció o fue cerrada. Inicia sesión nuevamente para continuar.",
  "privileges-changed":
    "Tus permisos fueron actualizados. Inicia sesión nuevamente para aplicar los cambios.",
  "account-inactive": "Tu cuenta no está activa en este momento. Consulta con administración."
};

const overviewPillars = [
  {
    title: "Catálogos y carga CSV",
    description:
      "Registra o importa docentes, materias, grupos y aulas con control de acceso por rol y deduplicación automática entre coordinaciones."
  },
  {
    title: "Asignación sin choques",
    description:
      "Tablero interactivo por grupo y horario general por docente con detección automática de empalmes, aulas ocupadas y tope semanal de horas."
  },
  {
    title: "Cuadros oficiales y reportes",
    description:
      "Horarios estandarizados del TUP en sus seis formatos institucionales (Escolarizado, Modular y Maestrías) listos para consultar o exportar a CSV."
  }
] as const;

function resolveNotice(value: string | string[] | undefined): SessionNotice | null {
  if (typeof value !== "string") return null;
  if (value in noticeMessages) {
    return value as SessionNotice;
  }
  return null;
}

export default async function LoginPage({
  searchParams
}: Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>) {
  const session = await getCurrentServerSession();
  if (session.ok) {
    redirect("/dashboard");
  }

  const resolvedParams = await searchParams;
  const notice = resolveNotice(resolvedParams.notice);
  if (!notice && session.reason !== "missing-session") {
    redirect("/api/auth/clear");
  }

  return (
    <main id="main-content" tabIndex={-1} className="app-workspace login-landing">
      <div className="login-hero-grid">
        <div className="login-intro dark:!bg-[#1e3a5f]">
          <h1>Sistema de Asignación de Clases</h1>
          <p>
            Plataforma académica del Tecnológico Universitario Playacar para planificar grupos,
            asignar docentes sin choques de horario y emitir cuadros oficiales por modalidad.
          </p>

          <div
            aria-hidden="true"
            className="mt-6 overflow-hidden rounded-lg border border-white/20 bg-white/[0.06]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 bg-black/15 px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-100">
              <span>INGENIERÍA EN SISTEMAS · ISC-3A</span>
              <span className="text-[var(--institutional-gold)]">AULA A-101 · MATUTINO</span>
            </div>
            <div className="grid grid-cols-3 divide-x divide-white/15 border-b border-white/15 bg-white/[0.08] text-center text-[10px] font-bold uppercase tracking-wider text-slate-200">
              <div className="py-1.5">Lunes</div>
              <div className="py-1.5">Martes</div>
              <div className="py-1.5">Miércoles</div>
            </div>
            <div className="grid grid-cols-3 divide-x divide-white/15 text-[11px] leading-snug text-white">
              <div className="p-2.5">
                <div className="text-[10px] font-semibold tabular-nums text-[var(--institutional-gold)]">
                  08:00–09:30
                </div>
                <div className="mt-0.5 font-semibold">Bases de Datos</div>
                <div className="text-[10px] text-slate-200">Dra. Ana · 1.5 h</div>
              </div>
              <div className="p-2.5">
                <div className="text-[10px] font-semibold tabular-nums text-[var(--institutional-gold)]">
                  08:00–09:30
                </div>
                <div className="mt-0.5 font-semibold">Álgebra Lineal</div>
                <div className="text-[10px] text-slate-200">Mtro. Carlos · 1.5 h</div>
              </div>
              <div className="p-2.5">
                <div className="text-[10px] font-semibold tabular-nums text-[var(--institutional-gold)]">
                  08:00–09:30
                </div>
                <div className="mt-0.5 font-semibold">Bases de Datos</div>
                <div className="text-[10px] text-slate-200">Dra. Ana · 1.5 h</div>
              </div>
            </div>
            <div className="border-y border-white/15 bg-black/20 py-1 text-center text-[10px] font-bold uppercase tracking-widest text-slate-200">
              Receso
            </div>
            <div className="grid grid-cols-3 divide-x divide-white/15 text-[11px] leading-snug text-white">
              <div className="p-2.5">
                <div className="text-[10px] font-semibold tabular-nums text-[var(--institutional-gold)]">
                  10:00–11:30
                </div>
                <div className="mt-0.5 font-semibold">Redes I</div>
                <div className="text-[10px] text-slate-200">Ing. Diego · 1.5 h</div>
              </div>
              <div className="p-2.5">
                <div className="text-[10px] font-semibold tabular-nums text-[var(--institutional-gold)]">
                  10:00–11:30
                </div>
                <div className="mt-0.5 font-semibold">Programación Web</div>
                <div className="text-[10px] text-slate-200">Dra. Ana · 1.5 h</div>
              </div>
              <div className="p-2.5">
                <div className="text-[10px] font-semibold tabular-nums text-[var(--institutional-gold)]">
                  10:00–11:30
                </div>
                <div className="mt-0.5 font-semibold">Álgebra Lineal</div>
                <div className="text-[10px] text-slate-200">Mtro. Carlos · 1.5 h</div>
              </div>
            </div>
          </div>

          <LoginFeatureCarousel />
        </div>

        <section
          aria-labelledby="login-heading"
          className="login-panel flex flex-col justify-between gap-7"
        >
          <div className="space-y-6">
            <div className="flex justify-center border-b border-line-subtle pb-5">
              <div className="relative h-20 w-60 max-w-full overflow-hidden">
                <Image
                  src={logo}
                  alt=""
                  aria-hidden="true"
                  priority
                  sizes="240px"
                  className="absolute top-1/2 w-full -translate-y-1/2 dark:hidden"
                />
                <Image
                  src={whiteLogo}
                  alt=""
                  aria-hidden="true"
                  priority
                  sizes="240px"
                  className="absolute top-1/2 hidden w-full -translate-y-1/2 dark:block"
                />
              </div>
            </div>

            <div>
              <p className="text-sm leading-6 text-muted">
                Haz clic en el botón de Google y elige tu cuenta institucional para poder ingresar.
              </p>

              <h2
                id="login-heading"
                className="mt-4 text-lg font-bold tracking-tight text-brand dark:text-slate-100 sm:text-xl"
              >
                Iniciar sesión usando tu cuenta en:
              </h2>
            </div>

            {notice ? (
              <div
                className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm leading-6 text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200"
                role="status"
              >
                {noticeMessages[notice]}
              </div>
            ) : null}

            <GoogleLogin
              bootstrapEnabled={(process.env.BOOTSTRAP_ADMIN_TOKEN?.trim().length ?? 0) >= 16}
            />

            {allowsLocalPasswordAuth() &&
            process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true" ? (
              <div className="border-t border-line-subtle pt-4">
                <LoginForm />
              </div>
            ) : null}
          </div>

          <p className="border-t border-line-subtle pt-4 text-xs leading-5 text-muted">
            Acceso exclusivo para Coordinación Académica, Administración y Superadministración del
            Tecnológico Universitario Playacar. Si necesitas acceso, solicítalo a administración.
          </p>
        </section>
      </div>

      <section
        aria-labelledby="landing-overview-heading"
        className="border-t border-line pt-8"
      >
        <h2
          id="landing-overview-heading"
          className="text-lg font-bold tracking-tight text-ink sm:text-xl"
        >
          Gestión académica pensada para el ciclo escolar
        </h2>
        <div className="mt-5 grid gap-6 md:grid-cols-3 md:gap-8">
          {overviewPillars.map((pillar) => (
            <div key={pillar.title} className="space-y-2 border-t border-line-subtle pt-4">
              <h3 className="text-base font-semibold text-ink">{pillar.title}</h3>
              <p className="text-sm leading-6 text-muted">{pillar.description}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-5 text-xs text-muted">
        <span>Tecnológico Universitario Playacar · Coordinación Académica</span>
        <span>Modalidades: Escolarizado · Modular · Virtual · Maestrías</span>
      </footer>
    </main>
  );
}
