"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

type Action = "create-cycle" | "create-group" | "update-group" | "transition-group" | "add-group-subject"
  | "remove-group-subject" | "adjust-subject-hours" | "set-subject-profile" | "delete-group";

export function CommandForm({ action, label, target = {}, children, confirm, danger = false }:
  { action: Action; label: string; target?: Record<string, string>; children?: ReactNode; confirm?: string; danger?: boolean }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, transition] = useTransition();
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || refreshing || (confirm && !window.confirm(confirm))) return;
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
    setSaving(true); setMessage("");
    try {
      const res = await fetch("/api/planning", { method: "POST", headers: { "Content-Type": "application/json",
        "X-Requested-With": "XMLHttpRequest" }, body: JSON.stringify({ action, ...target, ...(action === "update-group" ? { changes: fields } : fields) }) });
      const result = await res.json();
      if (!res.ok) { setMessage(result.error ?? "No se realizó el cambio. Revisa tu sesión y los datos."); return; }
      setMessage("Cambio guardado.");
      transition(() => {
        if (action === "create-group" || action === "delete-group") {
          const url = new URL(window.location.href);
          url.searchParams.delete("q"); url.searchParams.delete("cycle");
          if (action === "create-group") { url.searchParams.set("career", result.group.careerId); url.searchParams.set("group", result.group.id); url.searchParams.delete("history"); }
          else { url.searchParams.delete("group"); url.searchParams.set("history", target.groupId); }
          router.replace(url.pathname + url.search);
        }
        router.refresh();
      });
    } catch { setMessage("No se pudo confirmar el cambio. Actualiza la página antes de reintentar."); }
    finally { setSaving(false); }
  }
  return <form onSubmit={submit} aria-label={label} className="space-y-2">
    <fieldset disabled={saving || refreshing} className="flex min-w-0 flex-wrap items-end gap-3">
      {children}<Button variant={danger ? "danger" : "secondary"} type="submit">{saving || refreshing ? "Guardando…" : label}</Button>
    </fieldset>
    <p role="status" aria-live="polite" className="text-sm text-muted">{message}</p>
  </form>;
}
