"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import type { listPendingAccessRequests } from "@/application/users/google-access";

type Request = Awaited<ReturnType<typeof listPendingAccessRequests>>[number];

export function AccessRequestPanel({ requests, superadmin }: { requests: Request[]; superadmin: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);

  return (
    <section aria-labelledby="access-requests" className="rounded-xl border border-line bg-card p-6 shadow-subtle">
      <h2 id="access-requests" className="text-base font-semibold text-ink">Solicitudes de acceso</h2>
      <p className="mt-1 text-sm text-muted">
        Aprobar a un coordinador no le asigna carreras ni docentes.
      </p>
      {!requests.length && <p className="mt-4 text-sm text-muted">No hay solicitudes pendientes.</p>}
      <ul className="mt-3 divide-y divide-line">
        {requests.map((request) => (
          <li key={request.uid} className="py-3">
            <form className="flex flex-wrap items-end justify-between gap-3" onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const decision = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
              const role = new FormData(form).get("role") ?? "coordinator";
              if (decision !== "approve" && decision !== "reject") return;
              setMessage(null);
              start(async () => {
                try {
                  const response = await fetch("/api/admin/access-requests", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
                    body: JSON.stringify({ uid: request.uid, decision, role })
                  });
                  const result = await response.json();
                  if (!response.ok) {
                    setMessage({ text: result.error ?? "No se pudo resolver la solicitud.", error: true });
                    return;
                  }
                  setMessage({ text: decision === "approve" ? "Acceso aprobado." : "Solicitud rechazada." });
                  router.refresh();
                } catch {
                  setMessage({ text: "No se pudo guardar la decisión. Inténtalo de nuevo.", error: true });
                }
              });
            }}>
              <div className="min-w-0">
                <p className="font-medium text-ink">{request.displayName}</p>
                <p className="break-all text-sm text-muted">{request.email}</p>
              </div>
              <div className="flex flex-wrap items-end gap-2">
                {superadmin && (
                  <label className="text-sm text-ink">
                    Rol
                    <select name="role" className="focus-ring ml-2 rounded-md border border-line bg-panel p-2 text-ink">
                      <option value="coordinator">Coordinador</option>
                      <option value="admin">Administrador</option>
                    </select>
                  </label>
                )}
                <Button type="submit" value="approve" disabled={pending}>Aprobar</Button>
                <Button type="submit" value="reject" variant="secondary" disabled={pending}>Rechazar</Button>
              </div>
            </form>
          </li>
        ))}
      </ul>
      {message && <p className={message.error ? "mt-3 text-sm text-destructive" : "mt-3 text-sm text-ink"}
        role={message.error ? "alert" : "status"}>{message.text}</p>}
    </section>
  );
}
