import { Input } from "@/components/ui/input";
import { MODALITIES, SHIFTS } from "@/domain/schedules/schedule-catalog";

type Option = { id: string; name: string };
const field = "grid min-w-0 max-w-full gap-1 text-sm font-medium text-ink";
export function Select({ label, name, options, value, optional = false, emptyLabel = "Sin especificar" }: { label: string; name: string; options: Option[]; value?: string; optional?: boolean; emptyLabel?: string }) {
  return <label className={field}>{label}<select aria-label={label} name={name} defaultValue={value} required={!optional}
    className="focus-ring min-h-10 max-w-full rounded-md border border-line bg-card px-2">
    {optional && <option value="">{emptyLabel}</option>}
    {options.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
  </select></label>;
}
export function TextField({ label, name, value, hint, required = true }: { label: string; name: string; value?: string; hint?: string; required?: boolean }) {
  return <label className={field}>{label}<Input name={name} defaultValue={value} placeholder={hint} required={required}/></label>;
}
export function Hours({ value }: { value?: number }) {
  return <label className={field}>Horas planeadas<Input name="hours" type="number" min="0" max="99" step="0.01" required defaultValue={value}/></label>;
}
export function GroupFields({ cycles, rooms, group }: { cycles: Option[]; rooms: Option[]; group?: {
  name: string; cycleId: string; quarter: number; modality: string; shift: string; classroomId: string | null
} }) {
  return <>
    <TextField label="Nombre del grupo" name="name" value={group?.name}/>
    <Select label="Ciclo escolar" name="cycleId" options={cycles} value={group?.cycleId}/>
    <label className={field}>Cuatrimestre<Input name="quarter" type="number" required min={1} max={12} defaultValue={group?.quarter ?? 1}/></label>
    <Select label="Modalidad" name="modality" options={MODALITIES.map(x => ({ id: x.value, name: x.label }))} value={group?.modality}/>
    <Select label="Turno" name="shift" options={SHIFTS.map(x => ({ id: x.value, name: x.label }))} value={group?.shift}/>
    <Select label="Aula" name="classroomId" optional options={rooms} value={group?.classroomId ?? ""}/>
  </>;
}
