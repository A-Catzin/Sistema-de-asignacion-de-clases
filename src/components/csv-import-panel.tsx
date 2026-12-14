"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type DragEvent,
  type FormEvent
} from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronDown, Download, FileSpreadsheet, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CsvImportKind } from "@/application/csv/csv-transfer-service";

type ImportSummary = {
  totalRows: number;
  createdCount: number;
  skippedOrLinkedCount: number;
  errorCount: number;
  errors: Array<{ line: number; message: string }>;
};

export function CsvImportPanel({
  kind,
  title,
  columnsHint,
  compact = false,
  embedded = false,
  onImported
}: Readonly<{
  kind: CsvImportKind;
  title: string;
  columnsHint: string;
  compact?: boolean;
  embedded?: boolean;
  onImported?: (summary: ImportSummary) => void | Promise<void>;
}>) {
  const router = useRouter();
  const inputId = useId();
  const panelId = `importar-${kind}`;
  const panelRef = useRef<HTMLDetailsElement>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [refreshing, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  function selectFile(file: File | null) {
    setSelectedFile(file);
    setErrorMessage(null);
    if (!file && fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function handleDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setIsDragging(false);
    if (submitting || refreshing) return;
    const dropped = event.dataTransfer.files?.[0] ?? null;
    if (dropped) {
      selectFile(dropped);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || refreshing) return;

    const file = selectedFile ?? fileInputRef.current?.files?.[0] ?? null;
    if (!file) {
      setErrorMessage("Selecciona o arrastra un archivo CSV antes de importar.");
      setSummary(null);
      return;
    }

    if (file.size > 1_000_000) {
      setErrorMessage("El archivo supera el límite permitido de 1 MB.");
      setSummary(null);
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setSummary(null);

    try {
      const csvText = await file.text();
      const response = await fetch("/api/csv/import", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest"
        },
        body: JSON.stringify({ kind, csvText })
      });

      const payload = (await response.json().catch(() => null)) as
        | { ok: true; summary: ImportSummary }
        | { ok?: false; error?: string }
        | null;

      if (!response.ok || !payload || payload.ok !== true) {
        setErrorMessage(
          payload && "error" in payload && typeof payload.error === "string"
            ? payload.error
            : "No se pudo procesar el archivo CSV."
        );
        return;
      }

      setSummary(payload.summary);
      selectFile(null);

      if (payload.summary.createdCount > 0 || payload.summary.skippedOrLinkedCount > 0) {
        if (onImported) {
          await onImported(payload.summary);
        }
        startTransition(() => router.refresh());
      }
    } catch {
      setErrorMessage("Error de conexión al subir el archivo CSV.");
    } finally {
      setSubmitting(false);
    }
  }

  useEffect(() => {
    if (embedded) return;
    function openLinkedPanel() {
      const panel = panelRef.current;
      if (!panel || window.location.hash !== `#${panelId}`) return;
      panel.open = true;
      panel.scrollIntoView({ block: "start" });
    }
    openLinkedPanel();
    window.addEventListener("hashchange", openLinkedPanel);
    return () => window.removeEventListener("hashchange", openLinkedPanel);
  }, [embedded, panelId]);

  const body = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-line dark:bg-slate-800/40">
        <div className="min-w-0 space-y-0.5">
          <p className="text-xs font-semibold text-ink">1. Usa la plantilla oficial</p>
          <p className="text-xs leading-relaxed text-muted">{columnsHint}</p>
        </div>
        <a
          href={`/api/csv/export?kind=${kind}&template=1`}
          download
          className="focus-ring inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-[#1e3a5f] shadow-subtle transition-colors hover:border-[#d1dbeb] hover:bg-[#e8edf5] dark:border-line dark:bg-card dark:text-brand"
        >
          <Download className="size-4 shrink-0" aria-hidden="true" />
          Descargar plantilla CSV
        </a>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        <label
          htmlFor={inputId}
          onDragOver={(event) => {
            event.preventDefault();
            if (!submitting && !refreshing) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={
            isDragging
              ? "focus-within:ring-2 focus-within:ring-[#1e3a5f] flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#1e3a5f] bg-[#e8edf5]/70 px-4 py-6 text-center transition-colors dark:border-brand dark:bg-brandSoft/50"
              : "focus-within:ring-2 focus-within:ring-[#1e3a5f] flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/50 px-4 py-6 text-center transition-colors hover:border-[#1e3a5f]/60 hover:bg-[#e8edf5]/35 dark:border-line dark:bg-slate-800/30"
          }
        >
          <span className="inline-flex size-10 items-center justify-center rounded-xl bg-white text-[#1e3a5f] shadow-subtle dark:bg-card dark:text-brand">
            <FileSpreadsheet className="size-5" aria-hidden="true" />
          </span>
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-ink">
              {selectedFile ? selectedFile.name : "2. Arrastra tu archivo CSV aquí o haz clic para elegirlo"}
            </p>
            <p className="text-xs text-muted">
              {selectedFile
                ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB · Listo para importar`
                : "Formato .csv (UTF-8), máximo 1 MB"}
            </p>
          </div>
          <input
            id={inputId}
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            aria-label={`Seleccionar archivo CSV para ${title}`}
            disabled={submitting || refreshing}
            onChange={(event) => selectFile(event.target.files?.[0] ?? null)}
            className="sr-only"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {selectedFile ? (
            <button
              type="button"
              onClick={() => selectFile(null)}
              disabled={submitting || refreshing}
              className="focus-ring inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <X className="size-3.5" aria-hidden="true" />
              Quitar archivo
            </button>
          ) : (
            <span className="text-xs text-muted">Los registros existentes se omiten sin duplicarse.</span>
          )}

          <Button type="submit" disabled={submitting || refreshing || !selectedFile}>
            <Upload className="size-4" aria-hidden="true" />
            {submitting || refreshing ? "Importando…" : "Importar CSV"}
          </Button>
        </div>
      </form>

      {errorMessage ? (
        <div
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200"
        >
          {errorMessage}
        </div>
      ) : null}

      {summary ? (
        <div
          role="status"
          className={
            summary.errorCount > 0
              ? "space-y-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
              : "space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-4 text-sm text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-100"
          }
        >
          <div className="flex flex-wrap items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <p className="font-semibold">
              Carga procesada ({summary.totalRows} {summary.totalRows === 1 ? "fila" : "filas"})
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className="chip-success">
              {summary.createdCount} {summary.createdCount === 1 ? "creado" : "creados"}
            </span>
            {summary.skippedOrLinkedCount > 0 ? (
              <span className="chip-info">
                {summary.skippedOrLinkedCount} ya existente(s)
              </span>
            ) : null}
            {summary.errorCount > 0 ? (
              <span className="chip-danger">
                {summary.errorCount} con error
              </span>
            ) : null}
          </div>
          {summary.errors.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5 text-xs">
              {summary.errors.slice(0, 12).map((err, idx) => (
                <li key={`${err.line}-${idx}`}>
                  Fila {err.line}: {err.message}
                </li>
              ))}
              {summary.errors.length > 12 ? (
                <li>… y {summary.errors.length - 12} error(es) más.</li>
              ) : null}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );

  if (embedded) {
    return <div id={panelId}>{body}</div>;
  }

  return (
    <details
      id={panelId}
      ref={panelRef}
      className={
        compact
          ? "group scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-card dark:border-line dark:bg-card"
          : "group scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-card sm:p-6 dark:border-line dark:bg-card"
      }
    >
      <summary className="focus-ring flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 rounded-xl text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2.5">
          <span className="inline-flex size-8 items-center justify-center rounded-xl bg-[#e8edf5] text-[#1e3a5f] dark:bg-brandSoft dark:text-brand">
            <Upload className="size-4 shrink-0" aria-hidden="true" />
          </span>
          {title}
        </span>
        <ChevronDown
          className="size-4 shrink-0 text-muted transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>

      <div className="mt-4 border-t border-slate-100 pt-4 dark:border-line-subtle">
        {body}
      </div>
    </details>
  );
}
