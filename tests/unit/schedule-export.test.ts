import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { buildScheduleSheet, renderSchedulePrintHtml } from "@/features/schedules/schedule-export-layout";
import { createScheduleXlsx } from "@/features/schedules/schedule-export-xlsx";

const base = {
  rows: [{ subjectCode: "T01", subjectName: "=1+1 <Clase>", teacherName: "Docente de prueba",
    classroomName: null, dayOfWeek: 1, startMinute: 480, endMinute: 570, module: 0, moduleDates: [] }],
  bannerTitle: "Programación", bannerClassroom: "Aula 1", groupName: "ISC-1A", cycleName: "2027-1",
  days: [{ value: 1, label: "Lunes" }, { value: 2, label: "Martes" }]
};

describe("institutional schedule exports", () => {
  it("keeps empty slots and break rows in both formats", () => {
    const sheet = buildScheduleSheet({ ...base, template: "escolarizado_matutino" });
    expect(sheet.rows[3].map((cell) => cell.text)).toEqual(["LUNES", "MARTES"]);
    expect(sheet.rows[5].map((cell) => cell.text)).toEqual(["T01 · =1+1 <Clase>", ""]);
    expect(sheet.rows.find((row) => row[0]?.text === "RECESO")).toHaveLength(2);
    const html = renderSchedulePrintHtml(sheet);
    expect(html).toContain("=1+1 &lt;Clase&gt;");
    expect(html).toContain("size:A4 landscape");
    const files = unzipSync(createScheduleXlsx(sheet));
    const xml = strFromU8(files["xl/worksheets/sheet1.xml"]);
    expect(xml).toContain("T01 · =1+1 &lt;Clase&gt;");
    expect(xml).toContain('r="B6" s="5" t="inlineStr"');
    expect(xml).not.toContain("<f>");
  });

  it.each([
    ["escolarizado_vespertino", 2, "15:00–16:30"],
    ["modular_matutino", 5, "10:00–11:30"],
    ["modular_vespertino", 6, "17:30–19:00"],
    ["modular_virtual", 6, "09:45–11:15"],
    ["maestrias", 2, "17:00–19:00"]
  ] as const)("uses the canonical %s structure", (template, columns, time) => {
    const sheet = buildScheduleSheet({ ...base, rows: [], template });
    expect(sheet.columns).toBe(columns);
    const rows = sheet.rows;
    expect(rows.flat().some((cell) => cell.text === time)).toBe(true);
    if (template === "modular_vespertino") {
      expect(rows.find((row) => row[0]?.text === "14:00–15:30")?.at(-1)?.text).toBe("");
    }
    if (template === "maestrias") {
      expect(rows.find((row) => row[0]?.text === time)?.[0].span).toBe(2);
    }
  });
});
