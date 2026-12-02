"use client";

import { useState, useSyncExternalStore, useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button, type ButtonProps } from "@/components/ui/button";

type Action = "create-cycle" | "create-group" | "update-group" | "transition-group" | "add-group-subject"
  | "remove-group-subject" | "adjust-subject-hours" | "set-subject-profile" | "delete-group"
  | "create-cohort" | "replace-manual-history" | "transition-cohort";

const subscribeToHydration = () => () => {};
const clientHydrated = () => true;
const serverHydrated = () => false;

export function CommandForm({
  action,
  label,
  target = {},
  children,
  confirm,
  danger = false,
  variant,
  gridClassName,
  className,
}: {
  action: Action;
  label: string;
  target?: Record<string, string>;
  children?: ReactNode;
  confirm?: string;
  danger?: boolean;
  variant?: ButtonProps["variant"];
  gridClassName?: string;
  className?: string;
}) {
  const router = useRouter();
  const cohortAction = action === "create-cohort" || action === "replace-manual-history" || action === "transition-cohort";
  const cohortForm = cohortAction || (action === "create-group" && Boolean(target.cohortGroupId));
  const hydrated = useSyncExternalStore(subscribeToHydration, clientHydrated, serverHydrated);
  const [saving, setSaving] = useState(false);
  const [refreshing, transition] = useTransition();
  const [message, setMessage] = useState("");
  const resolvedVariant = variant ?? (danger ? "danger" : "secondary");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if ((cohortForm && !hydrated) || saving || refreshing || (confirm && !window.confirm(confirm))) return;
    const data = new FormData(event.currentTarget);
    const fields: Record<string, unknown> = Object.fromEntries(data);
    if ("hours" in fields) { fields.plannedHoursHundredths = Math.round(Number(fields.hours) * 100); delete fields.hours; }
    if ("quarter" in fields) fields.quarter = Number(fields.quarter);
    if ("classroomId" in fields) fields.classroomId ||= null;
    if ("requiredProfileCode" in fields) fields.requiredProfileCode ||= null;
    if (action === "create-group") fields.subjects = [];
    if (action === "create-cycle") {
      for (const key of ["module1Dates", "module2Dates"]) fields[key] = String(fields[key] ?? "").split(/[\s,;]+/).filter(Boolean);
    }
    if (action === "create-cohort") fields.currentQuarter = Number(fields.currentQuarter);
    if (action === "replace-manual-history") fields.subjectIds = data.getAll("subjectIds");
    const apiAction = action === "create-cohort" ? "create" : action === "transition-cohort" ? "transition" : action;
    setSaving(true); setMessage("");
    try {
      const res = await fetch(cohortAction ? "/api/cohorts" : "/api/planning", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest"
        },
        body: JSON.stringify({ action: apiAction, ...target, ...(action === "update-group" ? { changes: fields } : fields) })
      });
      const result = await res.json();
      if (!res.ok) { setMessage(result.error ?? "No se realizó el cambio. Revisa tu sesión y los datos."); return; }
      setMessage("Cambio guardado.");
      transition(() => {
        if (action === "create-group" || action === "delete-group") {
          const url = new URL(window.location.href);
          if (action === "create-group" && target.cohortGroupId) {
            url.pathname = "/grupos";
            url.searchParams.delete("cohort");
          }
          url.searchParams.delete("q"); url.searchParams.delete("cycle");
          if (action === "create-group") { url.searchParams.set("career", result.group.careerId); url.searchParams.set("group", result.group.id); url.searchParams.delete("history"); }
          else { url.searchParams.delete("group"); url.searchParams.set("history", target.groupId); }
          router.replace(url.pathname + url.search);
        }
        if (action === "create-cohort") {
          router.replace("/cohortes?" + new URLSearchParams({ career: result.cohort.careerId, cohort: result.cohort.id }));
        }
        router.refresh();
      });
    } catch { setMessage("No se pudo confirmar el cambio. Actualiza la página antes de reintentar."); }
    finally { setSaving(false); }
  }

  const fieldsetClass = gridClassName
    ? `min-w-0 space-y-3`
    : "flex min-w-0 flex-wrap items-end gap-3";

  return (
    <form onSubmit={submit} method={cohortForm ? "post" : undefined} aria-label={label} className={className ? `space-y-2 ${className}` : "space-y-2"}>
      <fieldset disabled={(cohortForm && !hydrated) || saving || refreshing} className={fieldsetClass}>
        {gridClassName ? (
          <>
            <div className={gridClassName}>{children}</div>
            <div>
              <Button variant={resolvedVariant} type="submit">{saving || refreshing ? "Guardando…" : label}</Button>
            </div>
          </>
        ) : (
          <>
            {children}
            <Button variant={resolvedVariant} type="submit">{saving || refreshing ? "Guardando…" : label}</Button>
          </>
        )}
      </fieldset>
      <p role="status" aria-live="polite" className={message ? "text-sm text-muted" : "sr-only"}>
        {message}
      </p>
    </form>
  );
}
