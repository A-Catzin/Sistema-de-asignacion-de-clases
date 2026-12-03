import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronDown, Download, Plus, Settings2 } from "lucide-react";
import { CsvImportPanel } from "@/components/csv-import-panel";
import { readCycleAdvancement } from "@/application/cycles/cycle-advancement";
import { CycleControls } from "@/features/cycles/cycle-controls";
import { readCohort } from "@/application/cohorts/cohort-service";
import { listCareers, listSubjects, listTeacherProfiles } from "@/application/academic/offer-service";
import { getPlanningGroup, readDeletedGroupHistory } from "@/application/groups/planning-service";
import { planningDirectory } from "@/application/groups/planning-directory";
import { listClassrooms } from "@/application/schedules/schedule-service";
import { Button } from "@/components/ui/button";
import { MODALITIES, SHIFTS } from "@/domain/schedules/schedule-catalog";
import { GroupAssignments } from "@/features/assignments/group-assignments";
import { CommandForm } from "@/features/planning/command-form";
import { GroupFields, Hours, Select, TextField } from "@/features/planning/fields";
import { requireModuleAccess } from "@/lib/auth/server-scope";
import { isAdminRole } from "@/lib/auth/session-policy";

export const dynamic = "force-dynamic";
const surface = "min-w-0 space-y-5 rounded-xl border border-line bg-card p-5 shadow-subtle sm:p-6";
const link = "focus-ring font-semibold text-brand underline underline-offset-4";
const labels: Record<string, string> = {
  draft: "Borrador",
  review: "En revisión",
  final: "Finalizado",
  archived: "Archivado",
  active: "Activo",
  finalized: "Cerrado"
};

function statusBadgeClass(status: string): string {
  switch (status) {
    case "final":
    case "active":
      return "inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200";
    case "review":
      return "inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200";
    case "archived":
    case "finalized":
      return "inline-flex items-center rounded-full border border-line bg-panel px-2.5 py-0.5 text-xs font-semibold text-muted";
    default:
      return "inline-flex items-center rounded-full border border-line-subtle bg-brandSoft px-2.5 py-0.5 text-xs font-semibold text-brand";
  }
}

type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function GroupsPage({ searchParams }: { searchParams: Search }) {
  const scope = await requireModuleAccess("grupos");
  if (!scope.ok) {
    if (scope.status === 403 && scope.reason === "module-blocked") redirect("/dashboard?notice=module-blocked");
    redirect(scope.status === 401 && scope.reason === "missing-session" ? "/login" : "/api/auth/clear");
  }
  const actor = scope.actor;
  const admin = isAdminRole(actor.role);
  const params = await searchParams;
  const value = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  const careerResult = await listCareers(actor);
  if (!careerResult.ok) throw new Error("No se pudieron consultar las carreras.");
  const careers = careerResult.careers;
  const career = careers.find((c) => c.id === value("career")) ?? careers[0];
  const [directory, subjects, rooms, profiles] = await Promise.all([
    planningDirectory(actor, career?.id ?? ""),
    career ? listSubjects(actor, { careerId: career.id }) : null,
    listClassrooms(actor),
    listTeacherProfiles(actor)
  ]);
  if ((subjects && !subjects.ok) || !rooms.ok || !profiles.ok) {
    throw new Error("No se pudieron consultar los catálogos.");
  }
  const { cycles, entries } = directory;
  const catalog = subjects?.subjects ?? [];
  const activeCycles = cycles.filter((c) => c.active);
  const activeRooms = rooms.classrooms.filter((r) => r.active);
  const activeCycle = activeCycles[0];
  const cycleProgress = admin && activeCycle ? await readCycleAdvancement(actor, activeCycle.id) : null;
  const wantedHistory = value("history");
  const selectedId = wantedHistory || value("group");
  const selected = entries.find((e) => e.id === selectedId && e.deleted === Boolean(wantedHistory));
  const detail = selected && !selected.deleted ? (await getPlanningGroup(actor, selected.id)).body : null;
  const past = selected?.deleted ? (await readDeletedGroupHistory(actor, selected.id)).body : null;
  const group = detail?.ok ? detail.group : null;
  const members = detail?.ok ? detail.subjects.filter((s) => s.status === "active") : [];
  const open = group?.status === "draft" || group?.status === "review";
  const cohortDetail = group?.cohortGroupId ? (await readCohort(actor, group.cohortGroupId)).body : null;
  const taken = new Set(cohortDetail?.ok ? cohortDetail.history.map((entry) => entry.subjectId) : []);
  const candidates = catalog.filter(
    (s) => s.active && !taken.has(s.id) && !members.some((m) => m.subjectId === s.id)
  );
  const cycleName = (id: string) => cycles.find((c) => c.id === id)?.name ?? id;
  const profileName = (code: string | null) => {
    if (!code) return "Requisitos generales";
    return profiles.profiles.find((p) => p.code === code)?.name ?? code;
  };
  const modalityLabel = (modality: string) =>
    MODALITIES.find((item) => item.value === modality)?.label ?? modality.replace("_", " ");
  const shiftLabel = (shift: string) =>
    SHIFTS.find((item) => item.value === shift)?.label ?? shift;
  const classroomName = (id: string | null) =>
    id ? rooms.classrooms.find((r) => r.id === id)?.name ?? "Aula no disponible" : "Sin aula predeterminada";

  const q = value("q").trim().toLocaleLowerCase("es");
  const cycle = value("cycle");
  const found = entries.filter(
    (e) => (!cycle || e.cycleId === cycle) && e.name.toLocaleLowerCase("es").includes(q)
  );
  const number = Number(value("page"));
  const page = Math.min(
    Math.ceil(found.length / 25) || 1,
    Math.max(1, Number.isSafeInteger(number) ? number : 1)
  );
  const url = (more: Record<string, string>) =>
    "/grupos?" + new URLSearchParams({ career: career?.id ?? "", q, cycle, ...more });

  const workflowTransitions = !group
    ? []
    : group.status === "draft"
      ? [{ status: "review", label: "Enviar a revisión", variant: "primary" as const }]
      : group.status === "review"
        ? admin
          ? [
              { status: "final", label: "Finalizar grupo", variant: "primary" as const },
              { status: "draft", label: "Volver a borrador", variant: "secondary" as const }
            ]
          : [{ status: "draft", label: "Volver a borrador", variant: "secondary" as const }]
        : group.status === "final" && admin
          ? [{ status: "archived", label: "Archivar grupo", variant: "secondary" as const }]
          : [];

  return (
    <main id="main-content" tabIndex={-1} className="app-workspace">
      <header className="workspace-heading">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold text-ink">Planificación de grupos</h1>
          <p className="max-w-2xl text-sm text-muted">
            Selecciona un grupo para organizar sus materias, asignar docentes y avanzar su estado paso a paso.
          </p>
        </div>
        <Link
          className="focus-ring rounded-md border border-line bg-card px-3.5 py-2 text-sm font-semibold text-ink hover:bg-brandSoft"
          href="/dashboard"
        >
          Volver al panel
        </Link>
      </header>

      <details className="group rounded-xl border border-line bg-card p-4 shadow-subtle sm:px-6 sm:py-4">
        <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-3 rounded-md font-semibold text-ink">
          <span>Ciclos escolares ({cycles.length})</span>
          <ChevronDown
            className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="mt-4 space-y-4 border-t border-line-subtle pt-4">
          {cycles.length ? (
            <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle">
              {cycles.map((c) => (
                <li key={c.id} className="space-y-2 p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm text-ink">
                      {c.code} · {c.name}
                    </strong>
                    <span className={statusBadgeClass(c.status)}>{labels[c.status] ?? c.status}</span>
                  </div>
                  <p className="text-xs text-muted">
                    Módulo 1: {c.module1.join(", ") || "Sin fechas"} · Módulo 2:{" "}
                    {c.module2.join(", ") || "Sin fechas"}
                  </p>
                  {admin && (c.status === "draft" || (c.id === activeCycle?.id && cycleProgress)) && (
                    <CycleControls
                      cycleId={c.id}
                      draft={c.status === "draft"}
                      pendingElsewhere={cycleProgress?.status === "pending"}
                      initial={c.id === activeCycle?.id ? cycleProgress : null}
                    />
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No hay ciclos registrados.</p>
          )}
          {admin && (
            <div className="rounded-lg border border-line-subtle bg-panel/60 p-4">
              <p className="mb-3 text-sm font-semibold text-ink">Registrar ciclo escolar</p>
              <CommandForm
                action="create-cycle"
                label="Crear ciclo"
                variant="primary"
                gridClassName="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
              >
                <TextField name="code" label="Clave del ciclo" />
                <TextField name="name" label="Nombre del ciclo" />
                <Select
                  name="status"
                  label="Estado inicial"
                  options={[
                    { id: "draft", name: "Borrador" },
                    ...(!activeCycles.length ? [{ id: "active", name: "Activo" }] : [])
                  ]}
                />
                <TextField
                  name="module1Dates"
                  label="Fechas del módulo 1"
                  hint="AAAA-MM-DD, AAAA-MM-DD"
                  required={false}
                />
                <TextField
                  name="module2Dates"
                  label="Fechas del módulo 2"
                  hint="AAAA-MM-DD, AAAA-MM-DD"
                  required={false}
                />
              </CommandForm>
            </div>
          )}
        </div>
      </details>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(17.5rem,0.82fr)_minmax(0,1.85fr)]">
        <aside className={surface}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-ink">Directorio de grupos</h2>
              <p className="text-xs text-muted">
                {found.length === 1 ? "1 grupo encontrado" : `${found.length} grupos encontrados`}
              </p>
            </div>
            <a
              href={`/api/csv/export?${new URLSearchParams({
                kind: "groups",
                ...(career ? { careerId: career.id } : {}),
                ...(cycle ? { cycleId: cycle } : {})
              }).toString()}`}
              download
              className="focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line bg-panel px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-brandSoft"
            >
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              CSV
            </a>
          </div>

          {career ? (
            <form className="grid gap-3 border-b border-line-subtle pb-4" action="/grupos">
              <Select label="Carrera" name="career" options={careers} value={career.id} />
              <Select
                label="Filtrar por ciclo"
                name="cycle"
                options={cycles}
                emptyLabel="Todos los ciclos"
                value={cycle}
                optional
              />
              <TextField label="Buscar grupo" name="q" value={q} required={false} />
              <Button type="submit" variant="secondary" className="w-full">
                Filtrar grupos
              </Button>
            </form>
          ) : (
            <p className="text-sm text-muted">No tienes carreras disponibles.</p>
          )}

          <ul className="space-y-1.5">
            {found.slice((page - 1) * 25, page * 25).map((e) => {
              const isCurrent = selected === e;
              return (
                <li key={e.id}>
                  <Link
                    href={url({ [e.deleted ? "history" : "group"]: e.id, page: String(page) }) + "#ficha"}
                    aria-current={isCurrent ? "page" : undefined}
                    className={
                      isCurrent
                        ? "focus-ring block rounded-lg border border-brand bg-brandSoft px-3.5 py-2.5 transition-colors"
                        : "focus-ring block rounded-lg border border-transparent px-3.5 py-2.5 transition-colors hover:border-line hover:bg-panel"
                    }
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{e.name}</span>
                      <span className={statusBadgeClass(e.deleted ? "archived" : e.status)}>
                        {e.deleted ? "Historial de baja" : labels[e.status] ?? e.status}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted">{cycleName(e.cycleId)}</p>
                  </Link>
                </li>
              );
            })}
          </ul>

          {found.length > 25 && (
            <nav className="flex items-center justify-between border-t border-line-subtle pt-3 text-sm" aria-label="Páginas de grupos">
              {page > 1 ? (
                <Link className={link} href={url({ page: String(page - 1) })}>
                  Anterior
                </Link>
              ) : (
                <span />
              )}
              <span className="text-xs font-medium text-muted">Página {page}</span>
              {page * 25 < found.length ? (
                <Link className={link} href={url({ page: String(page + 1) })}>
                  Siguiente
                </Link>
              ) : (
                <span />
              )}
            </nav>
          )}
        </aside>

        <div className="grid min-w-0 gap-5">
          <details
            className="group rounded-xl border border-line bg-card p-5 shadow-subtle"
            open={!selected || undefined}
          >
            <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-2 rounded-md font-semibold text-ink">
              <span className="inline-flex items-center gap-2">
                <Plus className="h-4 w-4 text-brand" aria-hidden="true" />
                Nuevo grupo
              </span>
              <ChevronDown
                className="h-4 w-4 shrink-0 text-muted transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-4 border-t border-line-subtle pt-4">
              {career?.active && activeCycles.length ? (
                <CommandForm
                  action="create-group"
                  label="Crear grupo"
                  variant="primary"
                  target={{ careerId: career.id }}
                  gridClassName="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
                >
                  <GroupFields cycles={activeCycles} rooms={activeRooms} />
                </CommandForm>
              ) : (
                <p className="text-sm text-muted">
                  Para crear un grupo necesitas una carrera y un ciclo activos.
                </p>
              )}
            </div>
          </details>

          <CsvImportPanel
            kind="groups"
            title="Importar grupos desde CSV"
            columnsHint="Columnas: Carrera, Grupo, Cuatrimestre, Modalidad, Turno, Aula (opcional), Ciclo (opcional) y Materias (claves separadas por |)."
          />

          {selectedId && !selected && (
            <p role="status" className="rounded-lg border border-line bg-card px-4 py-3 text-sm text-muted">
              El grupo no está disponible en esta carrera.
            </p>
          )}

          {past?.ok && (
            <section id="ficha" className={surface}>
              <div className="space-y-1 border-b border-line-subtle pb-4">
                <span className={statusBadgeClass("archived")}>Solo lectura</span>
                <h2 className="text-2xl font-bold text-ink">Historial de {past.group.name}</h2>
                <p className="text-sm text-muted">
                  Fecha de baja: {String(past.group.deletedAtIso).slice(0, 10)}
                </p>
              </div>
              {past.assignments.length ? (
                <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle">
                  {past.assignments.map((a) => (
                    <li key={a.id} className="p-3.5 text-sm text-ink">
                      <strong>{a.subjectCode}</strong> · {a.teacherName ?? a.teacherId} ·{" "}
                      <span className="tabular-nums">{a.assignedHoursHundredths / 100} h</span> ·{" "}
                      <span className="text-muted">
                        {a.status === "active" ? "Activa antes de la baja" : "Cancelada"}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">Sin asignaciones al momento de la baja.</p>
              )}
            </section>
          )}

          {group && (
            <section id="ficha" className={surface} key={group.id}>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
                <div className="min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={statusBadgeClass(group.status)}>
                      {labels[group.status] ?? group.status}
                    </span>
                    <span className="text-xs font-medium text-muted">{cycleName(group.cycleId)}</span>
                  </div>
                  <h2 className="break-words text-2xl font-bold tracking-tight text-ink">
                    {group.name}
                  </h2>
                  <div className="flex flex-wrap gap-1.5 text-xs text-muted">
                    {career?.name ? (
                      <span className="rounded-md border border-line-subtle bg-panel px-2.5 py-1 font-medium text-ink">
                        {career.name}
                      </span>
                    ) : null}
                    <span className="rounded-md border border-line-subtle bg-panel px-2.5 py-1">
                      Cuatrimestre {group.quarter}
                    </span>
                    <span className="rounded-md border border-line-subtle bg-panel px-2.5 py-1">
                      {modalityLabel(group.modality)}
                    </span>
                    <span className="rounded-md border border-line-subtle bg-panel px-2.5 py-1">
                      Turno {shiftLabel(group.shift)}
                    </span>
                    <span className="rounded-md border border-line-subtle bg-panel px-2.5 py-1">
                      {classroomName(group.classroomId)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/csv/export?kind=group-schedule&groupId=${encodeURIComponent(group.id)}`}
                    download
                    className="focus-ring inline-flex min-h-10 items-center gap-1.5 rounded-md border border-line bg-panel px-3 py-2 text-sm font-semibold text-ink hover:bg-brandSoft"
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Descargar horario CSV
                  </a>
                  <Link
                    href={`/asignaciones?${new URLSearchParams({ career: career?.id ?? "", group: group.id }).toString()}#ficha`}
                    className="focus-ring inline-flex min-h-10 items-center rounded-md border border-line bg-panel px-3.5 py-2 text-sm font-semibold text-ink hover:bg-brandSoft"
                  >
                    Ir a Asignación de docentes
                  </Link>
                  {workflowTransitions.map((step) => (
                    <CommandForm
                      key={step.status}
                      action="transition-group"
                      label={step.label}
                      variant={step.variant}
                      target={{ groupId: group.id, nextStatus: step.status }}
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <h3 className="text-lg font-semibold text-ink">Materias del grupo</h3>
                  <p className="text-xs text-muted">
                    Define las materias y horas semanales planeadas antes de asignar docentes.
                  </p>
                </div>

                {!members.length ? (
                  <p className="text-sm text-muted">Todavía no hay materias en este grupo.</p>
                ) : (
                  <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle bg-card">
                    {members.map((m) => (
                      <li key={m.id} className="space-y-3 p-4">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <strong className="text-sm font-semibold text-ink">
                            {m.subjectCode} · {catalog.find((s) => s.id === m.subjectId)?.name ?? "Materia de catálogo"}
                          </strong>
                          <span className="text-xs font-semibold tabular-nums text-brand">
                            {m.plannedHoursHundredths / 100} h planeadas
                          </span>
                        </div>
                        <p className="text-xs text-muted">
                          Perfil requerido: {profileName(m.requiredProfileCode)}
                        </p>

                        {open && (
                          <details className="group/item border-t border-line-subtle pt-2.5">
                            <summary className="focus-ring inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold text-brand hover:bg-brandSoft">
                              <Settings2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              Gestionar materia {m.subjectCode}
                            </summary>
                            <div className="mt-3 space-y-4 rounded-lg border border-line-subtle bg-panel/60 p-3.5">
                              <CommandForm
                                action="adjust-subject-hours"
                                label="Guardar horas"
                                variant="primary"
                                target={{ groupId: group.id, subjectId: m.subjectId }}
                              >
                                <Hours value={m.plannedHoursHundredths / 100} />
                              </CommandForm>

                              {admin && (
                                <>
                                  <CommandForm
                                    action="set-subject-profile"
                                    label="Guardar perfil"
                                    variant="secondary"
                                    target={{ groupId: group.id, subjectId: m.subjectId }}
                                  >
                                    <Select
                                      label="Perfil específico"
                                      name="requiredProfileCode"
                                      optional
                                      value={m.requiredProfileCode ?? ""}
                                      options={profiles.profiles
                                        .filter((p) => p.active || p.code === m.requiredProfileCode)
                                        .map((p) => ({ id: p.code, name: p.name }))}
                                    />
                                  </CommandForm>
                                  <div className="border-t border-line pt-3">
                                    <CommandForm
                                      action="remove-group-subject"
                                      label="Retirar materia"
                                      confirm={`¿Retirar ${m.subjectCode} del grupo?`}
                                      danger
                                      target={{ groupId: group.id, subjectId: m.subjectId }}
                                    />
                                  </div>
                                </>
                              )}
                            </div>
                          </details>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                {open &&
                  (candidates.length ? (
                    <div className="rounded-lg border border-line-subtle bg-panel/60 p-4">
                      <p className="mb-3 text-sm font-semibold text-ink">Agregar materia al grupo</p>
                      <CommandForm
                        action="add-group-subject"
                        label="Agregar materia"
                        variant="primary"
                        target={{ groupId: group.id }}
                      >
                        <Select
                          name="subjectId"
                          label="Materia de la carrera"
                          options={candidates.map((s) => ({ id: s.id, name: `${s.code} · ${s.name}` }))}
                        />
                        <Hours />
                      </CommandForm>
                    </div>
                  ) : (
                    <p className="text-sm text-muted">
                      No hay otras materias activas de esta carrera disponibles para agregar.
                    </p>
                  ))}
              </div>

              <GroupAssignments
                actor={actor}
                group={group}
                classrooms={rooms.classrooms}
                subjects={members
                  .filter((m) => catalog.some((s) => s.id === m.subjectId && s.active))
                  .map((m) => ({
                    id: m.subjectId,
                    name: `${m.subjectCode} · ${catalog.find((s) => s.id === m.subjectId)?.name ?? "Materia"}`
                  }))}
              />

              {admin && (
                <div className="space-y-4 border-t border-line pt-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    {open ? (
                      <details className="min-w-0 flex-1 rounded-lg border border-line-subtle bg-panel/50 p-4">
                        <summary className="focus-ring cursor-pointer font-semibold text-ink">
                          Editar datos del grupo
                        </summary>
                        <div className="mt-4">
                          <CommandForm
                            action="update-group"
                            label="Guardar grupo"
                            variant="primary"
                            target={{ groupId: group.id }}
                            gridClassName="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
                          >
                            <GroupFields
                              group={group}
                              cycles={cycles.filter((c) => c.active || c.id === group.cycleId)}
                              rooms={rooms.classrooms.filter((r) => r.active || r.id === group.classroomId)}
                            />
                          </CommandForm>
                        </div>
                      </details>
                    ) : (
                      <div />
                    )}

                    <div className="flex flex-col items-start gap-2 rounded-lg border border-destructive/30 bg-panel/50 p-4 sm:items-end">
                      <p className="text-xs text-muted">
                        Al eliminar el grupo, sus asignaciones pasarán al historial de solo lectura.
                      </p>
                      <CommandForm
                        action="delete-group"
                        label="Eliminar grupo"
                        confirm={`¿Eliminar el grupo ${group.name}? Las asignaciones quedarán en el historial de solo lectura.`}
                        danger
                        target={{ groupId: group.id }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
