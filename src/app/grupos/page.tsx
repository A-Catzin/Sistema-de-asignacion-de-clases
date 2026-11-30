import Link from "next/link";
import { redirect } from "next/navigation";
import { readCycleAdvancement } from "@/application/cycles/cycle-advancement";
import { CycleControls } from "@/features/cycles/cycle-controls";
import { readCohort } from "@/application/cohorts/cohort-service";
import { listCareers, listSubjects, listTeacherProfiles } from "@/application/academic/offer-service";
import { getPlanningGroup, readDeletedGroupHistory } from "@/application/groups/planning-service";
import { planningDirectory } from "@/application/groups/planning-directory";
import { listClassrooms } from "@/application/schedules/schedule-service";
import { Button } from "@/components/ui/button";
import { GroupAssignments } from "@/features/assignments/group-assignments";
import { CommandForm } from "@/features/planning/command-form";
import { GroupFields, Hours, Select, TextField } from "@/features/planning/fields";
import { requireModuleAccess } from "@/lib/auth/server-scope";
import { isAdminRole } from "@/lib/auth/session-policy";

export const dynamic = "force-dynamic";
const box = "min-w-0 space-y-4 rounded-xl border border-line bg-card p-4 sm:p-6";
const title = "text-lg font-semibold text-ink";
const link = "focus-ring font-medium text-brand underline underline-offset-4";
const labels: Record<string, string> = { draft: "Borrador", review: "En revisión", final: "Finalizado", archived: "Archivado", active: "Activo", finalized: "Cerrado" };
type Search = Promise<Record<string, string | string[] | undefined>>;

export default async function GroupsPage({ searchParams }: { searchParams: Search }) {
  const scope = await requireModuleAccess("grupos");
  if (!scope.ok) {
    if (scope.status === 403 && scope.reason === "module-blocked") redirect("/dashboard?notice=module-blocked");
    redirect(scope.status === 401 && scope.reason === "missing-session" ? "/login" : "/api/auth/clear");
  }
  const actor = scope.actor, admin = isAdminRole(actor.role);
  const params = await searchParams;
  const value = (key: string) => typeof params[key] === "string" ? params[key] : "";
  const careerResult = await listCareers(actor);
  if (!careerResult.ok) throw new Error("No se pudieron consultar las carreras.");
  const careers = careerResult.careers;
  const career = careers.find(c => c.id === value("career")) ?? careers[0];
  const [directory, subjects, rooms, profiles] = await Promise.all([planningDirectory(actor, career?.id ?? ""),
    career ? listSubjects(actor, { careerId: career.id }) : null, listClassrooms(actor), listTeacherProfiles(actor)]);
  if ((subjects && !subjects.ok) || !rooms.ok || !profiles.ok) throw new Error("No se pudieron consultar los catálogos.");
  const { cycles, entries } = directory;
  const catalog = subjects?.subjects ?? [];
  const activeCycles = cycles.filter(c => c.active), activeRooms = rooms.classrooms.filter(r => r.active);
  const activeCycle = activeCycles[0];
  const cycleProgress = admin && activeCycle ? await readCycleAdvancement(actor, activeCycle.id) : null;
  const wantedHistory = value("history"), selectedId = wantedHistory || value("group");
  const selected = entries.find(e => e.id === selectedId && e.deleted === Boolean(wantedHistory));
  const detail = selected && !selected.deleted ? (await getPlanningGroup(actor, selected.id)).body : null;
  const past = selected?.deleted ? (await readDeletedGroupHistory(actor, selected.id)).body : null;
  const group = detail?.ok ? detail.group : null;
  const members = detail?.ok ? detail.subjects.filter(s => s.status === "active") : [];
  const open = group?.status === "draft" || group?.status === "review";
  const cohortDetail = group?.cohortGroupId ? (await readCohort(actor, group.cohortGroupId)).body : null;
  const taken = new Set(cohortDetail?.ok ? cohortDetail.history.map(entry => entry.subjectId) : []);
  const candidates = catalog.filter(s => s.active && !taken.has(s.id) && !members.some(m => m.subjectId === s.id));
  const cycleName = (id: string) => cycles.find(c => c.id === id)?.name ?? id;
  const q = value("q").trim().toLocaleLowerCase("es"), cycle = value("cycle");
  const found = entries.filter(e => (!cycle || e.cycleId === cycle) && e.name.toLocaleLowerCase("es").includes(q));
  const number = Number(value("page")), page = Math.min(Math.ceil(found.length / 25) || 1, Math.max(1, Number.isSafeInteger(number) ? number : 1));
  const url = (more: Record<string,string>) => "/grupos?" + new URLSearchParams({ career: career?.id ?? "", q, cycle, ...more });
  return <main className="mx-auto grid min-h-screen w-full max-w-6xl content-start gap-5 px-4 py-8 sm:px-6">
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
      <div><p className="text-sm font-semibold text-brand">Coordinación académica</p><h1 className="text-3xl font-bold text-ink">Planificación de grupos</h1>
        <p className="mt-2 text-sm text-muted">Prepara las materias y horas de cada grupo antes de asignar docentes.</p></div>
      <Link className={link} href="/dashboard">Volver al panel</Link>
    </header>
    <details className={box}><summary className="cursor-pointer font-semibold">Ciclos escolares ({cycles.length})</summary>
      {cycles.length ? <ul className="space-y-2">{cycles.map(c => <li key={c.id}><strong>{c.code} · {c.name}</strong> — {labels[c.status] ?? c.status}
        <p className="text-sm text-muted">Módulo 1: {c.module1.join(", ") || "Sin fechas"} · Módulo 2: {c.module2.join(", ") || "Sin fechas"}</p>
        {admin && (c.status === "draft" || (c.id === activeCycle?.id && cycleProgress)) &&
          <CycleControls cycleId={c.id} draft={c.status === "draft"}
            pendingElsewhere={cycleProgress?.status === "pending"} initial={c.id === activeCycle?.id ? cycleProgress : null}/>}
        </li>)}</ul> : <p>No hay ciclos registrados.</p>}
      {admin && <CommandForm action="create-cycle" label="Crear ciclo"><TextField name="code" label="Clave del ciclo"/><TextField name="name" label="Nombre del ciclo"/>
        <Select name="status" label="Estado inicial" options={[{ id: "draft", name: "Borrador" }, ...(!activeCycles.length ? [{ id: "active", name: "Activo" }] : [])]}/>
        <TextField name="module1Dates" label="Fechas del módulo 1" hint="AAAA-MM-DD, AAAA-MM-DD" required={false}/>
        <TextField name="module2Dates" label="Fechas del módulo 2" hint="AAAA-MM-DD, AAAA-MM-DD" required={false}/></CommandForm>}
    </details>
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(17rem,0.85fr)_minmax(0,1.8fr)]">
    <aside className={box}><h2 className={title}>Directorio de grupos</h2>
      {career ? <form className="grid gap-3" action="/grupos">
        <Select label="Carrera" name="career" options={careers} value={career.id}/>
        <Select label="Filtrar por ciclo" name="cycle" options={cycles} emptyLabel="Todos los ciclos" value={cycle} optional/>
        <TextField label="Buscar grupo" name="q" value={q} required={false}/><Button type="submit" variant="secondary">Filtrar grupos</Button>
      </form> : <p>No tienes carreras disponibles.</p>}
      <p className="text-sm text-muted">{found.length === 1 ? "1 grupo encontrado" : found.length + " grupos encontrados"}</p>
      <ul className="divide-y divide-line">{found.slice((page - 1) * 25, page * 25).map(e => <li key={e.id} className="py-2">
        <Link href={url({ [e.deleted ? "history" : "group"]: e.id, page: String(page) }) + "#ficha"} className={link} aria-current={selected === e ? "page" : undefined}>{e.name}</Link>
        <p className="text-xs text-muted">{cycleName(e.cycleId)} · {e.deleted ? "Historial de baja" : labels[e.status]}</p></li>)}</ul>
      {found.length > 25 && <nav className="flex justify-between" aria-label="Páginas de grupos">{page > 1 && <Link className={link} href={url({ page: String(page-1) })}>Anterior</Link>}
        <span>Página {page}</span>{page * 25 < found.length && <Link className={link} href={url({ page: String(page+1) })}>Siguiente</Link>}</nav>}
    </aside>
    <div className="grid min-w-0 gap-4">
      <details className={box} open={!selected || undefined}><summary className="cursor-pointer font-semibold">Nuevo grupo</summary>
        {career?.active && activeCycles.length ? <CommandForm action="create-group" label="Crear grupo" target={{ careerId: career.id }}>
          <GroupFields cycles={activeCycles} rooms={activeRooms}/></CommandForm> :
          <p>Para crear un grupo necesitas una carrera y un ciclo activos.</p>}
      </details>
      {selectedId && !selected && <p role="status">El grupo no está disponible en esta carrera.</p>}
      {past?.ok && <section id="ficha" className={box}><h2 className={title}>Historial de {past.group.name}</h2><p>Solo lectura · Baja: {String(past.group.deletedAtIso).slice(0,10)}</p>
        {past.assignments.length ? <ul>{past.assignments.map(a => <li key={a.id}>{a.subjectCode} · {a.teacherName ?? a.teacherId} · {a.assignedHoursHundredths / 100} h · {a.status === "active" ? "Activa antes de la baja" : "Cancelada"}</li>)}</ul> : <p>Sin asignaciones al momento de la baja.</p>}</section>}
      {group && <section id="ficha" className={box} key={group.id}><p className="text-sm font-semibold text-brand">{labels[group.status]} · {cycleName(group.cycleId)}</p>
        <h2 className="text-2xl font-bold">{group.name}</h2><p>{career?.name} · Cuatrimestre {group.quarter} · {group.modality.replace("_"," ")} · {group.shift}</p>
        <h3 className={title}>Materias del grupo</h3>
        {!members.length && <p>Todavía no hay materias en este grupo.</p>}
        <ul className="divide-y divide-line">{members.map(m => <li key={m.id} className="space-y-2 py-3">
          <strong>{m.subjectCode} · {catalog.find(s => s.id === m.subjectId)?.name ?? "Materia de catálogo"}</strong>
          <p className="text-sm">{m.plannedHoursHundredths / 100} h planeadas · Perfil: {m.requiredProfileCode ?? "Requisitos generales"}</p>
          {open && <details><summary className="cursor-pointer text-sm text-brand">Gestionar materia {m.subjectCode}</summary><div className="grid gap-3 py-2">
            <CommandForm action="adjust-subject-hours" label="Guardar horas" target={{ groupId: group.id, subjectId: m.subjectId }}><Hours value={m.plannedHoursHundredths / 100}/></CommandForm>
            {admin && <><CommandForm action="set-subject-profile" label="Guardar perfil" target={{ groupId: group.id, subjectId: m.subjectId }}>
              <Select label="Perfil específico" name="requiredProfileCode" optional value={m.requiredProfileCode ?? ""} options={profiles.profiles.filter(p => p.active || p.code === m.requiredProfileCode).map(p => ({ id: p.code, name: p.name }))}/></CommandForm>
              <CommandForm action="remove-group-subject" label="Retirar materia" confirm={"¿Retirar " + m.subjectCode + " del grupo?"} danger target={{ groupId: group.id, subjectId: m.subjectId }}/></>}
          </div></details>}</li>)}</ul>
        {open && (candidates.length ? <CommandForm action="add-group-subject" label="Agregar materia" target={{ groupId: group.id }}>
          <Select name="subjectId" label="Materia de la carrera" options={candidates.map(s => ({ id:s.id, name:s.code + " · " + s.name }))}/><Hours/></CommandForm>
          : <p className="text-sm text-muted">No hay otras materias activas de esta carrera disponibles para agregar.</p>)}
        <GroupAssignments actor={actor} group={group} classrooms={rooms.classrooms}
          subjects={members.filter(m => catalog.some(s => s.id === m.subjectId && s.active))
            .map(m => ({ id: m.subjectId, name: m.subjectCode + " · " + (catalog.find(s => s.id === m.subjectId)?.name ?? "Materia") }))}/>
        {admin && open && <details><summary className="cursor-pointer font-semibold">Editar datos del grupo</summary><CommandForm action="update-group" label="Guardar grupo" target={{ groupId: group.id }}>
          <GroupFields group={group} cycles={cycles.filter(c => c.active || c.id === group.cycleId)} rooms={rooms.classrooms.filter(r => r.active || r.id === group.classroomId)}/></CommandForm></details>}
        <div className="flex flex-wrap gap-3 border-t border-line pt-4">
          {(group.status === "draft" ? ["review"] : group.status === "review" ? (admin ? ["draft","final"] : ["draft"]) : group.status === "final" && admin ? ["archived"] : []).map(status =>
            <CommandForm key={status} action="transition-group" label={{ review:"Enviar a revisión", draft:"Volver a borrador", final:"Finalizar grupo", archived:"Archivar grupo" }[status]!} target={{ groupId: group.id, nextStatus: status }}/>)}
          {admin && <CommandForm action="delete-group" label="Eliminar grupo" confirm={"¿Eliminar el grupo " + group.name + "? Las asignaciones quedarán en el historial de solo lectura."} danger target={{ groupId: group.id }}/>}
        </div></section>}
    </div></div>
  </main>;
}
