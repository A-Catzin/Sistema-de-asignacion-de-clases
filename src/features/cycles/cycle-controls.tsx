"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

type Counts = { created: number; graduated: number; skipped: number; needsInitial: number; pending: number };
type Progress = { status: "pending" | "completed"; scanComplete: boolean; counts: Counts };
const labels = {
  created: "Grupos creados",
  graduated: "Cohortes completadas",
  skipped: "Omitidas",
  needsInitial: "Sin grupo inicial",
  pending: "Pendientes por corregir",
} satisfies Record<keyof Counts, string>;
const pendingReasons: Record<string, string> = {
  "invalid-next-quarter-subjects": "Revisa las materias y horas del siguiente cuatrimestre.",
  "invalid-curriculum": "Revisa la carrera y su plan de estudios.",
  "invalid-previous-group": "Revisa los datos del grupo anterior.",
  "cohort-quarter-mismatch": "El cuatrimestre no coincide con el grupo anterior.",
  "missing-initial-group": "No se encontró el grupo inicial vinculado.",
  "no-eligible-next-subjects": "No quedan materias sin cursar para el siguiente cuatrimestre.",
};

export function CycleControls({
  cycleId,
  draft,
  pendingElsewhere,
  initial,
}: {
  cycleId: string;
  draft: boolean;
  pendingElsewhere: boolean;
  initial: Progress | null;
}) {
  const router = useRouter();
  const [progress, setProgress] = useState<Progress | null>(null);
  const [notice, setNotice] = useState("");
  const [running, setRunning] = useState(false);
  const [refreshing, refresh] = useTransition();
  const inFlight = useRef(false);
  const current = progress ?? initial;

  async function submit(activate: boolean) {
    if (inFlight.current || refreshing) return;
    if (activate && !window.confirm("¿Activar este ciclo? Si hay un ciclo activo, se cerrará.")) return;
    inFlight.current = true;
    setRunning(true);
    setNotice("");
    try {
      const endpoint = "/api/cycle-activation" + (activate ? "" : "/advance");
      // A browser batch is interruptible: each response represents one committed step.
      const steps = activate || current?.scanComplete ? 1 : 10;
      let lastIssue = "";
      for (let i = 0; i < steps; i++) {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
          body: JSON.stringify({ cycleId }),
        });
        const result = await response.json();
        if (!response.ok || !result.ok) {
          setNotice(result.error ?? "No se pudo procesar el ciclo.");
          return;
        }
        if (activate) {
          setNotice("Ciclo activado. Reanuda el avance para procesar sus cohortes.");
          break;
        }
        setProgress(result.job);
        if (result.last?.status === "pending") {
          const reason = pendingReasons[result.last.reason] ?? "Revisa el historial y los datos de la cohorte.";
          lastIssue = `Cohorte ${result.last.cohortId}: ${reason}`;
        }
        if (result.job.scanComplete || result.job.status === "completed") break;
      }
      if (lastIssue) setNotice(lastIssue);
    } catch {
      setNotice("No se pudo confirmar el último paso. El avance guardado se puede reanudar.");
    } finally {
      refresh(() => router.refresh());
      setRunning(false);
      inFlight.current = false;
    }
  }

  const busy = running || refreshing;
  return (
    <div className="mt-2 space-y-2">
      {draft && (
        <Button variant="secondary" disabled={busy || pendingElsewhere} onClick={() => submit(true)}>
          {busy ? "Activando…" : "Activar ciclo"}
        </Button>
      )}
      {draft && pendingElsewhere && (
        <p className="text-xs text-muted">Termina el avance del ciclo activo antes de activar otro.</p>
      )}
      {current && (
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink">
            {current.status === "completed" ? "Avance completado" : "Avance pendiente"}
          </p>
          <dl className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
            {(Object.keys(labels) as (keyof Counts)[]).map((key) => (
              <div key={key} className="flex gap-1">
                <dt>{labels[key]}:</dt>
                <dd>{current.counts[key]}</dd>
              </div>
            ))}
          </dl>
          {current.status === "pending" && (
            <Button variant="secondary" disabled={busy} onClick={() => submit(false)}>
              {busy ? "Procesando…" : "Reanudar avance"}
            </Button>
          )}
          {current.scanComplete && current.counts.pending > 0 && (
            <p className="text-xs text-muted">Corrige los datos pendientes y reanuda para volver a intentarlo.</p>
          )}
        </div>
      )}
      <p role="status" aria-live="polite" className="break-words text-sm text-muted">
        {notice}
      </p>
    </div>
  );
}
