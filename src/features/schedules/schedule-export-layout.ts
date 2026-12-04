import { formatMinutesToHhMm } from "@/domain/schedules/schedule-catalog";
import {
  buildEscolarizadoTimeline, buildMaestriasLayout, buildModularPanels,
  type CuadroTemplateKind, type ScheduleCuadroRow, type TimeSlotSpan
} from "./schedule-cuadro";

export const sheetStyles = ["body", "title", "header", "time", "break", "subject"] as const;
type CellStyle = (typeof sheetStyles)[number];

type Cell = { text: string; style: CellStyle; span: number };
export type ScheduleSheet = { title: string; columns: number; rows: Cell[][] };

type SheetInput = {
  rows: ScheduleCuadroRow[];
  template: CuadroTemplateKind;
  bannerTitle: string;
  bannerClassroom: string;
  groupName?: string;
  cycleName?: string | null;
  subtitle?: string;
  days: { value: number; label: string }[];
};

const cell = (text: string, style: CellStyle = "body", span = 1): Cell => ({ text, style, span });
const time = ({ startMinute, endMinute }: TimeSlotSpan) =>
  `${formatMinutesToHhMm(startMinute)}–${formatMinutesToHhMm(endMinute)}`;
const inSlot = (row: ScheduleCuadroRow, slot: TimeSlotSpan) =>
  row.startMinute === slot.startMinute && row.endMinute === slot.endMinute;

export function buildScheduleSheet(input: SheetInput): ScheduleSheet {
  const { template, rows, bannerClassroom, days } = input;
  const body: Cell[][] = [];
  let columns: number;

  function addAssignments(slots: { assignments: ScheduleCuadroRow[]; span?: number }[]) {
    const count = Math.max(1, ...slots.map(({ assignments }) => assignments.length));
    for (let index = 0; index < count; index++) {
      body.push(slots.map(({ assignments, span }) => {
        const row = assignments[index];
        return cell(row ? [row.subjectCode, row.subjectName].filter(Boolean).join(" · ") : "", "subject", span);
      }));
      body.push(slots.map(({ assignments, span }) => {
        const row = assignments[index];
        if (!row) return cell("", "body", span);
        const room = row.classroomName && row.classroomName !== bannerClassroom ? `Aula: ${row.classroomName}` : "";
        return cell([row.teacherName, room, row.group?.name].filter(Boolean).join("\n"), "body", span);
      }));
    }
  }

  if (template === "escolarizado_matutino" || template === "escolarizado_vespertino") {
    columns = Math.max(1, days.length);
    body.push([cell(input.subtitle ?? "CUATRIMESTRAL", "header", columns)]);
    body.push(days.map(({ label }) => cell(label.toUpperCase(), "header")));
    for (const slot of buildEscolarizadoTimeline(template, rows)) {
      if (slot.kind === "receso") {
        body.push(days.map(() => cell("RECESO", "break")));
      } else {
        body.push(days.map(() => cell(time(slot), "time")));
        addAssignments(days.map(({ value }) => ({ assignments: rows.filter((row) => row.dayOfWeek === value && inSlot(row, slot)) })));
      }
    }
  } else if (template === "maestrias") {
    columns = 2;
    const layout = buildMaestriasLayout(rows);
    body.push([cell("MÓDULO 1", "header"), cell("MÓDULO 2", "header")]);
    body.push([cell(time(layout.topSlot), "time"), cell(time(layout.topSlot), "time")]);
    addAssignments([{ assignments: layout.module1Rows }, { assignments: layout.module2Rows }]);
    for (const { slot, assignments } of [
      { slot: layout.combinedSlot, assignments: layout.combinedRows },
      ...layout.extraSlots.map(({ slot, rows }) => ({ slot, assignments: rows }))
    ]) {
      body.push([cell(time(slot), "time", columns)]);
      addAssignments([{ assignments, span: columns }]);
    }
  } else {
    const panels = buildModularPanels(template, rows);
    columns = panels.reduce((total, panel) => total + panel.columns.length, 0);
    body.push(panels.map((panel) => cell(panel.title, "header", panel.columns.length)));
    body.push(panels.flatMap((panel) => panel.columns.map((slot) => cell(slot.kind === "slot" ? time(slot) : "", "time"))));
    addAssignments(panels.flatMap((panel) => panel.columns.map((slot) => ({
      assignments: slot.kind === "slot" ? panel.rows.filter((row) => inSlot(row, slot)) : []
    }))));
  }

  const room = `AULA: ${bannerClassroom || "—"}`;
  return {
    title: `Horario · ${input.groupName || input.bannerTitle}`,
    columns,
    rows: [
      columns === 1
        ? [cell(`CARRERA: ${input.bannerTitle}\n${room}`, "title")]
        : [cell(`CARRERA: ${input.bannerTitle}`, "title", columns - 1), cell(room, "header")],
      [cell([input.groupName, input.cycleName].filter(Boolean).join(" · "), "header", columns)],
      ...body
    ]
  };
}

export function escapeScheduleMarkup(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/gu, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

export function renderSchedulePrintHtml(sheet: ScheduleSheet): string {
  // Escape all institutional data before placing it in the isolated print document.
  const rows = sheet.rows.map((row) =>
    `<tr>${row.map(({ text, span, style }) => `<td class="${style}" colspan="${span}">${escapeScheduleMarkup(text)}</td>`).join("")}</tr>`
  ).join("");
  return `<!doctype html><html lang="es"><meta charset="utf-8"><title>${escapeScheduleMarkup(sheet.title)}</title>
<style>
@page{size:A4 landscape;margin:10mm}
body{margin:0;color:#0f172a;background:#fff;font:10pt/1.25 Arial,sans-serif;print-color-adjust:exact;-webkit-print-color-adjust:exact}
table{width:100%;table-layout:fixed;border-collapse:collapse}
tr{break-inside:avoid}
td{height:18px;border:1px solid #52637a;padding:5px;text-align:center;white-space:pre-wrap;overflow-wrap:anywhere}
.title,.time{background:#1e3a5f;color:#fff;font-weight:700}.title{text-align:left}
.header{background:#e2e8f0;color:#1e3a5f;font-weight:700}.break{background:#475569;color:#fff;font-weight:700}
.subject{font-weight:700}
</style><body><table aria-label="${escapeScheduleMarkup(sheet.title)}"><colgroup><col span="${sheet.columns}"></colgroup><tbody>${rows}</tbody></table></body></html>`;
}
