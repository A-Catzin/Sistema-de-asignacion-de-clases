"use client";

import { FileSpreadsheet, Printer } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ScheduleSheet } from "./schedule-export-layout";

export function ScheduleExportControls({ sheet, printHtml }: { sheet: ScheduleSheet; printHtml: string }) {
  const [error, setError] = useState("");

  async function downloadExcel() {
    setError("");
    try {
      const { createScheduleXlsx } = await import("./schedule-export-xlsx");
      const data = new Uint8Array(createScheduleXlsx(sheet));
      const url = URL.createObjectURL(new Blob([data], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      }));
      const link = Object.assign(document.createElement("a"), {
        href: url,
        download: `${sheet.title.replace(/[^\p{L}\p{N} -]/gu, "").trim().slice(0, 80) || "Horario"}.xlsx`
      });
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("No se pudo preparar el archivo de Excel. Intenta de nuevo.");
    }
  }

  function printSchedule() {
    setError("");
    const frame = document.createElement("iframe");
    frame.title = "Vista de impresión del horario";
    frame.tabIndex = -1;
    frame.setAttribute("aria-hidden", "true");
    frame.setAttribute("sandbox", "allow-same-origin allow-modals");
    frame.className = "fixed -left-full top-0 h-px w-px border-0";
    frame.addEventListener("load", () => {
      const printWindow = frame.contentWindow;
      if (!printWindow) {
        frame.remove();
        setError("No se pudo abrir la impresión del horario. Intenta de nuevo.");
        return;
      }
      printWindow.addEventListener("afterprint", () => frame.remove(), { once: true });
      printWindow.focus();
      printWindow.print();
    }, { once: true });
    frame.srcdoc = printHtml;
    document.body.append(frame);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={printSchedule}>
          <Printer className="size-4" aria-hidden="true" />
          Guardar como PDF
        </Button>
        <Button variant="secondary" onClick={() => void downloadExcel()}>
          <FileSpreadsheet className="size-4" aria-hidden="true" />
          Descargar Excel
        </Button>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
