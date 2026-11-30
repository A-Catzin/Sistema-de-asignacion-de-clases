import { formatMinutesToHhMm, WEEKDAYS } from "@/domain/schedules/schedule-catalog";

type Row = {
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

export function ScheduleAgenda({ rows }: { rows: Row[] }) {
  if (!rows.length)
    return (
      <p className="text-sm text-muted-foreground" role="status">
        No hay clases para esta consulta.
      </p>
    );
  return (
    <div className="space-y-5">
      {WEEKDAYS.map((day) => {
        const entries = rows.filter((row) => row.dayOfWeek === day.value);
        if (!entries.length) return null;
        return (
          <section key={day.value} aria-label={day.label} className="space-y-2">
            <h3 className="text-base font-semibold text-ink">{day.label}</h3>
            <ul className="space-y-2">
              {entries.map((row, i) => (
                <li key={i}>
                  <article className="grid min-w-0 gap-2 rounded-lg border border-line-subtle bg-panel px-3 py-3 sm:grid-cols-[8.5rem_minmax(0,1fr)_minmax(10rem,0.55fr)]">
                    <div className="text-sm font-semibold tabular-nums text-ink">
                      {formatMinutesToHhMm(row.startMinute)}–{formatMinutesToHhMm(row.endMinute)}
                    </div>
                    <div className="min-w-0 break-words">
                      <p className="font-semibold text-ink">
                        <span className="text-brand">{row.subjectCode}</span> · {row.subjectName}
                      </p>
                      {row.group && (
                        <p className="text-xs text-muted-foreground">
                          {row.group.name} · {row.group.status === "draft" ? "Borrador" : "En revisión"}
                        </p>
                      )}
                      {row.module > 0 && (
                        <p className="text-xs text-muted-foreground">
                          Módulo {row.module}
                          {row.moduleDates.length ? " · " + row.moduleDates.join(", ") : " · Sin fechas"}
                        </p>
                      )}
                    </div>
                    <p className="min-w-0 break-words text-sm text-muted-foreground">
                      {row.teacherName}
                      <br />
                      {row.classroomName ?? "Sin aula"}
                    </p>
                  </article>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
