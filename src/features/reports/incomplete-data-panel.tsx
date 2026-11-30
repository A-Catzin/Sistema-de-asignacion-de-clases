"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import type {
  IncompleteCategory,
  IncompleteIssue,
  IncompleteSeverity
} from "@/domain/reports/incomplete-data";
import { isAdminRole, type UserRole } from "@/lib/auth/session-policy";

const categoryLabels: Record<IncompleteCategory, string> = {
  docentes: "Docentes",
  materias: "Materias",
  grupos: "Grupos",
  asignaciones: "Asignaciones"
};

const severityStyles: Record<IncompleteSeverity, string> = {
  critico:
    "border-red-200 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300",
  advertencia:
    "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300",
  informativo: "border-line bg-panel text-muted"
};

export function IncompleteDataPanel({
  actorRole,
  initialSummary,
  initialIssues
}: Readonly<{
  actorRole: UserRole;
  initialSummary: Record<IncompleteCategory, number>;
  initialIssues: readonly IncompleteIssue[];
}>) {
  const [selectedCategory, setSelectedCategory] = useState<"all" | IncompleteCategory>("all");

  const visibleIssues =
    selectedCategory === "all"
      ? initialIssues
      : initialIssues.filter((issue) => issue.category === selectedCategory);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {(Object.keys(categoryLabels) as IncompleteCategory[]).map((category) => (
          <button
            key={category}
            type="button"
            onClick={() =>
              setSelectedCategory((current) => (current === category ? "all" : category))
            }
            className={`focus-ring rounded-xl border p-4 text-left shadow-subtle transition ${
              selectedCategory === category
                ? "border-brand bg-brandSoft"
                : "border-line bg-card hover:bg-panel"
            }`}
          >
            <p className="text-xs font-semibold uppercase text-muted-foreground">
              {categoryLabels[category]}
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-ink">
              {initialSummary[category]}
            </p>
          </button>
        ))}
      </div>

      <section className="rounded-xl border border-line bg-card p-6 shadow-subtle">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-brand" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-ink">
                Hallazgos detectados ({visibleIssues.length})
              </h2>
              <p className="text-xs text-muted-foreground">
                {isAdminRole(actorRole)
                  ? "Indicadores de calidad e integridad en toda la institución."
                  : "Indicadores filtrados estrictamente a tu ámbito autorizado."}
              </p>
            </div>
          </div>

          {selectedCategory !== "all" ? (
            <button
              type="button"
              onClick={() => setSelectedCategory("all")}
              className="focus-ring rounded-md border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-ink hover:bg-brandSoft"
            >
              Ver todas las categorías
            </button>
          ) : null}
        </div>

        {visibleIssues.length === 0 ? (
          <p className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
            No hay datos incompletos pendientes en el filtro actual.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {visibleIssues.map((issue) => (
              <li
                key={issue.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-line-subtle bg-panel p-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex rounded border px-2 py-0.5 text-[11px] font-semibold uppercase ${severityStyles[issue.severity]}`}
                    >
                      {issue.severity}
                    </span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {categoryLabels[issue.category]}
                    </span>
                    <span className="text-sm font-semibold text-ink">{issue.title}</span>
                  </div>
                  <p className="text-xs font-medium text-ink">
                    {issue.entityName}
                    {issue.careerLabel ? ` · ${issue.careerLabel}` : ""}
                    {issue.quarter ? ` · Q${issue.quarter}` : ""}
                  </p>
                  <p className="text-xs text-muted-foreground">{issue.detail}</p>
                </div>

                <Link
                  href={issue.href}
                  className="focus-ring rounded-md border border-line bg-card px-2.5 py-1 text-xs font-semibold text-ink hover:bg-brandSoft"
                >
                  Revisar
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
