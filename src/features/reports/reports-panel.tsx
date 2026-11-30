"use client";

import { useState, useTransition } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import type { ReportGroupOption } from "@/application/reports/report-service";
import { Button } from "@/components/ui/button";
import type { ReportRow } from "@/domain/reports/csv";
import { isAdminRole, type UserRole } from "@/lib/auth/session-policy";

export function ReportsPanel({
  actorRole,
  initialRows,
  initialGroups
}: Readonly<{
  actorRole: UserRole;
  initialRows: readonly ReportRow[];
  initialGroups: readonly ReportGroupOption[];
}>) {
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [rows, setRows] = useState<ReportRow[]>([...initialRows]);
  const [groups, setGroups] = useState<ReportGroupOption[]>([...initialGroups]);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function applyGroupFilter(nextGroupId: string) {
    setSelectedGroupId(nextGroupId);
    setErrorText(null);
    startTransition(async () => {
      const url = nextGroupId
        ? `/api/reportes?groupId=${encodeURIComponent(nextGroupId)}`
        : "/api/reportes";
      const res = await fetch(url, { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        rows?: ReportRow[];
        groups?: ReportGroupOption[];
      } | null;
      if (!res.ok || !body?.ok) {
        setErrorText(body?.error ?? "No se pudo consultar el reporte.");
        return;
      }
      setRows(body.rows ?? []);
      if (body.groups) setGroups(body.groups);
    });
  }

  const csvHref = selectedGroupId
    ? `/api/reportes/csv?groupId=${encodeURIComponent(selectedGroupId)}`
    : "/api/reportes/csv";

  return (
    <div className="space-y-6">
      {errorText ? (
        <div
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300"
        >
          {errorText}
        </div>
      ) : null}

      <section className="rounded-xl border border-line bg-card p-6 shadow-subtle">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-brand" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-ink">
                Asignaciones activas ({rows.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                {isAdminRole(actorRole)
                  ? "Vista y exportación CSV global de asignaciones activas (10 columnas)."
                  : "Vista y exportación CSV limitada a los grupos de tus carreras autorizadas."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-ink">
              Grupo:
              <select
                aria-label="Filtrar reporte por grupo"
                value={selectedGroupId}
                disabled={isPending}
                onChange={(event) => applyGroupFilter(event.target.value)}
                className="focus-ring rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="">Todos los autorizados ({groups.length})</option>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.careerCode ? `${group.careerCode} · ` : ""}
                    {group.name}
                  </option>
                ))}
              </select>
            </label>

            <a href={csvHref} className="inline-flex">
              <Button disabled={isPending} type="button">
                <Download className="h-4 w-4" aria-hidden="true" />
                Exportar CSV ({rows.length})
              </Button>
            </a>
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="mt-4 rounded-md border border-line-subtle bg-panel px-4 py-3 text-sm text-muted">
            No hay asignaciones activas para el filtro seleccionado.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs uppercase text-muted-foreground">
                  <th className="py-2 pr-3">Ciclo</th>
                  <th className="py-2 pr-3">Carrera</th>
                  <th className="py-2 pr-3">Grupo</th>
                  <th className="py-2 pr-3">Modalidad</th>
                  <th className="py-2 pr-3">Turno</th>
                  <th className="py-2 pr-3">Materia</th>
                  <th className="py-2 pr-3">Docente</th>
                  <th className="py-2 pr-3">Día</th>
                  <th className="py-2 pr-3">Hora</th>
                  <th className="py-2">Aula</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr
                    key={`${row.ciclo}-${row.grupo}-${row.materia}-${row.dia}-${row.hora}-${idx}`}
                    className="border-b border-line-subtle last:border-b-0"
                  >
                    <td className="py-2.5 pr-3 font-mono text-xs text-ink">{row.ciclo}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-ink">{row.carrera}</td>
                    <td className="py-2.5 pr-3 font-medium text-ink">{row.grupo}</td>
                    <td className="py-2.5 pr-3 text-xs text-muted">{row.modalidad}</td>
                    <td className="py-2.5 pr-3 text-xs text-muted">{row.turno}</td>
                    <td className="py-2.5 pr-3 text-ink">{row.materia}</td>
                    <td className="py-2.5 pr-3 text-ink">{row.docente}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-ink">{row.dia}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-ink">{row.hora}</td>
                    <td className="py-2.5 text-xs text-muted">{row.aula || "Sin aula"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
