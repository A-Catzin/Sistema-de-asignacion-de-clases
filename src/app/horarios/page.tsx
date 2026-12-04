import Link from "next/link";
import { redirect } from "next/navigation";
import { Download } from "lucide-react";
import { listCareers } from "@/application/academic/offer-service";
import { planningDirectory } from "@/application/groups/planning-directory";
import { readDefinedSchedules } from "@/application/schedules/defined-schedules";
import { listClassrooms } from "@/application/schedules/schedule-service";
import { readWorkSchedules } from "@/application/schedules/work-schedules";
import { listTeachers } from "@/application/teachers/teacher-service";
import { Button } from "@/components/ui/button";
import { WEEKDAYS } from "@/domain/schedules/schedule-catalog";
import { Select } from "@/features/planning/fields";
import { ScheduleWithExports } from "@/features/schedules/schedule-with-exports";
import { ScheduleTheme } from "@/features/schedules/schedule-theme";
import { requireModuleAccess } from "@/lib/auth/server-scope";

export const dynamic = "force-dynamic";
const box = "min-w-0 space-y-4 rounded-xl border border-line bg-card p-4 shadow-subtle sm:p-6";
const link = "focus-ring font-semibold text-brand underline underline-offset-4";
const days = WEEKDAYS.map((day) => ({ id: String(day.value), name: day.label }));
const kinds = [
  { id: "group", name: "Grupo" },
  { id: "teacher", name: "Docente" },
  { id: "classroom", name: "Aula" },
];
const href = (params: Record<string, string>) => "/horarios?" + new URLSearchParams(params);

export default async function SchedulesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const scope = await requireModuleAccess("horarios");
  if (!scope.ok) {
    if (scope.status === 403 && scope.reason === "module-blocked") redirect("/dashboard?notice=module-blocked");
    redirect(scope.reason === "missing-session" ? "/login" : "/api/auth/clear");
  }
  const { actor } = scope;
  const params = await searchParams;
  const value = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  const work = value("view") === "work";
  const day = value("day");
  const activeDay = day ? Number(day) : undefined;
  const dayField = <Select label="Día" name="day" options={days} value={day} optional emptyLabel="Todos los días" />;
  let content;

  if (work) {
    const careers = await listCareers(actor);
    if (!careers.ok) throw new Error("No se pudieron consultar las carreras.");
    const careerId = value("career") || (careers.careers[0]?.id ?? "");
    const career = careers.careers.find((entry) => entry.id === careerId);
    const kind = kinds.find((option) => option.id === value("kind")) ?? kinds[0];
    const resourceId = value("resource");
    let resources: { id: string; name: string }[] = [];
    if (career) {
      if (kind.id === "teacher") {
        const result = await listTeachers(actor);
        if (!result.ok) throw new Error("No se pudieron consultar los docentes.");
        resources = result.teachers.map(({ id, name }) => ({ id, name }));
      } else if (kind.id === "classroom") {
        const result = await listClassrooms(actor);
        if (!result.ok) throw new Error("No se pudieron consultar las aulas.");
        resources = result.classrooms.map(({ id, name }) => ({ id, name }));
      } else {
        const result = await planningDirectory(actor, career.id);
        resources = result.entries.filter((row) => !row.deleted && ["draft", "review"].includes(row.status));
      }
    }
    const result =
      career && resourceId
        ? (await readWorkSchedules(actor, { careerId, kind: kind.id, resourceId, ...(day ? { day } : {}) })).body
        : null;
    const selectedResource = resources.find((item) => item.id === resourceId);

    content = (
      <section className={box} aria-label="Horarios de trabajo">
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-ink">Horarios de trabajo</h2>
          <p className="text-sm text-muted">
            Consulta borradores y grupos en revisión de la carrera seleccionada en formato de cuadro.
          </p>
        </div>

        {!!careers.careers.length && (
          <form
            action="/horarios"
            aria-label="Ámbito de trabajo"
            className="flex flex-wrap items-end gap-3 rounded-lg border border-line-subtle bg-panel/60 p-3.5"
          >
            <input type="hidden" name="view" value="work" />
            <Select label="Carrera" name="career" options={careers.careers} value={careerId} />
            <Select label="Consultar por" name="kind" options={kinds} value={kind.id} />
            <Button type="submit" variant="secondary">
              Cambiar filtro
            </Button>
          </form>
        )}

        {!career ? (
          <p role="status" className="text-sm text-muted">
            No tienes acceso a la carrera solicitada.
          </p>
        ) : !resources.length ? (
          <p role="status" className="text-sm text-muted">
            No hay recursos disponibles para este filtro.
          </p>
        ) : (
          <form
            action="/horarios"
            aria-label="Consultar horario de trabajo"
            className="flex flex-wrap items-end gap-3 border-t border-line-subtle pt-4"
          >
            <input type="hidden" name="view" value="work" />
            <input type="hidden" name="career" value={careerId} />
            <input type="hidden" name="kind" value={kind.id} />
            <Select label={kind.name} name="resource" options={resources} value={resourceId || undefined} />
            {dayField}
            <Button type="submit" variant="primary">
              Consultar horario
            </Button>
          </form>
        )}

        {result?.ok && (
          <div className="space-y-3">
            {(kind.id === "group" || kind.id === "teacher") && resourceId ? (
              <div className="flex justify-end">
                <a
                  href={
                    kind.id === "group"
                      ? `/api/csv/export?kind=group-schedule&groupId=${encodeURIComponent(resourceId)}`
                      : `/api/csv/export?kind=teacher-schedule&teacherId=${encodeURIComponent(resourceId)}`
                  }
                  download
                  className="focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-ink hover:bg-brandSoft"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Descargar horario CSV
                </a>
              </div>
            ) : null}
            <ScheduleWithExports
              rows={result.rows}
              group={"group" in result ? result.group : null}
              meta={result.meta}
              activeDay={activeDay}
              contextTitle={selectedResource ? `${career?.name ?? ""} · ${selectedResource.name}`.replace(/^ · /, "") : career?.name}
              contextSubtitle={
                kind.id === "teacher"
                  ? `Horario de trabajo · Docente: ${selectedResource?.name ?? ""}`
                  : kind.id === "classroom"
                    ? `Horario de trabajo · Aula: ${selectedResource?.name ?? ""}`
                    : undefined
              }
            />
          </div>
        )}
        {result?.ok === false && (
          <p role="alert" className="text-sm text-destructive">
            {result.error}
          </p>
        )}
      </section>
    );
  } else {
    const group = value("group");
    const cursor = value("cursor");
    const [directory, detail] = await Promise.all([
      readDefinedSchedules(actor, cursor ? { cursor } : {}),
      group ? readDefinedSchedules(actor, { groupId: group, ...(day ? { day } : {}) }) : null,
    ]);
    const list = directory.body;
    const selected = detail?.body;

    content = (
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(15.5rem,0.62fr)_minmax(0,1.85fr)] 2xl:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className={box}>
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-ink">Grupos definidos</h2>
            <p className="text-xs text-muted">Horarios finalizados y archivados disponibles para consulta.</p>
          </div>

          {list.ok && "groups" in list ? (
            <>
              {!list.groups.length && (
                <p role="status" className="text-sm text-muted">
                  No hay horarios definidos en esta página.
                </p>
              )}
              <ul className="space-y-1.5">
                {list.groups.map((row) => {
                  const isCurrent = group === row.id;
                  return (
                    <li key={row.id} className="break-words">
                      <Link
                        aria-current={isCurrent ? "page" : undefined}
                        className={
                          isCurrent
                            ? "focus-ring block rounded-lg border border-brand bg-brandSoft px-3.5 py-2.5 transition-colors"
                            : "focus-ring block rounded-lg border border-transparent px-3.5 py-2.5 transition-colors hover:border-line hover:bg-panel"
                        }
                        href={href({ group: row.id, ...(day && { day }), ...(cursor && { cursor }) })}
                      >
                        <span className="block font-semibold text-ink">{row.name}</span>
                        <span className="mt-0.5 block text-xs text-muted">
                          {row.status === "final" ? "Finalizado" : "Archivado"}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              {(cursor || list.nextCursor) && (
                <nav aria-label="Páginas de horarios" className="flex flex-wrap gap-4 border-t border-line-subtle pt-3 text-sm">
                  {cursor && (
                    <Link className={link} href="/horarios">
                      Primera página
                    </Link>
                  )}
                  {list.nextCursor && (
                    <Link className={link} href={href({ cursor: list.nextCursor })}>
                      Siguiente página
                    </Link>
                  )}
                </nav>
              )}
            </>
          ) : (
            list.ok === false && <p role="alert">{list.error}</p>
          )}
        </aside>

        <section className={box} aria-label="Horario definido">
          {selected?.ok && "rows" in selected ? (
            <>
              <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line-subtle pb-4">
                <div className="min-w-0 space-y-1">
                  <h2 className="break-words text-xl font-bold text-ink">{selected.group.name}</h2>
                  <p className="text-xs text-muted">
                    Estado: {selected.group.status === "final" ? "Finalizado" : "Archivado"}
                  </p>
                </div>

                <div className="flex flex-wrap items-end gap-3">
                  <form action="/horarios" aria-label="Filtrar horario por día" className="flex flex-wrap items-end gap-3">
                    <input type="hidden" name="group" value={group} />
                    {cursor && <input type="hidden" name="cursor" value={cursor} />}
                    {dayField}
                    <Button variant="secondary" type="submit">
                      Filtrar por día
                    </Button>
                  </form>
                  <a
                    href={`/api/csv/export?kind=group-schedule&groupId=${encodeURIComponent(selected.group.id)}`}
                    download
                    className="focus-ring inline-flex min-h-10 items-center gap-1.5 rounded-md border border-line bg-panel px-3 py-2 text-sm font-semibold text-ink hover:bg-brandSoft"
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Descargar CSV
                  </a>
                </div>
              </div>

              <ScheduleWithExports
                rows={selected.rows}
                group={selected.group}
                meta={selected.meta}
                activeDay={activeDay}
              />
            </>
          ) : selected?.ok === false ? (
            <p role="alert" className="text-sm text-destructive">
              {selected.error}
            </p>
          ) : (
            <p className="text-sm text-muted">Selecciona un grupo para ver su horario en cuadro.</p>
          )}
        </section>
      </div>
    );
  }

  return (
    <ScheduleTheme>
      <header className="workspace-heading">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold text-ink">Horarios</h1>
          <p className="max-w-2xl text-sm text-muted">
            Consulta los cuadros oficiales por grupo y día, o revisa los horarios de trabajo en curso.
          </p>
        </div>
        <Link
          className="focus-ring rounded-md border border-line bg-card px-3.5 py-2 text-sm font-semibold text-ink hover:bg-brandSoft"
          href="/dashboard"
        >
          Volver al panel
        </Link>
      </header>

      <nav aria-label="Vistas de horarios" className="flex flex-wrap gap-2">
        <Link
          href="/horarios"
          aria-current={!work ? "page" : undefined}
          className={
            !work
              ? "focus-ring inline-flex min-h-10 items-center rounded-md border border-brand bg-brandSoft px-4 py-2 text-sm font-semibold text-brand"
              : "focus-ring inline-flex min-h-10 items-center rounded-md border border-line bg-card px-4 py-2 text-sm font-semibold text-ink hover:bg-brandSoft/60"
          }
        >
          Horarios definidos
        </Link>
        <Link
          href="/horarios?view=work"
          aria-current={work ? "page" : undefined}
          className={
            work
              ? "focus-ring inline-flex min-h-10 items-center rounded-md border border-brand bg-brandSoft px-4 py-2 text-sm font-semibold text-brand"
              : "focus-ring inline-flex min-h-10 items-center rounded-md border border-line bg-card px-4 py-2 text-sm font-semibold text-ink hover:bg-brandSoft/60"
          }
        >
          Horarios de trabajo
        </Link>
      </nav>
      {content}
    </ScheduleTheme>
  );
}
