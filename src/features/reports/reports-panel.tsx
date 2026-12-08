"use client";

import { useState, useTransition } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import type {
  ReportCycleOption,
  ReportGroupOption,
  ReportTeacherOption
} from "@/application/reports/report-service";
import type { ReportRow } from "@/domain/reports/csv";
import { isAdminRole, type UserRole } from "@/lib/auth/session-policy";

export function ReportsPanel({
  actorRole,
  initialRows,
  initialGroups,
  initialTeachers,
  initialCycles,
  initialCycleId
}: Readonly<{
  actorRole: UserRole;
  initialRows: readonly ReportRow[];
  initialGroups: readonly ReportGroupOption[];
  initialTeachers: readonly ReportTeacherOption[];
  initialCycles: readonly ReportCycleOption[];
  initialCycleId: string | null;
}>) {
  const [selectedCycleId, setSelectedCycleId] = useState<string>(initialCycleId ?? "");
  const [cycles, setCycles] = useState<ReportCycleOption[]>([...initialCycles]);
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>("");
  const [rows, setRows] = useState<ReportRow[]>([...initialRows]);
  const [groups, setGroups] = useState<ReportGroupOption[]>([...initialGroups]);
  const [teachers, setTeachers] = useState<ReportTeacherOption[]>([...initialTeachers]);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function applyFilters(nextCycleId: string, nextGroupId: string, nextTeacherId: string) {
    setSelectedCycleId(nextCycleId);
    setSelectedGroupId(nextGroupId);
    setSelectedTeacherId(nextTeacherId);
    setErrorText(null);
    startTransition(async () => {
      const qs = new URLSearchParams();
      if (nextCycleId) qs.set("cycleId", nextCycleId);
      if (nextGroupId) qs.set("groupId", nextGroupId);
      if (nextTeacherId) qs.set("teacherId", nextTeacherId);
      const query = qs.toString();
      const url = query ? `/api/reportes?${query}` : "/api/reportes";
      const res = await fetch(url, { cache: "no-store" });
      const body = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        rows?: ReportRow[];
        groups?: ReportGroupOption[];
        teachers?: ReportTeacherOption[];
        cycles?: ReportCycleOption[];
        selectedCycleId?: string | null;
      } | null;
      if (!res.ok || !body?.ok) {
        setErrorText(body?.error ?? "No se pudo consultar el reporte.");
        return;
      }
      setRows(body.rows ?? []);
      if (body.groups) setGroups(body.groups);
      if (body.teachers) setTeachers(body.teachers);
      if (body.cycles) setCycles(body.cycles);
      setSelectedCycleId(body.selectedCycleId ?? "");
    });
  }

  const csvQuery = new URLSearchParams();
  if (selectedCycleId) csvQuery.set("cycleId", selectedCycleId);
  if (selectedGroupId) csvQuery.set("groupId", selectedGroupId);
  if (selectedTeacherId) csvQuery.set("teacherId", selectedTeacherId);
  const csvHref = csvQuery.toString() ? `/api/reportes/csv?${csvQuery.toString()}` : "/api/reportes/csv";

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

      <section className="rounded-xl border border-line bg-card p-5 shadow-subtle">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-ink">Descargas rápidas de catálogos CSV</h2>
            <p className="text-xs text-muted">
              Baja en un clic los listados vigentes en tu alcance para abrirlos en Excel.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { kind: "teachers", label: "Docentes CSV" },
                { kind: "subjects", label: "Materias CSV" },
                { kind: "groups", label: "Grupos CSV" },
                { kind: "classrooms", label: "Aulas CSV" }
              ] as const
            ).map((item) => (
              <a
                key={item.kind}
                href={`/api/csv/export?kind=${item.kind}`}
                download
                className="focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-ink hover:bg-brandSoft"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {item.label}
              </a>
            ))}
          </div>
        </div>
      </section>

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
                  ? "Vista y exportación CSV global de asignaciones activas del ciclo elegido (10 columnas)."
                  : "Vista y exportación CSV del ciclo elegido, limitada a los grupos de tus carreras autorizadas."}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold text-ink">
              Ciclo:
              <select
                aria-label="Filtrar reporte por ciclo"
                value={selectedCycleId}
                disabled={isPending}
                onChange={(event) => applyFilters(event.target.value, "", selectedTeacherId)}
                className="focus-ring rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
              >
                {selectedCycleId ? null : <option value="">Sin ciclo activo</option>}
                {cycles.map((cycle) => (
                  <option key={cycle.id} value={cycle.id}>
                    {cycle.code}
                    {cycle.status === "active" ? " (activo)" : ""}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs font-semibold text-ink">
              Grupo:
              <select
                aria-label="Filtrar reporte por grupo"
                value={selectedGroupId}
                disabled={isPending}
                onChange={(event) => applyFilters(selectedCycleId, event.target.value, selectedTeacherId)}
                className="focus-ring rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="">Todos ({groups.length})</option>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.careerCode ? `${group.careerCode} · ` : ""}
                    {group.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs font-semibold text-ink">
              Docente:
              <select
                aria-label="Filtrar reporte por docente"
                value={selectedTeacherId}
                disabled={isPending}
                onChange={(event) => applyFilters(selectedCycleId, selectedGroupId, event.target.value)}
                className="focus-ring rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="">Todos ({teachers.length})</option>
                {teachers.map((teacher) => (
                  <option key={teacher.id} value={teacher.id}>
                    {teacher.name}
                  </option>
                ))}
              </select>
            </label>

            <a
              href={csvHref}
              download
              className="focus-ring inline-flex min-h-10 items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-subtle hover:bg-primary/90"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              Exportar CSV ({rows.length})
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
