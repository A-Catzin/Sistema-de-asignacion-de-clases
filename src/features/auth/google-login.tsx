"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { GoogleAuthProvider, signInWithPopup, signOut, type User } from "firebase/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getFirebaseClientAuth } from "@/infrastructure/firebase/client";

type RequestStatus = "not-requested" | "pending" | "rejected" | "approved";
const messages: Record<RequestStatus, string> = {
  "not-requested": "Tu cuenta de Google no tiene acceso al sistema. Puedes enviar una solicitud a administración.",
  pending: "Tu solicitud está pendiente de revisión. Vuelve a iniciar sesión después de que administración te confirme la aprobación.",
  rejected: "Tu solicitud no fue aprobada. Si necesitas ayuda, comunícate con administración.",
  approved: "Tu solicitud fue aprobada. Vuelve a iniciar sesión para acceder."
};

async function post(path: string, body: object, extra?: Record<string, string>) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", ...extra },
    body: JSON.stringify(body)
  });
  return { ok: response.ok, ...await response.json() } as {
    ok: boolean; reason?: string; error?: string; status?: RequestStatus;
  };
}

function GoogleBrandIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.88-3c-1.07.72-2.45 1.15-4.05 1.15-3.12 0-5.76-2.11-6.7-4.94H1.29v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.29a12 12 0 0 0 0 10.8l4.01-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.6l4.01 3.1c.94-2.83 3.58-4.94 6.7-4.94Z"
      />
    </svg>
  );
}

export function GoogleLogin({ bootstrapEnabled }: { bootstrapEnabled: boolean }) {
  const router = useRouter();
  const [isPending, start] = useTransition();
  const [applicant, setApplicant] = useState<User | null>(null);
  const [status, setStatus] = useState<RequestStatus>("not-requested");
  const [error, setError] = useState("");
  const [setup, setSetup] = useState(false);

  function authenticate(operatorToken?: string) {
    setError("");
    start(async () => {
      try {
        const auth = await getFirebaseClientAuth();
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        const { user } = await signInWithPopup(auth, provider);
        const idToken = await user.getIdToken(true);
        if (operatorToken !== undefined) {
          const bootstrap = await post("/api/admin/bootstrap", { idToken }, { "X-Bootstrap-Token": operatorToken });
          if (!bootstrap.ok) {
            await signOut(auth);
            setError(bootstrap.error ?? "No se pudo completar la configuración inicial.");
            return;
          }
        }
        const session = await post("/api/auth/session", { idToken });
        if (session.ok) {
          await signOut(auth).catch(() => undefined);
          router.replace("/dashboard");
          router.refresh();
        } else if (session.reason === "profile-not-found" && operatorToken === undefined) {
          const access = await post("/api/auth/access-request", { idToken, intent: "status" });
          if (!access.ok || !access.status) {
            await signOut(auth);
            setError(access.error ?? "No se pudo consultar el estado del acceso.");
            return;
          }
          setStatus(access.status);
          setApplicant(user);
        } else {
          await signOut(auth);
          setError(session.error ?? "No se pudo iniciar sesión.");
        }
      } catch {
        setError("No se pudo iniciar sesión con Google. Verifica que la ventana de Google pueda abrirse e inténtalo de nuevo.");
      }
    });
  }

  return (
    <div className="space-y-4">
      {applicant ? (
        <div className="space-y-3 rounded-xl border border-line bg-panel p-4">
          <h3 className="font-semibold text-ink">Acceso a la aplicación</h3>
          <p className="break-all text-sm text-ink">{applicant.email}</p>
          <p className="text-sm text-muted" role="status">{messages[status]}</p>
          <div className="flex flex-wrap gap-2">
            {status === "not-requested" && (
              <Button disabled={isPending} onClick={() => {
                setError("");
                start(async () => {
                  try {
                    const result = await post("/api/auth/access-request", {
                      idToken: await applicant.getIdToken(), intent: "request"
                    });
                    if (result.ok && result.status) setStatus(result.status);
                    else setError(result.error ?? "No se pudo enviar la solicitud.");
                  } catch {
                    setError("No se pudo enviar la solicitud. Vuelve a iniciar sesión si el problema continúa.");
                  }
                });
              }}>Solicitar acceso</Button>
            )}
            <Button variant="secondary" disabled={isPending} onClick={() => start(async () => {
              await signOut(await getFirebaseClientAuth()).catch(() => undefined);
              setApplicant(null);
              setError("");
            })}>Volver al inicio de sesión</Button>
          </div>
        </div>
      ) : setup ? (
        <form className="space-y-3" onSubmit={(event) => {
          event.preventDefault();
          authenticate(String(new FormData(event.currentTarget).get("operatorToken") ?? "").trim());
          event.currentTarget.reset();
        }}>
          <label className="block text-sm font-medium text-ink">
            Código de configuración inicial
            <Input name="operatorToken" type="password" autoComplete="off" required minLength={16} className="mt-1" />
          </label>
          <Button type="submit" disabled={isPending}>Configurar con Google</Button>
          <Button variant="ghost" disabled={isPending} onClick={() => { setSetup(false); setError(""); }}>Cancelar</Button>
        </form>
      ) : (
        <>
          <button
            type="button"
            disabled={isPending}
            onClick={() => authenticate()}
            className="focus-ring inline-flex min-h-12 w-full items-center justify-center gap-3 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 shadow-subtle transition-colors hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-600 dark:bg-slate-900/90 dark:text-slate-100 dark:hover:border-slate-500 dark:hover:bg-slate-800"
          >
            <GoogleBrandIcon />
            <span>{isPending ? "Verificando cuenta…" : "Google"}</span>
          </button>
          {bootstrapEnabled && (
            <Button variant="ghost" disabled={isPending} onClick={() => { setSetup(true); setError(""); }}>
              Configurar primer administrador
            </Button>
          )}
        </>
      )}
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
    </div>
  );
}
