import { CalendarPlus, Pencil } from "lucide-react";
import { listGroupAssignments } from "@/application/assignments/assignment-service";
import { listScheduleBlocks, listScheduleTemplates } from "@/application/schedules/schedule-service";
import { Input } from "@/components/ui/input";
import { isAdminRole } from "@/lib/auth/session-policy";
import {
  canMutateAssignment,
  type ActorScope,
  type GroupStatus,
  type Modality,
  type Shift,
} from "@/domain/auth/authorization-policy";
import {
  WEEKDAYS,
  formatMinutesToHhMm,
  modalityUsesModules,
  isValidModuleForModality,
} from "@/domain/schedules/schedule-catalog";
import { Select, TextField } from "@/features/planning/fields";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { AssignmentForm } from "./assignment-form";

type Option = { id: string; name: string };
type Group = { id: string; careerId: string; status: GroupStatus; modality: Modality; shift: Shift };
type Defaults = {
  subjectId?: string;
  teacherId?: string;
  scheduleBlockId?: string;
  explicitClassroomId?: string | null;
  assignedHoursHundredths?: number;
  specialDates?: string[];
};

function slotLabel(slot: { dayOfWeek: number; startMinute: number; endMinute: number; module: number }) {
  const day = WEEKDAYS.find((d) => d.value === slot.dayOfWeek)?.label ?? "Día sin especificar";
  const time =
    Number.isFinite(slot.startMinute) && Number.isFinite(slot.endMinute)
      ? `${formatMinutesToHhMm(slot.startMinute)}–${formatMinutesToHhMm(slot.endMinute)}`
      : "Sin bloque";
  return `${day} ${time}${slot.module > 0 ? ` · Módulo ${slot.module}` : ""}`;
}

async function teacherOptions(actor: NonNullable<ActorScope>) {
  const teachers = getAdminFirestore().collection("teachers");
  const docs =
    isAdminRole(actor.role)
      ? (await teachers.where("active", "==", true).get()).docs
      : await Promise.all(actor.teacherIds.map((id) => teachers.doc(id).get()));
  return docs
    .flatMap((doc) => {
      const data = doc.data();
      return data?.active === true && typeof data.name === "string" ? [{ id: doc.id, name: data.name }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

function AssignmentFields({
  subjects,
  teachers,
  blocks,
  rooms,
  modular,
  current = {},
}: {
  subjects: Option[];
  teachers: Option[];
  blocks: Option[];
  rooms: Option[];
  modular: boolean;
  current?: Defaults;
}) {
  const pick = (options: Option[], id: string | undefined, placeholder: string) => ({
    options: [{ id: "", name: placeholder }, ...options],
    value: id && options.some((o) => o.id === id) ? id : "",
  });
  const missingRoom = current.explicitClassroomId && !rooms.some((r) => r.id === current.explicitClassroomId);
  return (
    <>
      <Select label="Materia" name="subjectId" {...pick(subjects, current.subjectId, "Selecciona una materia")} />
      <Select label="Docente" name="teacherId" {...pick(teachers, current.teacherId, "Selecciona un docente")} />
      <Select
        label="Bloque"
        name="scheduleBlockId"
        {...pick(blocks, current.scheduleBlockId, "Selecciona un bloque")}
      />
      <label className="grid min-w-0 gap-1 text-sm font-medium text-ink">
        Horas asignadas
        <Input
          type="number"
          name="assignedHours"
          min="0.01"
          max="99"
          step="0.01"
          required
          defaultValue={current.assignedHoursHundredths == null ? undefined : current.assignedHoursHundredths / 100}
        />
      </label>
      <Select
        label="Aula"
        name="classroomId"
        options={
          missingRoom ? [{ id: current.explicitClassroomId!, name: "Aula anterior (inactiva)" }, ...rooms] : rooms
        }
        optional
        emptyLabel="Usar el aula del grupo"
        value={current.explicitClassroomId ?? ""}
      />
      {modular && (
        <div className="grid min-w-0 gap-1">
          <TextField
            label="Fechas especiales"
            name="specialDates"
            value={current.specialDates?.join(", ")}
            hint="AAAA-MM-DD, AAAA-MM-DD"
            required={false}
          />
          <p className="text-xs text-muted">Déjalo vacío para usar las fechas del ciclo.</p>
        </div>
      )}
    </>
  );
}

export async function GroupAssignments({
  actor,
  group,
  subjects,
  classrooms,
  defaultOpenCreate = false,
}: {
  actor: NonNullable<ActorScope>;
  group: Group;
  subjects: Option[];
  classrooms: (Option & { active: boolean })[];
  defaultOpenCreate?: boolean;
}) {
  const target = { careerId: group.careerId, groupStatus: group.status };
  const canManage = canMutateAssignment(actor, "cancel", target).ok;
  const [rows, teachers, blocksResult, templates] = await Promise.all([
    listGroupAssignments(actor, group.id),
    canManage ? teacherOptions(actor) : [],
    canManage ? listScheduleBlocks(actor, { includeInactive: false }) : null,
    canManage ? listScheduleTemplates(actor, { includeInactive: false }) : null,
  ]);
  const compatibleTemplates = new Set(
    templates?.ok
      ? templates.templates.filter((t) => t.modality === group.modality && t.shift === group.shift).map((t) => t.id)
      : [],
  );
  const blocks = blocksResult?.ok
    ? blocksResult.blocks
        .filter(
          (b) =>
            compatibleTemplates.has(b.templateId) &&
            b.modality === group.modality &&
            b.shift === group.shift &&
            isValidModuleForModality(group.modality, b.module),
        )
        .map((b) => ({ id: b.id, name: slotLabel(b) }))
    : [];
  const fields = {
    subjects,
    teachers,
    blocks,
    rooms: classrooms.filter((r) => r.active),
    modular: modalityUsesModules(group.modality),
  };
  const canAssign = canManage && subjects.length > 0 && teachers.length > 0 && blocks.length > 0;
  const activeCount = rows.filter((row) => row.status === "active").length;

  return (
    <section aria-labelledby="assignments-heading" className="space-y-4 border-t border-line pt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="assignments-heading" className="text-lg font-semibold text-ink">
            Asignaciones
          </h3>
          <p className="text-xs text-muted">
            {rows.length === 0
              ? "Asigna docentes, bloques horarios y aulas a las materias del grupo."
              : `${activeCount} activa${activeCount === 1 ? "" : "s"} de ${rows.length} registrada${rows.length === 1 ? "" : "s"}.`}
          </p>
        </div>
      </div>

      {canAssign && (
        <details open={defaultOpenCreate || undefined} className="rounded-lg border border-line-subtle bg-panel/60 p-4">
          <summary className="focus-ring inline-flex cursor-pointer list-none items-center gap-2 rounded-md border border-brand/30 bg-brandSoft px-3.5 py-2 text-sm font-semibold text-brand hover:bg-accent">
            <CalendarPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
            Nueva asignación
          </summary>
          <div className="mt-4">
            <AssignmentForm label="Crear asignación" target={{ action: "create", groupId: group.id }}>
              <AssignmentFields {...fields} />
            </AssignmentForm>
          </div>
        </details>
      )}

      {canManage && !canAssign && (
        <p className="rounded-md border border-line-subtle bg-panel px-3.5 py-2.5 text-sm text-muted">
          Para asignar necesitas una materia activa, un docente disponible y un bloque compatible.
        </p>
      )}

      {!rows.length ? (
        <p className="text-sm text-muted">No hay asignaciones en este grupo.</p>
      ) : (
        <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle bg-card">
          {rows.map((row) => {
            const active = row.status === "active";
            const scope = canManage && (isAdminRole(actor.role) || actor.teacherIds.includes(row.teacherId));
            const current: Defaults = {
              subjectId: row.subjectId,
              teacherId: row.teacherId,
              scheduleBlockId: row.scheduleBlockId,
              explicitClassroomId: row.explicitClassroomId,
              assignedHoursHundredths: row.assignedHoursHundredths,
              specialDates: row.moduleDateSource === "special_case" ? row.moduleDates : [],
            };
            const mutation = { groupId: group.id, assignmentId: row.id };
            return (
              <li
                key={row.id}
                className={
                  active
                    ? "min-w-0 space-y-2.5 break-words p-4"
                    : "min-w-0 space-y-2 break-words bg-panel/40 p-4 opacity-70"
                }
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-ink">{row.subjectCode ?? "Materia"}</p>
                      <span
                        className={
                          active
                            ? "inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                            : "inline-flex rounded-full border border-line bg-panel px-2.5 py-0.5 text-xs font-semibold text-muted"
                        }
                      >
                        {active ? "Activa" : "Cancelada"}
                      </span>
                    </div>
                    <p className="text-sm font-medium text-ink">{row.teacherName ?? row.teacherId}</p>
                    <p className="text-sm tabular-nums text-muted">
                      {slotLabel(row as Parameters<typeof slotLabel>[0])} · {row.assignedHoursHundredths / 100} h ·{" "}
                      {classrooms.find((c) => c.id === row.classroomId)?.name ??
                        (row.classroomId ? "Aula no disponible" : "Sin aula")}
                    </p>
                    {Array.isArray(row.moduleDates) && row.moduleDates.length > 0 && row.module > 0 && (
                      <p className="text-xs text-muted">Fechas: {row.moduleDates.join(", ")}</p>
                    )}
                  </div>
                </div>

                {active && scope && (
                  <div className="flex flex-wrap items-start justify-between gap-3 border-t border-line-subtle pt-3">
                    {canAssign && (
                      <details className="min-w-0 flex-1 space-y-3">
                        <summary className="focus-ring inline-flex cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-semibold text-brand hover:bg-brandSoft">
                          <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          Editar asignación
                        </summary>
                        <div className="rounded-lg border border-line-subtle bg-panel/60 p-3.5">
                          <AssignmentForm
                            label="Guardar asignación"
                            target={{ action: "update", ...mutation }}
                            variant="primary"
                          >
                            <AssignmentFields {...fields} current={current} />
                          </AssignmentForm>
                        </div>
                      </details>
                    )}
                    <AssignmentForm
                      label="Cancelar asignación"
                      target={{ action: "cancel", ...mutation }}
                      variant="ghost"
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
