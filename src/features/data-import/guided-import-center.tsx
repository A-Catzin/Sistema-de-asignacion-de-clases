"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  DoorOpen,
  ExternalLink,
  GraduationCap,
  Layers,
  Users,
  BookOpen
} from "lucide-react";
import { CsvImportPanel } from "@/components/csv-import-panel";
import { Button } from "@/components/ui/button";
import type { CsvImportKind } from "@/application/csv/csv-transfer-service";
import { cn } from "@/lib/utils";

export interface GuidedStepInfo {
  kind: CsvImportKind;
  label: string;
  shortLabel: string;
  description: string;
  columnsHint: string;
  manualHref: string;
  manualLabel: string;
  count: number;
}

const STEP_ICONS: Record<CsvImportKind, typeof GraduationCap> = {
  careers: GraduationCap,
  subjects: BookOpen,
  teachers: Users,
  classrooms: DoorOpen,
  groups: Layers
};

export function GuidedImportCenter({
  steps,
  isAdmin,
  activeCycleLabel
}: {
  steps: readonly GuidedStepInfo[];
  isAdmin: boolean;
  activeCycleLabel: string | null;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [liveCounts, setLiveCounts] = useState<Record<string, number>>(() =>
    Object.fromEntries(steps.map((step) => [step.kind, step.count]))
  );

  if (steps.length === 0) {
    return (
      <section className="sed-card p-6 text-sm text-muted">
        Tu cuenta no tiene catálogos habilitados para importación. Consulta con Administración.
      </section>
    );
  }

  const currentStep = steps[activeIndex] ?? steps[0];
  const CurrentIcon = STEP_ICONS[currentStep.kind];
  const currentCount = liveCounts[currentStep.kind] ?? currentStep.count;

  return (
    <div className="space-y-6">
      {/* Status bar: active cycle + role guidance */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-card dark:border-line dark:bg-card">
        <div className="flex flex-wrap items-center gap-2.5">
          {activeCycleLabel ? (
            <span className="chip-success">Ciclo activo: {activeCycleLabel}</span>
          ) : (
            <span className="chip-warning">Sin ciclo escolar activo (necesario antes de cargar grupos)</span>
          )}
          {!isAdmin ? (
            <span className="chip-info">Carreras y aulas son administradas por Administración</span>
          ) : null}
        </div>
        <span className="text-xs font-medium text-muted">
          Paso {activeIndex + 1} de {steps.length} · Puedes saltar a cualquier paso cuando quieras
        </span>
      </div>

      {/* Horizontal numbered stepper */}
      <nav aria-label="Pasos de carga de datos" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {steps.map((step, index) => {
          const isSelected = index === activeIndex;
          const count = liveCounts[step.kind] ?? step.count;
          const hasData = count > 0;

          return (
            <button
              key={step.kind}
              type="button"
              aria-current={isSelected ? "step" : undefined}
              onClick={() => setActiveIndex(index)}
              className={cn(
                "focus-ring flex min-h-[72px] flex-col items-start justify-between gap-1.5 rounded-2xl border p-4 text-left transition-all",
                isSelected
                  ? "border-[#1e3a5f] bg-[#1e3a5f] text-white shadow-card"
                  : "border-slate-200 bg-white text-ink shadow-subtle hover:border-[#1e3a5f]/40 hover:bg-[#e8edf5]/50 dark:border-line dark:bg-card dark:hover:bg-brandSoft/40"
              )}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span
                  className={cn(
                    "inline-flex size-6 items-center justify-center rounded-full text-xs font-bold",
                    isSelected
                      ? "bg-white/20 text-white"
                      : hasData
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                        : "bg-[#e8edf5] text-[#1e3a5f] dark:bg-brandSoft dark:text-brand"
                  )}
                >
                  {hasData && !isSelected ? <CheckCircle2 className="size-3.5" aria-hidden="true" /> : index + 1}
                </span>
                <span
                  className={cn(
                    "text-[11px] font-semibold tabular-nums",
                    isSelected ? "text-[#fef9ee]" : "text-muted"
                  )}
                >
                  {count} {count === 1 ? "registro" : "registros"}
                </span>
              </div>
              <span className={cn("text-sm font-semibold", isSelected ? "text-white" : "text-ink")}>
                {step.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Focused single-step workspace card */}
      <section aria-labelledby="guided-step-heading" className="sed-card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-5 dark:border-line-subtle">
          <div className="flex items-start gap-3.5">
            <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-2xl bg-[#e8edf5] text-[#1e3a5f] dark:bg-brandSoft dark:text-brand">
              <CurrentIcon className="size-5" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <h2 id="guided-step-heading" className="text-lg font-bold text-ink sm:text-xl">
                Paso {activeIndex + 1}: {currentStep.label}
              </h2>
              <p className="max-w-2xl text-sm leading-6 text-muted">{currentStep.description}</p>
            </div>
          </div>

          <span className={currentCount > 0 ? "chip-success" : "chip-gold"}>
            {currentCount > 0 ? `${currentCount} en sistema` : "Sin registros aún"}
          </span>
        </div>

        <div className="mt-6">
          <CsvImportPanel
            key={currentStep.kind}
            kind={currentStep.kind}
            title={`Importar ${currentStep.shortLabel.toLowerCase()} desde CSV`}
            columnsHint={currentStep.columnsHint}
            embedded
            onImported={(summary) => {
              if (summary.createdCount > 0) {
                setLiveCounts((prev) => ({
                  ...prev,
                  [currentStep.kind]: (prev[currentStep.kind] ?? currentStep.count) + summary.createdCount
                }));
              }
            }}
          />
        </div>

        {/* Quick manual escape hatch + step navigation */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-5 dark:border-line-subtle">
          <Link
            href={currentStep.manualHref}
            className="focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-[#1e3a5f] shadow-subtle transition-colors hover:border-[#d1dbeb] hover:bg-[#e8edf5] dark:border-line dark:bg-secondary dark:text-brand"
          >
            <span>¿Solo necesitas un cambio rápido? {currentStep.manualLabel}</span>
            <ExternalLink className="size-4 shrink-0" aria-hidden="true" />
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              disabled={activeIndex === 0}
              onClick={() => setActiveIndex((prev) => Math.max(0, prev - 1))}
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Anterior
            </Button>

            {activeIndex < steps.length - 1 ? (
              <Button onClick={() => setActiveIndex((prev) => Math.min(steps.length - 1, prev + 1))}>
                Siguiente: {steps[activeIndex + 1].shortLabel}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            ) : (
              <Link
                href="/asignaciones"
                className="focus-ring inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1e3a5f] px-5 text-sm font-semibold text-white shadow-subtle transition-colors hover:bg-[#182e4c]"
              >
                Ir a Asignación de docentes
                <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
