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
}: {
  actor: NonNullable<ActorScope>;
  group: Group;
  subjects: Option[];
  classrooms: (Option & { active: boolean })[];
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
  return (
    <section aria-labelledby="assignments-heading" className="space-y-3 border-t border-line pt-4">
      <h3 id="assignments-heading" className="text-lg font-semibold text-ink">
        Asignaciones
      </h3>
      {!rows.length && <p className="text-sm text-muted">No hay asignaciones en este grupo.</p>}
      {canAssign && (
        <details className="space-y-3">
          <summary className="cursor-pointer font-semibold text-brand">Nueva asignación</summary>
          <AssignmentForm label="Crear asignación" target={{ action: "create", groupId: group.id }}>
            <AssignmentFields {...fields} />
          </AssignmentForm>
        </details>
      )}
      {canManage && !canAssign && (
        <p className="text-sm text-muted">
          Para asignar necesitas una materia activa, un docente disponible y un bloque compatible.
        </p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line">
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
              <li key={row.id} className="min-w-0 space-y-2 break-words py-3">
                <p className="font-semibold text-ink">{row.subjectCode ?? "Materia"}</p>
                <p className="text-sm">{row.teacherName ?? row.teacherId}</p>
                <p className="text-sm text-muted">
                  {slotLabel(row as Parameters<typeof slotLabel>[0])} · {row.assignedHoursHundredths / 100} h ·{" "}
                  {classrooms.find((c) => c.id === row.classroomId)?.name ??
                    (row.classroomId ? "Aula no disponible" : "Sin aula")}
                </p>
                {Array.isArray(row.moduleDates) && row.moduleDates.length > 0 && row.module > 0 && (
                  <p className="text-xs text-muted">Fechas: {row.moduleDates.join(", ")}</p>
                )}
                <p className="text-sm font-medium">{active ? "Activa" : "Cancelada"}</p>
                {active && scope && (
                  <div className="space-y-2">
                    {canAssign && (
                      <details className="space-y-2">
                        <summary className="cursor-pointer text-sm font-medium text-brand">Editar asignación</summary>
                        <AssignmentForm label="Guardar asignación" target={{ action: "update", ...mutation }}>
                          <AssignmentFields {...fields} current={current} />
                        </AssignmentForm>
                      </details>
                    )}
                    <AssignmentForm label="Cancelar asignación" target={{ action: "cancel", ...mutation }} />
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
