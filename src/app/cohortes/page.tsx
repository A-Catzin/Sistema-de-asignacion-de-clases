import Link from "next/link";
import { redirect } from "next/navigation";
import { listCareers, listSubjects } from "@/application/academic/offer-service";
import { listCohortsForCareer, readCohort } from "@/application/cohorts/cohort-service";
import { planningDirectory } from "@/application/groups/planning-directory";
import { listClassrooms } from "@/application/schedules/schedule-service";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MODALITIES, SHIFTS } from "@/domain/schedules/schedule-catalog";
import { CommandForm } from "@/features/planning/command-form";
import { Select, TextField } from "@/features/planning/fields";
import { requireModuleAccess } from "@/lib/auth/server-scope";
import { isAdminRole } from "@/lib/auth/session-policy";

export const dynamic = "force-dynamic";
const section = "min-w-0 space-y-4 rounded-xl border border-line bg-card p-4 sm:p-6";
const link = "focus-ring font-medium text-brand underline underline-offset-4";
const status = { active: "Activa", completed: "Completada", archived: "Archivada" } as const;
const option = (items: readonly { value: string; label: string }[]) =>
  items.map(({ value, label }) => ({ id: value, name: label }));

export default async function CohortsPage({
  searchParams,
}: {
  searchParams: Promise<{ career?: string; cohort?: string }>;
}) {
  const scope = await requireModuleAccess("cohortes");
  if (!scope.ok) {
    if (scope.status === 403 && scope.reason === "module-blocked") redirect("/dashboard?notice=module-blocked");
    redirect(scope.status === 401 && scope.reason === "missing-session" ? "/login" : "/api/auth/clear");
  }
  const { actor } = scope;
  const params = await searchParams;
  const offered = await listCareers(actor);
  if (!offered.ok) throw new Error("No se pudieron consultar las carreras.");
  const career = offered.careers.find((row) => row.id === params.career) ?? offered.careers[0];
  const cohorts = career ? await listCohortsForCareer(actor, career.id) : [];
  const selected = cohorts.find((c) => c.id === params.cohort);
  const detail = selected ? (await readCohort(actor, selected.id)).body : null;
  const [catalog, directory, rooms] = await Promise.all([
    detail?.ok ? listSubjects(actor, { careerId: detail.cohort.careerId }) : null,
    detail?.ok && detail.cohort.status === "active" && !detail.cohort.initialGroupId
      ? planningDirectory(actor, detail.cohort.careerId)
      : null,
    detail?.ok && detail.cohort.status === "active" && !detail.cohort.initialGroupId ? listClassrooms(actor) : null,
  ]);
  const cohort = detail?.ok ? detail.cohort : null;
  const history = detail?.ok ? detail.history : [];
  const subjects = catalog?.ok ? catalog.subjects : [];
  const linked = new Set(history.filter((row) => row.groupId !== null).map((row) => row.subjectId));
  const manual = new Set(history.filter((row) => row.groupId === null).map((row) => row.subjectId));
  const earlier = cohort ? subjects.filter((s) => s.quarter < cohort.currentQuarter && !linked.has(s.id)) : [];
  const canCorrect = cohort?.status === "active" || isAdminRole(actor.role);
  const cycles = directory?.cycles.filter((c) => c.active) ?? [];
  return (
    <main className="mx-auto grid min-h-screen max-w-6xl content-start gap-5 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <p className="text-sm font-semibold text-brand">Coordinación académica</p>
          <h1 className="text-3xl font-bold text-ink">Cohortes e historial</h1>
          <p className="mt-2 text-sm text-muted">
            Consulta materias cursadas y crea el primer grupo de cada cohorte cuando corresponda.
          </p>
        </div>
        <Link className={link} href="/dashboard">
          Volver al panel
        </Link>
      </header>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(17rem,0.85fr)_minmax(0,1.8fr)]">
        <aside className={section}>
          <h2 className="text-lg font-semibold">Directorio de cohortes</h2>
          {career ? (
            <form className="grid gap-2" action="/cohortes">
              <Select label="Carrera" name="career" value={career.id} options={offered.careers} />
              <Button variant="secondary" type="submit">
                Filtrar cohortes
              </Button>
            </form>
          ) : (
            <p>No tienes carreras disponibles.</p>
          )}
          {!cohorts.length && <p className="text-sm text-muted">No hay cohortes en esta carrera.</p>}
          <ul className="divide-y divide-line">
            {cohorts.map((row) => (
              <li className="min-w-0 break-words py-2" key={row.id}>
                <Link
                  className={link}
                  aria-current={selected?.id === row.id ? "page" : undefined}
                  href={"/cohortes?" + new URLSearchParams({ career: row.careerId, cohort: row.id })}
                >
                  {row.name}
                </Link>
                <p className="text-xs text-muted">
                  Cuatrimestre {row.currentQuarter} · {status[row.status]}
                </p>
              </li>
            ))}
          </ul>
        </aside>
        <div className="grid min-w-0 gap-4">
          {career?.active && (
            <details className={section} open={!params.cohort || undefined}>
              <summary className="cursor-pointer font-semibold">Nueva cohorte</summary>
              <CommandForm action="create-cohort" label="Crear cohorte" target={{ careerId: career.id }}>
                <TextField label="Nombre de la cohorte" name="name" />
                <label className="grid gap-1 text-sm font-medium">
                  Cuatrimestre actual
                  <Input name="currentQuarter" type="number" min={1} max={12} defaultValue={1} required />
                </label>
                <Select label="Modalidad" name="modality" options={option(MODALITIES)} />
                <Select label="Turno" name="shift" options={option(SHIFTS)} />
              </CommandForm>
            </details>
          )}
          {params.cohort && !cohort && (
            <p role="status">
              {detail?.ok === false ? detail.error : "La cohorte no está disponible en esta carrera."}
            </p>
          )}
          {cohort && (
            <section className={section} key={cohort.id}>
              <header className="space-y-1">
                <p className="text-sm font-semibold text-brand">
                  {status[cohort.status]} · Cuatrimestre {cohort.currentQuarter}
                </p>
                <h2 className="break-words text-2xl font-bold">{cohort.name}</h2>
                <p className="text-sm text-muted">
                  {MODALITIES.find((m) => m.value === cohort.modality)?.label} ·{" "}
                  {SHIFTS.find((s) => s.value === cohort.shift)?.label}
                </p>
              </header>
              <h3 className="text-lg font-semibold">Historial de materias</h3>
              {!history.length && <p className="text-sm text-muted">No hay materias cursadas registradas.</p>}
              <ul className="divide-y divide-line" aria-label="Materias cursadas">
                {history.map((row) => (
                  <li className="break-words py-2 text-sm" key={row.id}>
                    {subjects.find((s) => s.id === row.subjectId)?.name ?? "Materia de catálogo"} · Cuatrimestre{" "}
                    {row.quarter} · {row.groupId ? "Ligada a un grupo" : "Manual"}
                  </li>
                ))}
              </ul>
              {canCorrect && earlier.length > 0 && catalog?.ok && (
                <CommandForm action="replace-manual-history" label="Guardar historial" target={{ cohortId: cohort.id }}>
                  <fieldset className="w-full min-w-0 space-y-2">
                    <legend className="text-sm font-semibold">Materias anteriores para el historial manual</legend>
                    <p className="text-xs text-muted">
                      Marca las materias que quieras conservar. Las ligadas a un grupo no cambian.
                    </p>
                    {earlier.map((s) => (
                      <label key={s.id} className="flex min-h-10 items-center gap-2 text-sm">
                        <input type="checkbox" name="subjectIds" value={s.id} defaultChecked={manual.has(s.id)} />
                        <span className="min-w-0 break-words">
                          {s.code} · {s.name}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                </CommandForm>
              )}
              <div className="space-y-3 border-t border-line pt-4">
                <h3 className="text-lg font-semibold">Grupo inicial</h3>
                {cohort.initialGroupId ? (
                  <Link
                    className={link}
                    href={
                      "/grupos?" +
                      new URLSearchParams({
                        career: cohort.careerId,
                        group: cohort.initialGroupId,
                      })
                    }
                  >
                    Consultar grupo inicial
                  </Link>
                ) : (
                  <p className="text-sm text-muted">Todavía no tiene un grupo inicial.</p>
                )}
                {!cohort.initialGroupId &&
                  cohort.status === "active" &&
                  (cycles.length && career?.active && rooms?.ok ? (
                    <CommandForm
                      action="create-group"
                      label="Crear grupo inicial"
                      target={{
                        careerId: cohort.careerId,
                        cohortGroupId: cohort.id,
                        modality: cohort.modality,
                        shift: cohort.shift,
                      }}
                    >
                      <TextField name="name" label="Nombre del grupo" />
                      <Select name="cycleId" label="Ciclo escolar" options={cycles} />
                      <label className="grid gap-1 text-sm font-medium">
                        Cuatrimestre
                        <Input
                          name="quarter"
                          type="number"
                          min={1}
                          max={12}
                          defaultValue={cohort.currentQuarter}
                          required
                        />
                      </label>
                      <Select
                        name="classroomId"
                        label="Aula"
                        optional
                        options={rooms.classrooms.filter((room) => room.active)}
                      />
                    </CommandForm>
                  ) : (
                    <p className="text-sm text-muted">Para crear el grupo, necesitas una carrera y un ciclo activos.</p>
                  ))}
              </div>
              {isAdminRole(actor.role) && cohort.status !== "archived" && (
                <div className="flex flex-wrap gap-3 border-t border-line pt-4">
                  {cohort.status === "active" && (
                    <CommandForm
                      action="transition-cohort"
                      label="Completar cohorte"
                      target={{ cohortId: cohort.id, status: "completed" }}
                      confirm="¿Completar esta cohorte?"
                    />
                  )}
                  <CommandForm
                    action="transition-cohort"
                    label="Archivar cohorte"
                    danger
                    target={{ cohortId: cohort.id, status: "archived" }}
                    confirm="¿Archivar esta cohorte?"
                  />
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
