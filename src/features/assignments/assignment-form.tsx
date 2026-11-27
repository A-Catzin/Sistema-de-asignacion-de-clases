"use client";

import { useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

type Target =
  { action: "create"; groupId: string } | { action: "update" | "cancel"; groupId: string; assignmentId: string };

export function AssignmentForm({ target, label, children }: { target: Target; label: string; children?: ReactNode }) {
  const router = useRouter();
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, transition] = useTransition();
  const [feedback, setFeedback] = useState({ text: "", warning: false });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || refreshing) return;
    if (target.action === "cancel" && !window.confirm("¿Cancelar esta asignación? Se conservará su historial.")) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const fields =
      target.action === "cancel"
        ? {}
        : {
            subjectId: values.get("subjectId"),
            teacherId: values.get("teacherId"),
            scheduleBlockId: values.get("scheduleBlockId"),
            assignedHoursHundredths: Math.round(Number(values.get("assignedHours")) * 100),
            classroomId: values.get("classroomId") || null,
            specialDates: String(values.get("specialDates") ?? "")
              .split(/[\s,;]+/)
              .filter(Boolean),
          };
    inFlight.current = true;
    setSaving(true);
    setFeedback({ text: "", warning: false });
    try {
      const res = await fetch("/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify({ ...target, ...fields }),
      });
      const result = await res.json();
      if (!res.ok || result.ok !== true) {
        setFeedback({ text: result.error ?? "No se guardó el cambio. Revisa tu sesión y los datos.", warning: false });
        return;
      }
      const warning = typeof result.warning === "string" ? result.warning : "";
      setFeedback({ text: warning || "Cambio guardado.", warning: Boolean(warning) });
      if (target.action === "create") form.reset();
      transition(() => router.refresh());
    } catch {
      setFeedback({ text: "No se pudo confirmar el cambio. Actualiza la página antes de reintentar.", warning: false });
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <form aria-label={label} onSubmit={submit} className="space-y-2">
      <fieldset disabled={saving || refreshing} className="flex min-w-0 flex-wrap items-end gap-3">
        {children}
        <Button type="submit" variant={target.action === "cancel" ? "danger" : "secondary"}>
          {saving || refreshing ? "Guardando…" : label}
        </Button>
      </fieldset>
      <p
        role="status"
        className={
          feedback.warning
            ? "rounded-md border border-line bg-card p-2 text-sm font-semibold text-ink"
            : "text-sm text-muted"
        }
      >
        {feedback.text}
      </p>
    </form>
  );
}
