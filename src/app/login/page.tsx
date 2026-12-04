import Link from "next/link";
import { redirect } from "next/navigation";
import { LoginFeatureCarousel } from "@/features/auth/login-feature-carousel";
import { GoogleLogin } from "@/features/auth/google-login";
import { allowsLocalPasswordAuth } from "@/lib/auth/google-identity";
import { LoginForm } from "@/features/auth/login-form";
import { getCurrentServerSession } from "@/lib/auth/server-session";
import type { SessionNotice } from "@/lib/auth/session-policy";

export const dynamic = "force-dynamic";

const noticeMessages: Record<SessionNotice, string> = {
  "session-expired": "Tu sesión venció o fue cerrada. Inicia sesión nuevamente para continuar.",
  "privileges-changed":
    "Tus permisos fueron actualizados. Inicia sesión nuevamente para aplicar los cambios.",
  "account-inactive": "Tu cuenta no está activa en este momento. Consulta con administración."
};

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
    <main id="main-content" tabIndex={-1} className="app-workspace login-workspace">
      <div className="login-intro dark:!bg-[#1e3a5f]">
        <h1>Sistema de Asignación de Clases</h1>
        <p>Planeación de materias, docentes y horarios del Tecnológico Universitario Playacar.</p>
        <LoginFeatureCarousel />
      </div>
      <section aria-labelledby="login-heading" className="login-panel">
        <h2 id="login-heading" className="text-xl font-bold text-ink">Iniciar sesión</h2>
        <p className="mb-6 mt-2 text-sm text-muted">
          Usa tu cuenta habilitada. Si necesitas acceso, solicítalo a administración.
        </p>

        {notice ? (
          <div
            className="mb-4 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm leading-6 text-blue-800 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200"
            role="status"
          >
            {noticeMessages[notice]}
          </div>
        ) : null}

        <GoogleLogin bootstrapEnabled={(process.env.BOOTSTRAP_ADMIN_TOKEN?.trim().length ?? 0) >= 16} />
        {allowsLocalPasswordAuth() && process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true" ? (
          <div className="mt-5 border-t border-line-subtle pt-4"><LoginForm /></div>
        ) : null}

        <div className="mt-5 border-t border-line-subtle pt-4 text-xs text-muted-foreground">
          <Link href="/" className="focus-ring rounded font-medium text-brand hover:underline">
            Volver al estado del entorno local
          </Link>
        </div>
      </section>
    </main>
  );
}
