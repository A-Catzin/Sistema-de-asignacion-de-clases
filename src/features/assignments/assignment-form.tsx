"use client";

import { useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, type ButtonProps } from "@/components/ui/button";

type Target =
  { action: "create"; groupId: string } | { action: "update" | "cancel"; groupId: string; assignmentId: string };

export function AssignmentForm({
  target,
  label,
  variant,
  children
}: {
  target: Target;
  label: string;
  variant?: ButtonProps["variant"];
  children?: ReactNode;
}) {
  const router = useRouter();
  const inFlight = useRef(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, transition] = useTransition();
  const [feedback, setFeedback] = useState({ text: "", warning: false });

  const isCancel = target.action === "cancel";
  const resolvedVariant: ButtonProps["variant"] = variant ?? (isCancel ? "ghost" : "primary");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || refreshing) return;
    if (isCancel && !window.confirm("¿Cancelar esta asignación? Se conservará su historial.")) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const fields = isCancel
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
    <form aria-label={label} onSubmit={submit} className="space-y-2.5">
      <fieldset disabled={saving || refreshing} className={children ? "min-w-0 space-y-3" : "inline-flex"}>
        {children ? (
          <>
            <div className="grid w-full gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
            <div>
              <Button type="submit" variant={resolvedVariant}>
                {saving || refreshing ? "Guardando…" : label}
              </Button>
            </div>
          </>
        ) : (
          <Button
            type="submit"
            variant={resolvedVariant}
            className={
              isCancel && resolvedVariant === "ghost"
                ? "border border-destructive/30 text-destructive hover:bg-red-50 dark:hover:bg-red-950/40"
                : undefined
            }
          >
            {saving || refreshing ? "Guardando…" : label}
          </Button>
        )}
      </fieldset>
      <p
        role="status"
        className={
          feedback.text
            ? feedback.warning
              ? "rounded-md border border-amber-300 bg-amber-50 p-2.5 text-sm font-semibold text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100"
              : "text-sm text-muted"
            : "sr-only"
        }
      >
        {feedback.text}
      </p>
    </form>
  );
}
