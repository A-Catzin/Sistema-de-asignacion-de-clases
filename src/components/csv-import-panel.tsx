"use client";

import { useEffect, useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

export type CsvImportKind = "teachers" | "subjects" | "groups" | "classrooms";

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
  onImported
}: Readonly<{
  kind: CsvImportKind;
  title: string;
  columnsHint: string;
  compact?: boolean;
  onImported?: () => void | Promise<void>;
}>) {
  const router = useRouter();
  const inputId = useId();
  const panelId = `importar-${kind}`;
  const panelRef = useRef<HTMLDetailsElement>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [refreshing, startTransition] = useTransition();
  const [submitting, setSubmitting] = useState(false);
  const [fileName, setFileName] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || refreshing) return;

    const file = fileInputRef.current?.files?.[0];
    if (!file) {
      setErrorMessage("Selecciona un archivo CSV antes de importar.");
      setSummary(null);
      return;
    }

    if (file.size > 1_000_000) {
      setErrorMessage("El archivo supera el límite de 1 MB.");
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
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
      setFileName("");

      if (payload.summary.createdCount > 0 || payload.summary.skippedOrLinkedCount > 0) {
        if (onImported) {
          await onImported();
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
    function openLinkedPanel() {
      const panel = panelRef.current;
      if (!panel || window.location.hash !== `#${panelId}`) return;
      panel.open = true;
      panel.scrollIntoView({ block: "start" });
    }
    openLinkedPanel();
    window.addEventListener("hashchange", openLinkedPanel);
    return () => window.removeEventListener("hashchange", openLinkedPanel);
  }, [panelId]);

  return (
    <details
      id={panelId}
      ref={panelRef}
      className={
        compact
          ? "group scroll-mt-4 rounded-lg border border-line bg-card p-3.5 shadow-subtle"
          : "group scroll-mt-4 rounded-xl border border-line bg-card p-4 shadow-subtle sm:p-5"
      }
    >
      <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-2 rounded-md text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <Upload className="h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
          {title}
        </span>
        <ChevronDown
          className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>

      <div className="mt-4 space-y-3 border-t border-line-subtle pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs leading-relaxed text-muted">{columnsHint}</p>
          <a
            href={`/api/csv/export?kind=${kind}&template=1`}
            download
            className="focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-ink hover:bg-brandSoft"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Descargar plantilla CSV
          </a>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
          <label htmlFor={inputId} className="grid min-w-0 flex-1 gap-1.5 text-xs font-medium text-ink">
            <span>Archivo CSV (.csv)</span>
            <input
              id={inputId}
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              aria-label={`Seleccionar archivo CSV para ${title}`}
              disabled={submitting || refreshing}
              onChange={(event) => {
                setFileName(event.target.files?.[0]?.name ?? "");
                setErrorMessage(null);
              }}
              className="focus-ring block w-full rounded-md border border-input bg-card px-2.5 py-2 text-xs text-foreground file:mr-3 file:rounded file:border-0 file:bg-brandSoft file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-brand"
            />
          </label>

          <Button type="submit" disabled={submitting || refreshing} className="min-h-10">
            {submitting || refreshing ? "Importando..." : "Importar CSV"}
          </Button>
        </form>

        {fileName ? (
          <p className="text-xs text-muted">Archivo seleccionado: {fileName}</p>
        ) : null}

        {errorMessage ? (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
          >
            {errorMessage}
          </div>
        ) : null}

        {summary ? (
          <div
            role="status"
            className={
              summary.errorCount > 0
                ? "space-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100"
                : "space-y-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
            }
          >
            <p className="font-semibold">
              Carga procesada ({summary.totalRows} {summary.totalRows === 1 ? "fila" : "filas"}):{" "}
              {summary.createdCount} {summary.createdCount === 1 ? "creado" : "creados"}
              {summary.skippedOrLinkedCount > 0
                ? `, ${summary.skippedOrLinkedCount} ya existente(s) o vinculado(s)`
                : ""}
              {summary.errorCount > 0 ? `, ${summary.errorCount} con error` : ""}.
            </p>
            {summary.errors.length > 0 ? (
              <ul className="list-disc space-y-1 pl-4">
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
    </details>
  );
}
