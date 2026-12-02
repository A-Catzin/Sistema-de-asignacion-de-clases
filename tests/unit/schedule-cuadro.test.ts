import { describe, expect, it } from "vitest";
import {
  buildEscolarizadoTimeline,
  buildMaestriasLayout,
  buildModularPanels,
  resolveBannerClassroom,
  resolveCuadroTemplate,
  type ScheduleCuadroMeta,
  type ScheduleCuadroRow,
} from "@/features/schedules/schedule-cuadro";

function makeRow(overrides: Partial<ScheduleCuadroRow> = {}): ScheduleCuadroRow {
  return {
    subjectCode: "ISC01",
    subjectName: "Algoritmos",
    teacherName: "Mtro. Carlos Ruiz",
    classroomName: "Aula 201",
    dayOfWeek: 1,
    startMinute: 480,
    endMinute: 570,
    module: 0,
    moduleDates: [],
    ...overrides,
  };
}

function makeMeta(overrides: Partial<ScheduleCuadroMeta> = {}): ScheduleCuadroMeta {
  return {
    careerName: "Ingeniería en Sistemas Computacionales",
    cycleName: "2027-1",
    quarter: 5,
    modality: "escolarizado",
    shift: "matutino",
    classroomName: null,
    module1Dates: [],
    module2Dates: [],
    ...overrides,
  };
}

describe("ScheduleCuadro TUP reference templates (docs/HORARIOS_TUP_REFERENCIA.md)", () => {
  it("resolves all 6 institutional templates accurately", () => {
    expect(resolveCuadroTemplate([makeRow()], makeMeta({ modality: "escolarizado", shift: "matutino" }))).toBe(
      "escolarizado_matutino",
    );
    expect(resolveCuadroTemplate([makeRow()], makeMeta({ modality: "escolarizado", shift: "vespertino" }))).toBe(
      "escolarizado_vespertino",
    );
    expect(resolveCuadroTemplate([makeRow({ module: 1 })], makeMeta({ modality: "modular", shift: "matutino" }))).toBe(
      "modular_matutino",
    );
    expect(resolveCuadroTemplate([makeRow({ module: 1 })], makeMeta({ modality: "sabatino", shift: "vespertino" }))).toBe(
      "modular_vespertino",
    );
    expect(
      resolveCuadroTemplate([makeRow({ module: 1 })], makeMeta({ modality: "virtual_modular", shift: "matutino" })),
    ).toBe("modular_virtual");
    expect(resolveCuadroTemplate([makeRow({ dayOfWeek: 6 })], makeMeta({ modality: "maestrias" }))).toBe("maestrias");
  });

  it("preserves all canonical Escolarizado blocks and RECESO even when blocks are unoccupied", () => {
    const morning = buildEscolarizadoTimeline("escolarizado_matutino", [
      makeRow({ startMinute: 480, endMinute: 570 }),
    ]);
    expect(morning).toEqual([
      { kind: "slot", key: "480-570", startMinute: 480, endMinute: 570 },
      { kind: "receso", key: "receso-escolarizado" },
      { kind: "slot", key: "600-690", startMinute: 600, endMinute: 690 },
      { kind: "slot", key: "690-780", startMinute: 690, endMinute: 780 },
    ]);

    const evening = buildEscolarizadoTimeline("escolarizado_vespertino", [
      makeRow({ startMinute: 1110, endMinute: 1200 }),
    ]);
    expect(evening).toEqual([
      { kind: "slot", key: "900-990", startMinute: 900, endMinute: 990 },
      { kind: "receso", key: "receso-escolarizado" },
      { kind: "slot", key: "1020-1110", startMinute: 1020, endMinute: 1110 },
      { kind: "slot", key: "1110-1200", startMinute: 1110, endMinute: 1200 },
    ]);
  });

  it("merges custom blocks chronologically without dropping canonical template slots", () => {
    const timeline = buildEscolarizadoTimeline("escolarizado_matutino", [
      makeRow({ startMinute: 540, endMinute: 600 }),
    ]);
    expect(timeline.map((item) => item.key)).toEqual([
      "480-570",
      "540-600",
      "receso-escolarizado",
      "600-690",
      "690-780",
    ]);
  });

  it("builds exact Modular mañana, vespertino (unlabeled 3rd M2 slot), and virtual (15-min pauses, no receso) panels", () => {
    const [m1Morning, m2Morning] = buildModularPanels("modular_matutino", []);
    expect(m1Morning.columns.map((c) => c.key)).toEqual(["480-570", "600-690", "690-780"]);
    expect(m2Morning.columns.map((c) => c.key)).toEqual(["480-570", "600-690"]);

    const [m1Evening, m2Evening] = buildModularPanels("modular_vespertino", []);
    expect(m1Evening.columns.map((c) => c.key)).toEqual(["840-930", "960-1050", "1050-1140"]);
    expect(m2Evening.columns.map((c) => c.key)).toEqual(["840-930", "960-1050", "m2-unlabeled"]);

    const [m1Virtual, m2Virtual] = buildModularPanels("modular_virtual", []);
    expect(m1Virtual.columns.map((c) => c.key)).toEqual(["480-570", "585-675", "690-780"]);
    expect(m2Virtual.columns.map((c) => c.key)).toEqual(["480-570", "585-675", "690-780"]);
  });

  it("builds Maestrías layout with M1/M2 14:30–16:30 and single combined 17:00–19:00 row", () => {
    const layout = buildMaestriasLayout([
      makeRow({ dayOfWeek: 6, module: 1, startMinute: 870, endMinute: 990, subjectCode: "MAE01" }),
      makeRow({ dayOfWeek: 6, module: 2, startMinute: 870, endMinute: 990, subjectCode: "MAE02" }),
      makeRow({ dayOfWeek: 6, module: 0, startMinute: 1020, endMinute: 1140, subjectCode: "MAE03" }),
    ]);
    expect(layout.topSlot).toEqual({ kind: "slot", key: "870-990", startMinute: 870, endMinute: 990 });
    expect(layout.combinedSlot).toEqual({ kind: "slot", key: "1020-1140", startMinute: 1020, endMinute: 1140 });
    expect(layout.module1Rows.map((r) => r.subjectCode)).toEqual(["MAE01"]);
    expect(layout.module2Rows.map((r) => r.subjectCode)).toEqual(["MAE02"]);
    expect(layout.combinedRows.map((r) => r.subjectCode)).toEqual(["MAE03"]);
  });

  it("defaults AULA to VIRTUAL for modular virtual and maestrías and leaves unassigned presencial empty", () => {
    expect(resolveBannerClassroom("modular_virtual", [], makeMeta({ modality: "virtual_modular" }))).toBe("VIRTUAL");
    expect(resolveBannerClassroom("maestrias", [], makeMeta({ modality: "maestrias" }))).toBe("VIRTUAL");
    expect(resolveBannerClassroom("escolarizado_matutino", [], makeMeta({ classroomName: null }))).toBe("");
    expect(resolveBannerClassroom("escolarizado_matutino", [makeRow({ classroomName: "Aula 101" })], null)).toBe(
      "Aula 101",
    );
  });
});
