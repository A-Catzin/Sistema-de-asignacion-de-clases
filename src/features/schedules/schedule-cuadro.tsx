import { formatMinutesToHhMm, WEEKDAYS } from "@/domain/schedules/schedule-catalog";

export type ScheduleCuadroRow = {
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  classroomName: string | null;
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  module: number;
  moduleDates: string[];
  group?: { id: string; name: string; status: string };
};

export type ScheduleCuadroMeta = {
  careerName: string | null;
  cycleName: string | null;
  quarter: number | null;
  modality: "escolarizado" | "modular" | "sabatino" | "virtual_modular" | "maestrias" | null;
  shift: "matutino" | "vespertino" | null;
  classroomName: string | null;
  module1Dates: string[];
  module2Dates: string[];
};

export type CuadroTemplateKind =
  | "escolarizado_matutino"
  | "escolarizado_vespertino"
  | "modular_matutino"
  | "modular_vespertino"
  | "modular_virtual"
  | "maestrias";

export type TimeSlotSpan = {
  kind: "slot";
  key: string;
  startMinute: number;
  endMinute: number;
};

export type EscolarizadoRowItem =
  | TimeSlotSpan
  | { kind: "receso"; key: string };

export type ModularColumnItem =
  | TimeSlotSpan
  | { kind: "unlabeled"; key: string };

export type ModularPanelData = {
  moduleNumber: 1 | 2;
  title: string;
  columns: ModularColumnItem[];
  rows: ScheduleCuadroRow[];
};

export type MaestriasLayoutData = {
  topSlot: TimeSlotSpan;
  combinedSlot: TimeSlotSpan;
  module1Rows: ScheduleCuadroRow[];
  module2Rows: ScheduleCuadroRow[];
  combinedRows: ScheduleCuadroRow[];
  extraSlots: Array<{ slot: TimeSlotSpan; rows: ScheduleCuadroRow[] }>;
};

function makeSlot(startMinute: number, endMinute: number): TimeSlotSpan {
  return {
    kind: "slot",
    key: `${startMinute}-${endMinute}`,
    startMinute,
    endMinute,
  };
}

function formatSlotRange(startMinute: number, endMinute: number): string {
  return `${formatMinutesToHhMm(startMinute)}–${formatMinutesToHhMm(endMinute)}`;
}

function mergeCanonicalAndRowSlots(
  canonical: readonly TimeSlotSpan[],
  rows: readonly ScheduleCuadroRow[],
): TimeSlotSpan[] {
  const byKey = new Map<string, TimeSlotSpan>();
  for (const slot of canonical) {
    byKey.set(slot.key, slot);
  }
  for (const row of rows) {
    const slot = makeSlot(row.startMinute, row.endMinute);
    if (!byKey.has(slot.key)) {
      byKey.set(slot.key, slot);
    }
  }
  return [...byKey.values()].sort(
    (a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute,
  );
}

export function resolveCuadroTemplate(
  rows: readonly ScheduleCuadroRow[],
  meta?: ScheduleCuadroMeta | null,
): CuadroTemplateKind {
  const inferredEvening = rows.length > 0 && rows.every((row) => row.startMinute >= 840);

  if (meta?.modality === "maestrias") {
    return "maestrias";
  }
  if (meta?.modality === "virtual_modular") {
    return "modular_virtual";
  }
  if (meta?.modality === "modular" || meta?.modality === "sabatino") {
    if (meta.shift === "vespertino" || (meta.shift == null && inferredEvening)) {
      return "modular_vespertino";
    }
    return "modular_matutino";
  }
  if (meta?.modality === "escolarizado") {
    if (meta.shift === "vespertino" || (meta.shift == null && inferredEvening)) {
      return "escolarizado_vespertino";
    }
    return "escolarizado_matutino";
  }

  // Fallback inference when modality metadata is omitted (e.g. teacher/classroom work views or minimal records).
  if (rows.some((row) => row.module === 1 || row.module === 2)) {
    if (rows.some((row) => row.startMinute === 585 && row.endMinute === 675)) {
      return "modular_virtual";
    }
    if (meta?.shift === "vespertino" || (meta?.shift == null && inferredEvening)) {
      return "modular_vespertino";
    }
    return "modular_matutino";
  }

  if (rows.length > 0 && rows.every((row) => row.dayOfWeek === 6 && row.module === 0)) {
    return "maestrias";
  }

  if (meta?.shift === "vespertino" || (meta?.shift == null && inferredEvening)) {
    return "escolarizado_vespertino";
  }
  return "escolarizado_matutino";
}

export function buildEscolarizadoTimeline(
  template: "escolarizado_matutino" | "escolarizado_vespertino",
  rows: readonly ScheduleCuadroRow[],
): EscolarizadoRowItem[] {
  const isVespertino = template === "escolarizado_vespertino";
  const canonical = isVespertino
    ? [makeSlot(900, 990), makeSlot(1020, 1110), makeSlot(1110, 1200)]
    : [makeSlot(480, 570), makeSlot(600, 690), makeSlot(690, 780)];
  const recesoBeforeMinute = isVespertino ? 1020 : 600;

  const merged = mergeCanonicalAndRowSlots(canonical, rows);
  const timeline: EscolarizadoRowItem[] = [];
  let recesoInserted = false;

  for (const slot of merged) {
    if (!recesoInserted && slot.startMinute >= recesoBeforeMinute) {
      timeline.push({ kind: "receso", key: "receso-escolarizado" });
      recesoInserted = true;
    }
    timeline.push(slot);
  }
  if (!recesoInserted) {
    timeline.push({ kind: "receso", key: "receso-escolarizado" });
  }
  return timeline;
}

export function buildModularPanels(
  template: "modular_matutino" | "modular_vespertino" | "modular_virtual",
  rows: readonly ScheduleCuadroRow[],
): [ModularPanelData, ModularPanelData] {
  const m1Rows = rows.filter((row) => row.module === 1 || row.module === 0);
  const m2Rows = rows.filter((row) => row.module === 2);

  let m1Canonical: TimeSlotSpan[];
  let m2Canonical: TimeSlotSpan[];
  let includeUnlabeledM2Third = false;

  if (template === "modular_vespertino") {
    m1Canonical = [makeSlot(840, 930), makeSlot(960, 1050), makeSlot(1050, 1140)];
    m2Canonical = [makeSlot(840, 930), makeSlot(960, 1050)];
    includeUnlabeledM2Third = true;
  } else if (template === "modular_virtual") {
    m1Canonical = [makeSlot(480, 570), makeSlot(585, 675), makeSlot(690, 780)];
    m2Canonical = [makeSlot(480, 570), makeSlot(585, 675), makeSlot(690, 780)];
  } else {
    m1Canonical = [makeSlot(480, 570), makeSlot(600, 690), makeSlot(690, 780)];
    m2Canonical = [makeSlot(480, 570), makeSlot(600, 690)];
  }

  const m1Columns: ModularColumnItem[] = mergeCanonicalAndRowSlots(m1Canonical, m1Rows);
  const m2Columns: ModularColumnItem[] = mergeCanonicalAndRowSlots(m2Canonical, m2Rows);
  if (includeUnlabeledM2Third) {
    m2Columns.push({ kind: "unlabeled", key: "m2-unlabeled" });
  }

  return [
    {
      moduleNumber: 1,
      title: "MÓDULO 1",
      columns: m1Columns,
      rows: m1Rows,
    },
    {
      moduleNumber: 2,
      title: "MÓDULO 2",
      columns: m2Columns,
      rows: m2Rows,
    },
  ];
}

export function buildMaestriasLayout(rows: readonly ScheduleCuadroRow[]): MaestriasLayoutData {
  const topSlot = makeSlot(870, 990); // 14:30–16:30
  const combinedSlot = makeSlot(1020, 1140); // 17:00–19:00

  const module1Rows = rows.filter(
    (row) => row.startMinute === 870 && row.endMinute === 990 && (row.module === 1 || row.module === 0),
  );
  const module2Rows = rows.filter(
    (row) => row.startMinute === 870 && row.endMinute === 990 && row.module === 2,
  );
  const combinedRows = rows.filter(
    (row) => row.startMinute === 1020 && row.endMinute === 1140,
  );

  const extraByKey = new Map<string, { slot: TimeSlotSpan; rows: ScheduleCuadroRow[] }>();
  for (const row of rows) {
    const isTop = row.startMinute === 870 && row.endMinute === 990;
    const isCombined = row.startMinute === 1020 && row.endMinute === 1140;
    if (isTop || isCombined) continue;
    const slot = makeSlot(row.startMinute, row.endMinute);
    const existing = extraByKey.get(slot.key);
    if (existing) {
      existing.rows.push(row);
    } else {
      extraByKey.set(slot.key, { slot, rows: [row] });
    }
  }
  const extraSlots = [...extraByKey.values()].sort(
    (a, b) => a.slot.startMinute - b.slot.startMinute || a.slot.endMinute - b.slot.endMinute,
  );

  return {
    topSlot,
    combinedSlot,
    module1Rows,
    module2Rows,
    combinedRows,
    extraSlots,
  };
}

export function resolveBannerClassroom(
  template: CuadroTemplateKind,
  rows: readonly ScheduleCuadroRow[],
  meta?: ScheduleCuadroMeta | null,
): string {
  if (meta?.classroomName) return meta.classroomName;
  if (template === "modular_virtual" || template === "maestrias") return "VIRTUAL";
  const rooms = new Set(
    rows.flatMap((row) => (row.classroomName ? [row.classroomName] : [])),
  );
  if (rooms.size === 1) return [...rooms][0];
  if (rooms.size > 1) return "VARIAS AULAS";
  return "";
}

function CuadroClassCard({
  row,
  bannerClassroom,
}: {
  row: ScheduleCuadroRow;
  bannerClassroom: string;
}) {
  const showDifferentRoom =
    Boolean(row.classroomName) &&
    row.classroomName !== bannerClassroom &&
    bannerClassroom !== "VIRTUAL";

  return (
    <article className="flex flex-1 flex-col justify-center gap-1 border border-line-subtle bg-card px-2 py-2.5 text-center [overflow-wrap:break-word]">
      <p className="min-w-0 text-[11px] font-bold leading-snug text-ink sm:text-xs">
        <span className="text-brand">{row.subjectCode}</span> · {row.subjectName}
      </p>
      <p className="min-w-0 text-[11px] leading-snug text-muted sm:text-xs">{row.teacherName}</p>
      {(row.group || showDifferentRoom) && (
        <p className="min-w-0 text-[11px] font-medium text-muted">
          {row.group
            ? `${row.group.name}${row.group.status === "draft" ? " (Borrador)" : row.group.status === "review" ? " (En revisión)" : ""}`
            : null}
          {row.group && showDifferentRoom ? " · " : null}
          {showDifferentRoom ? row.classroomName : null}
        </p>
      )}
    </article>
  );
}

export function getVisibleCuadroDays(
  rows: readonly ScheduleCuadroRow[],
  meta?: ScheduleCuadroMeta | null,
  group?: { id: string } | null,
  activeDay?: number,
) {
  // Escolarizado strictly renders Monday–Friday (no Saturday column).
  // Only non-group work schedules (teacher/classroom) may display Saturday if a Saturday row exists.
  const includeSaturdayInWorkView =
    !group && meta?.modality == null && rows.some((row) => row.dayOfWeek === 6);
  return activeDay
    ? WEEKDAYS.filter((day) => day.value === activeDay && (day.value <= 5 || includeSaturdayInWorkView))
    : WEEKDAYS.filter((day) => day.value <= (includeSaturdayInWorkView ? 6 : 5));
}

export function ScheduleCuadro({
  rows,
  meta,
  group,
  activeDay,
  contextTitle,
  contextSubtitle,
}: {
  rows: ScheduleCuadroRow[];
  meta?: ScheduleCuadroMeta | null;
  group?: { id: string; name: string; status: string } | null;
  activeDay?: number;
  contextTitle?: string;
  contextSubtitle?: string;
}) {
  if (!rows.length) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground" role="status">
          No hay clases para esta consulta.
        </p>
      </div>
    );
  }

  const template = resolveCuadroTemplate(rows, meta);
  const bannerTitle = meta?.careerName ?? contextTitle ?? group?.name ?? "Horario académico";
  const bannerClassroom = resolveBannerClassroom(template, rows, meta);
  const isEscolarizado =
    template === "escolarizado_matutino" || template === "escolarizado_vespertino";
  const isModular =
    template === "modular_matutino" ||
    template === "modular_vespertino" ||
    template === "modular_virtual";

  const visibleDays = getVisibleCuadroDays(rows, meta, group, activeDay);

  const escolarizadoTimeline = isEscolarizado
    ? buildEscolarizadoTimeline(template, rows)
    : null;
  const modularPanels = isModular ? buildModularPanels(template, rows) : null;
  const maestriasLayout = template === "maestrias" ? buildMaestriasLayout(rows) : null;

  return (
    <div className="min-w-0 overflow-hidden rounded-lg border border-line bg-card shadow-subtle">
      {/* Institutional top banner: CARRERA + optional group/period + AULA */}
      <div className="grid grid-cols-1 border-b border-line sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-[#1e3a5f] px-4 py-3 text-white">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-200">CARRERA:</span>
          <span className="min-w-0 break-words text-sm font-bold uppercase tracking-wide sm:text-base">
            {bannerTitle}
          </span>
          {group && meta?.careerName && (
            <span className="rounded bg-white/15 px-2 py-0.5 text-xs font-semibold text-white">
              {group.name}
            </span>
          )}
          {meta?.cycleName && (
            <span className="text-xs font-medium text-slate-200">· {meta.cycleName}</span>
          )}
        </div>

        <div className="flex min-w-40 items-center justify-center gap-1.5 border-t border-line bg-slate-200 px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-slate-900 dark:bg-slate-800 dark:text-slate-100 sm:border-l sm:border-t-0">
          <span>AULA:</span>
          {bannerClassroom ? <span>{bannerClassroom}</span> : null}
        </div>
      </div>

      {/* Escolarizado (mañana / vespertino) */}
      {isEscolarizado && escolarizadoTimeline && (
        <>
          <div className="border-b border-line bg-card px-4 py-2 text-center">
            <span className="text-xs font-bold uppercase tracking-wider text-brand">
              {contextSubtitle ?? "CUATRIMESTRAL"}
            </span>
          </div>

          <div className="max-w-full overflow-x-auto">
            <div className={visibleDays.length > 1 ? "min-w-[44rem]" : "min-w-0"}>
              <div
                className="grid border-b border-line bg-slate-200 dark:bg-slate-800"
                style={{ gridTemplateColumns: `repeat(${visibleDays.length}, minmax(0, 1fr))` }}
              >
                {visibleDays.map((day) => (
                  <div
                    key={day.value}
                    className="border-r border-line px-2 py-2 text-center text-xs font-bold uppercase tracking-wider text-[#1e3a5f] last:border-r-0 dark:text-slate-100"
                  >
                    {day.label}
                  </div>
                ))}
              </div>

              <div className="divide-y divide-line">
                {escolarizadoTimeline.map((item) => {
                  if (item.kind === "receso") {
                    return (
                      <div
                        key={item.key}
                        className="grid divide-x divide-line bg-slate-600 dark:bg-slate-700"
                        style={{ gridTemplateColumns: `repeat(${visibleDays.length}, minmax(0, 1fr))` }}
                      >
                        {visibleDays.map((day) => (
                          <div
                            key={day.value}
                            className="px-2 py-1.5 text-center text-xs font-bold uppercase tracking-wider text-white"
                          >
                            RECESO
                          </div>
                        ))}
                      </div>
                    );
                  }

                  const timeLabel = formatSlotRange(item.startMinute, item.endMinute);

                  return (
                    <div
                      key={item.key}
                      className="grid divide-x divide-line"
                      style={{ gridTemplateColumns: `repeat(${visibleDays.length}, minmax(0, 1fr))` }}
                    >
                      {visibleDays.map((day) => {
                        const matches = rows.filter(
                          (row) =>
                            row.dayOfWeek === day.value &&
                            row.startMinute === item.startMinute &&
                            row.endMinute === item.endMinute,
                        );

                        return (
                          <div key={day.value} className="flex min-w-0 flex-col">
                            <div className="bg-[#1e3a5f] px-2 py-1 text-center text-xs font-bold tabular-nums text-white">
                              {timeLabel}
                            </div>
                            <div className="flex min-h-24 flex-1 flex-col gap-1.5 bg-card p-1.5">
                              {matches.map((row, idx) => (
                                <CuadroClassCard
                                  key={`${row.subjectCode}-${idx}`}
                                  row={row}
                                  bannerClassroom={bannerClassroom}
                                />
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      {/* Modular (mañana / vespertino / virtual) — MÓDULO 1 & MÓDULO 2, no days/dates, no RECESO */}
      {isModular && modularPanels && (
        <div className="max-w-full overflow-x-auto p-3 sm:p-4">
          <div
            className="grid min-w-[44rem] gap-4"
            style={{
              gridTemplateColumns: `minmax(0, ${modularPanels[0].columns.length}fr) minmax(0, ${modularPanels[1].columns.length}fr)`,
            }}
          >
            {modularPanels.map((panel) => (
              <section
                key={panel.moduleNumber}
                aria-label={panel.title}
                className="min-w-0 overflow-hidden rounded-md border border-line bg-card"
              >
                <div className="border-b border-line bg-card px-3 py-2 text-center">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-brand">
                    {panel.title}
                  </h3>
                </div>

                <div
                  className="grid divide-x divide-line"
                  style={{ gridTemplateColumns: `repeat(${panel.columns.length}, minmax(0, 1fr))` }}
                >
                  {panel.columns.map((col) => {
                    if (col.kind === "unlabeled") {
                      return (
                        <div key={col.key} className="flex min-w-0 flex-col">
                          <div
                            aria-hidden="true"
                            className="min-h-7 bg-[#1e3a5f] px-2 py-1.5 text-center text-xs font-bold text-white"
                          >
                            &nbsp;
                          </div>
                          <div className="min-h-28 flex-1 bg-panel/35" />
                        </div>
                      );
                    }

                    const slotRows = panel.rows.filter(
                      (row) => row.startMinute === col.startMinute && row.endMinute === col.endMinute,
                    );

                    return (
                      <div key={col.key} className="flex min-w-0 flex-col">
                        <div className="bg-[#1e3a5f] px-2 py-1.5 text-center text-xs font-bold tabular-nums text-white">
                          {formatSlotRange(col.startMinute, col.endMinute)}
                        </div>
                        <div className="flex min-h-28 flex-1 flex-col gap-1.5 bg-card p-1.5">
                          {slotRows.map((row, idx) => (
                            <CuadroClassCard
                              key={`${row.subjectCode}-${idx}`}
                              row={row}
                              bannerClassroom={bannerClassroom}
                            />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      )}

      {/* Maestrías — AULA: VIRTUAL, MÓDULO 1 & MÓDULO 2 (14:30–16:30) + combined bottom row (17:00–19:00) */}
      {template === "maestrias" && maestriasLayout && (
        <div className="divide-y divide-line">
          <div className="grid grid-cols-1 divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0">
            {(
              [
                { title: "MÓDULO 1", slotRows: maestriasLayout.module1Rows },
                { title: "MÓDULO 2", slotRows: maestriasLayout.module2Rows },
              ] as const
            ).map((col) => (
              <section key={col.title} aria-label={col.title} className="flex min-w-0 flex-col">
                <div className="border-b border-line bg-card px-3 py-2 text-center">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-brand">
                    {col.title}
                  </h3>
                </div>
                <div className="bg-[#1e3a5f] px-3 py-1.5 text-center text-xs font-bold tabular-nums text-white">
                  {formatSlotRange(
                    maestriasLayout.topSlot.startMinute,
                    maestriasLayout.topSlot.endMinute,
                  )}
                </div>
                <div className="flex min-h-24 flex-1 flex-col gap-1.5 bg-card p-2">
                  {col.slotRows.map((row, idx) => (
                    <CuadroClassCard
                      key={`${row.subjectCode}-${idx}`}
                      row={row}
                      bannerClassroom={bannerClassroom}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>

          <section aria-label="Bloque combinado 17:00–19:00" className="flex min-w-0 flex-col">
            <div className="bg-[#1e3a5f] px-3 py-1.5 text-center text-xs font-bold tabular-nums text-white">
              {formatSlotRange(
                maestriasLayout.combinedSlot.startMinute,
                maestriasLayout.combinedSlot.endMinute,
              )}
            </div>
            <div className="flex min-h-24 flex-col gap-1.5 bg-card p-2">
              {maestriasLayout.combinedRows.map((row, idx) => (
                <CuadroClassCard
                  key={`${row.subjectCode}-${idx}`}
                  row={row}
                  bannerClassroom={bannerClassroom}
                />
              ))}
            </div>
          </section>

          {maestriasLayout.extraSlots.map(({ slot, rows: slotRows }) => (
            <section
              key={slot.key}
              aria-label={`Bloque ${formatSlotRange(slot.startMinute, slot.endMinute)}`}
              className="flex min-w-0 flex-col"
            >
              <div className="bg-[#1e3a5f] px-3 py-1.5 text-center text-xs font-bold tabular-nums text-white">
                {formatSlotRange(slot.startMinute, slot.endMinute)}
              </div>
              <div className="flex min-h-20 flex-col gap-1.5 bg-card p-2">
                {slotRows.map((row, idx) => (
                  <CuadroClassCard
                    key={`${row.subjectCode}-${idx}`}
                    row={row}
                    bannerClassroom={bannerClassroom}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
