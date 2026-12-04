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
          <Button className="w-full" disabled={isPending} onClick={() => authenticate()}>
            {isPending ? "Verificando cuenta…" : "Entrar con Google"}
          </Button>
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
