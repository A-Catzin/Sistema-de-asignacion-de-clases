"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  MAX_WORKBOOK_BYTES, WORKBOOK_SHEETS, type WorkbookIssue,
  type WorkbookKind, type WorkbookPreview, type WorkbookRow
} from "@/domain/academic/catalog-workbook";
import type { CsvImportSummary } from "@/application/csv/csv-transfer-service";
import { createCatalogWorkbook, readCatalogWorkbook } from "./workbook-file";

const labels: Record<WorkbookKind, string> = {
  careers: "Carreras", classrooms: "Aulas", teachers: "Docentes", subjects: "Materias", groups: "Grupos"
};

type PreviewResponse = { preview: WorkbookPreview[]; errors: WorkbookIssue[]; fingerprint: string; hasErrors: boolean };
type CommitResponse = { results: CsvImportSummary[]; complete: boolean; stoppedAt?: WorkbookKind; error?: string };

async function send(mode: "preview" | "commit", rows: WorkbookRow[], fingerprint?: string) {
  const response = await fetch("/api/csv/workbook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
    body: JSON.stringify({ mode, rows, fingerprint })
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.ok) throw new Error(data?.error ?? "No se pudo procesar el paquete.");
  return data;
}

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([new Uint8Array(createCatalogWorkbook())], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "plantilla-paquete-academico.xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CatalogWorkbookPanel() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<{ data: PreviewResponse; rows: WorkbookRow[] } | null>(null);
  const [result, setResult] = useState<CommitResponse | null>(null);

  async function inspect() {
    if (pending || !file) return;
    setPending(true);
    setReview(null);
    setResult(null);
    setError("");
    try {
      if (!/\.xlsx$/i.test(file.name) || file.size > MAX_WORKBOOK_BYTES) {
        throw new Error("Selecciona un archivo XLSX de hasta 1 MB.");
      }
      const rows = readCatalogWorkbook(new Uint8Array(await file.arrayBuffer()));
      setReview({ data: await send("preview", rows), rows });
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : "No se pudo leer el libro.");
    } finally {
      setPending(false);
    }
  }

  async function commit() {
    if (pending || !review || review.data.hasErrors) return;
    setPending(true);
    setError("");
    try {
      setResult(await send("commit", review.rows, review.data.fingerprint));
      setReview(null);
      router.refresh();
    } catch (issue) {
      setReview(null);
      setError(issue instanceof Error ? issue.message : "No se pudo confirmar la carga.");
    } finally {
      setPending(false);
    }
  }

  const issues = review ? [...review.data.errors, ...review.data.preview.flatMap(item => item.errors)] : [];
  return (
    <details className="mt-4 rounded-lg border border-line bg-card px-4 py-3">
      <summary className="focus-ring cursor-pointer text-sm font-semibold text-ink">Importar paquete académico (Excel)</summary>
      <div className="mt-4 space-y-4">
        <p className="text-sm text-muted">
          Usa un archivo XLSX con tres pestañas: Oferta académica, Recursos y Grupos. Puedes dejar pestañas vacías.
        </p>
        <Button variant="secondary" onClick={downloadTemplate}>
          <Download className="size-4" aria-hidden="true" /> Descargar plantilla Excel
        </Button>
        <label className="block space-y-2 text-sm font-medium text-ink">
          Archivo del paquete académico
          <input type="file" accept=".xlsx" disabled={pending} className="focus-ring block max-w-full text-sm"
            onChange={event => { setFile(event.target.files?.[0] ?? null); setReview(null); setResult(null); setError(""); }} />
        </label>
        <Button onClick={inspect} disabled={!file || pending}>{pending ? "Procesando…" : "Revisar paquete"}</Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {review && (
          <div className="space-y-3 border-t border-line pt-4">
            <p role="status" className="text-sm text-ink">Vista previa: todavía no se guardaron datos.</p>
            <ul className="space-y-1 text-sm text-muted">
              {review.data.preview.map(item => <li key={item.kind}>
                <strong className="text-ink">{labels[item.kind]}:</strong> {item.ready} por crear, {item.skipped} existentes, {item.errors.length} con error.
              </li>)}
            </ul>
            {issues.length > 0 && <ul className="max-h-56 space-y-1 overflow-y-auto text-sm text-destructive">
              {issues.map((issue, i) => <li key={i}>{WORKBOOK_SHEETS[issue.sheet].title}, fila {issue.line}: {issue.message}</li>)}
            </ul>}
            <Button onClick={commit} disabled={pending || review.data.hasErrors}>Confirmar importación</Button>
          </div>
        )}
        {result && (
          <div role="status" className="space-y-2 border-t border-line pt-4 text-sm">
            <p className="font-medium text-ink">{result.complete ? "Importación completada." :
              `Importación detenida en ${result.stoppedAt ? labels[result.stoppedAt] : "una sección"}. Las cargas anteriores no se deshicieron.`}</p>
            {result.error && <p className="text-destructive">{result.error}</p>}
            <ul className="space-y-1 text-muted">
              {result.results.map(item => <li key={item.kind}>
                {labels[item.kind]}: {item.createdCount} creados, {item.skippedOrLinkedCount} omitidos, {item.errorCount} con error.
                {item.errors.map((issue, i) => <p className="text-destructive" key={i}>Fila {issue.line}: {issue.message}</p>)}
              </li>)}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}
