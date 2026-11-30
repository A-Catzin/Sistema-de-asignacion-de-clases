import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { listCareers } from "@/application/academic/offer-service";
import { planningDirectory } from "@/application/groups/planning-directory";
import { readDefinedSchedules } from "@/application/schedules/defined-schedules";
import { listClassrooms } from "@/application/schedules/schedule-service";
import { readWorkSchedules } from "@/application/schedules/work-schedules";
import { listTeachers } from "@/application/teachers/teacher-service";
import { Button } from "@/components/ui/button";
import { WEEKDAYS } from "@/domain/schedules/schedule-catalog";
import { Select } from "@/features/planning/fields";
import { ScheduleAgenda } from "@/features/schedules/schedule-agenda";
import { ScheduleTheme } from "@/features/schedules/schedule-theme";
import { requireModuleAccess } from "@/lib/auth/server-scope";

export const dynamic = "force-dynamic";
const box = "min-w-0 space-y-3 rounded-xl border border-line bg-card p-4 sm:p-6";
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
  const [params, theme] = await Promise.all([searchParams, cookies()]);
  const value = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  const work = value("view") === "work",
    day = value("day");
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
    content = (
      <section className={box} aria-label="Horarios de trabajo">
        <h2 className="text-xl font-semibold">Horarios de trabajo</h2>
        <p className="text-sm text-muted-foreground">
          Solo borradores y grupos en revisión de la carrera seleccionada.
        </p>
        {!!careers.careers.length && (
          <form action="/horarios" aria-label="Ámbito de trabajo" className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="view" value="work" />
            <Select label="Carrera" name="career" options={careers.careers} value={careerId} />
            <Select label="Consultar por" name="kind" options={kinds} value={kind.id} />
            <Button type="submit" variant="secondary">
              Cambiar filtro
            </Button>
          </form>
        )}
        {!career ? (
          <p role="status">No tienes acceso a la carrera solicitada.</p>
        ) : !resources.length ? (
          <p role="status">No hay recursos disponibles para este filtro.</p>
        ) : (
          <form
            action="/horarios"
            aria-label="Consultar horario de trabajo"
            className="flex flex-wrap items-end gap-3 border-t border-line-subtle pt-3"
          >
            <input type="hidden" name="view" value="work" />
            <input type="hidden" name="career" value={careerId} />
            <input type="hidden" name="kind" value={kind.id} />
            <Select label={kind.name} name="resource" options={resources} value={resourceId || undefined} />
            {dayField}
            <Button type="submit">Consultar horario</Button>
          </form>
        )}
        {result?.ok && <ScheduleAgenda rows={result.rows} />}
        {result?.ok === false && (
          <p role="alert" className="text-sm text-destructive">
            {result.error}
          </p>
        )}
      </section>
    );
  } else {
    const group = value("group"),
      cursor = value("cursor");
    const [directory, detail] = await Promise.all([
      readDefinedSchedules(actor, cursor ? { cursor } : {}),
      group ? readDefinedSchedules(actor, { groupId: group, ...(day ? { day } : {}) }) : null,
    ]);
    const list = directory.body,
      selected = detail?.body;
    content = (
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(16rem,0.7fr)_minmax(0,1.65fr)]">
        <aside className={box}>
          <h2 className="text-lg font-semibold">Grupos definidos</h2>
          {list.ok && "groups" in list ? (
            <>
              {!list.groups.length && (
                <p role="status" className="text-sm text-muted-foreground">
                  No hay horarios definidos en esta página.
                </p>
              )}
              <ul className="divide-y divide-line-subtle">
                {list.groups.map((row) => (
                  <li key={row.id} className="break-words py-2">
                    <Link
                      aria-current={group === row.id ? "page" : undefined}
                      className={link}
                      href={href({ group: row.id, ...(day && { day }), ...(cursor && { cursor }) })}
                    >
                      {row.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {row.status === "final" ? "Finalizado" : "Archivado"}
                    </p>
                  </li>
                ))}
              </ul>
              {(cursor || list.nextCursor) && (
                <nav aria-label="Páginas de horarios" className="flex flex-wrap gap-4">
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
              <h2 className="break-words text-xl font-semibold">{selected.group.name}</h2>
              <form action="/horarios" aria-label="Filtrar horario por día" className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="group" value={group} />
                {cursor && <input type="hidden" name="cursor" value={cursor} />}
                {dayField}
                <Button variant="secondary" type="submit">
                  Filtrar por día
                </Button>
              </form>
              <ScheduleAgenda rows={selected.rows} />
            </>
          ) : selected?.ok === false ? (
            <p role="alert" className="text-sm text-destructive">
              {selected.error}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Selecciona un grupo para ver su horario.</p>
          )}
        </section>
      </div>
    );
  }

  return (
    <ScheduleTheme initialDark={theme.get("schedule_theme")?.value === "dark"}>
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
        <div>
          <p className="text-sm font-semibold text-brand">Coordinación académica</p>
          <h1 className="text-3xl font-bold text-ink">Horarios</h1>
          <p className="mt-2 text-sm text-muted-foreground">Consulta por grupo y día sin modificar la planificación.</p>
        </div>
        <Link className={link} href="/dashboard">
          Volver al panel
        </Link>
      </header>
      <nav aria-label="Vistas de horarios" className="flex flex-wrap gap-3">
        <Link href="/horarios" aria-current={!work ? "page" : undefined} className={link}>
          Horarios definidos
        </Link>
        <Link href="/horarios?view=work" aria-current={work ? "page" : undefined} className={link}>
          Horarios de trabajo
        </Link>
      </nav>
      {content}
    </ScheduleTheme>
  );
}
