"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Download, UserPlus } from "lucide-react";
import type { CoordinatorOption } from "@/application/teachers/teacher-service";
import { CsvImportPanel } from "@/components/csv-import-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { hundredthsToHours, type TeacherProfile } from "@/domain/academic/academic-offer";
import type { TeacherSummary } from "@/domain/teachers/teacher-catalog";
import { isAdminRole, type UserRole } from "@/lib/auth/session-policy";

type LoadFilter = "all" | "available" | "full";

function formatHours(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

function TeacherDirectoryRow({
  teacher,
  isAdmin,
  profiles,
  profileNameByCode,
  coordinators,
  isPending,
  onMutated,
  onError
}: Readonly<{
  teacher: TeacherSummary;
  isAdmin: boolean;
  profiles: readonly TeacherProfile[];
  profileNameByCode: ReadonlyMap<string, string>;
  coordinators: readonly CoordinatorOption[];
  isPending: boolean;
  onMutated: (message: string) => Promise<void>;
  onError: (message: string) => void;
}>) {
  const [maxHoursInput, setMaxHoursInput] = useState<string>(
    String(hundredthsToHours(teacher.maxHoursHundredths))
  );
  const [selectedProfiles, setSelectedProfiles] = useState<string[]>([
    ...teacher.availableProfileCodes
  ]);
  const [responsibleCoordId, setResponsibleCoordId] = useState<string>(
    teacher.responsibleCoordinatorId ?? ""
  );
  const [savingRow, setSavingRow] = useState(false);

  const assignedHours = hundredthsToHours(teacher.assignedHoursHundredths);
  const maxHours = hundredthsToHours(teacher.maxHoursHundredths);
  const availableHours = hundredthsToHours(teacher.availableHoursHundredths);
  const ratio = maxHours > 0 ? Math.min(100, Math.round((assignedHours / maxHours) * 100)) : 0;
  const isNearCapacity = ratio >= 85;

  async function patchTeacher(payload: Record<string, unknown>, successMessage: string) {
    setSavingRow(true);
    try {
      const res = await fetch(`/api/teachers/${teacher.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest"
        },
        body: JSON.stringify(payload)
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        onError(body?.error ?? "No se pudo actualizar el docente.");
        return;
      }
      await onMutated(successMessage);
    } finally {
      setSavingRow(false);
    }
  }

  return (
    <li>
      <details className="group open:bg-panel/25">
        <summary className="focus-ring grid cursor-pointer list-none gap-3 p-4 transition-colors hover:bg-panel/40 sm:p-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_auto] lg:items-center [&::-webkit-details-marker]:hidden">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-semibold text-ink">{teacher.name}</span>
              <span
                className={
                  teacher.active
                    ? "inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                    : "inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
                }
              >
                {teacher.active ? "Activo" : "Inactivo"}
              </span>
            </div>
            <p className="break-all text-sm text-muted">
              {teacher.email || "Sin correo registrado"}
            </p>
          </div>

          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm tabular-nums">
              <span className="font-semibold text-ink">
                {formatHours(assignedHours)} de {formatHours(maxHours)} h asignadas
              </span>
              <span
                className={
                  availableHours > 0
                    ? "text-xs font-semibold text-brand"
                    : "text-xs font-semibold text-amber-700 dark:text-amber-300"
                }
              >
                {formatHours(availableHours)} h disponibles
              </span>
            </div>

            <div
              aria-hidden="true"
              className="h-2.5 w-full overflow-hidden rounded-full bg-panel"
            >
              <div
                className={
                  isNearCapacity
                    ? "h-full rounded-full bg-amber-600 transition-all dark:bg-amber-400"
                    : "h-full rounded-full bg-brand transition-all"
                }
                style={{ width: `${ratio}%` }}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-1.5 text-xs font-semibold text-brand lg:pl-2">
            <span className="group-open:hidden">Ver detalle</span>
            <span className="hidden group-open:inline">Ocultar</span>
            <ChevronDown
              className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </div>
        </summary>

        <div className="space-y-5 border-t border-line-subtle px-4 pb-5 pt-4 sm:px-5">
          <div className="grid gap-4 md:grid-cols-3">
            <div className="min-w-0 space-y-1.5">
              <p className="text-xs font-semibold text-muted">Especialidades autorizadas</p>
              {teacher.availableProfileCodes.length === 0 ? (
                <p className="text-xs text-muted">Sin especialidades asignadas</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {teacher.availableProfileCodes.map((code) => (
                    <span
                      key={code}
                      className="inline-flex rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-ink"
                    >
                      {profileNameByCode.get(code) ?? code}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="min-w-0 space-y-1.5">
              <p className="text-xs font-semibold text-muted">Coordinaciones vinculadas</p>
              {teacher.coordinators.length === 0 ? (
                <p className="text-xs text-muted">Sin coordinación asignada</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {teacher.coordinators.map((coord) => (
                    <span
                      key={coord.id}
                      className="inline-flex items-center gap-1 rounded-md border border-line-subtle bg-card px-2 py-0.5 text-xs text-ink"
                    >
                      <span>{coord.name}</span>
                      {coord.isResponsible ? (
                        <span className="font-semibold text-brand">(Responsable)</span>
                      ) : null}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="min-w-0 space-y-1.5">
              <p className="text-xs font-semibold text-muted">Desglose de carga activa</p>
              {teacher.loadBreakdown.length === 0 ? (
                <p className="text-xs text-muted">Sin clases asignadas todavía.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {teacher.loadBreakdown.map((bucket) => (
                    <span
                      key={bucket.coordinatorId ?? "__unassigned__"}
                      className={
                        bucket.isOwnScope
                          ? "inline-flex rounded-md border border-line-subtle bg-brandSoft px-2 py-0.5 text-xs font-semibold tabular-nums text-brand"
                          : "inline-flex rounded-md border border-line bg-card px-2 py-0.5 text-xs tabular-nums text-muted"
                      }
                    >
                      {bucket.coordinatorName}:{" "}
                      {formatHours(hundredthsToHours(bucket.assignedHoursHundredths))} h
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-3">
            <span className="text-xs text-muted">
              Descarga todas las clases activas de este docente en formato CSV.
            </span>
            <a
              href={`/api/csv/export?kind=teacher-schedule&teacherId=${encodeURIComponent(teacher.id)}`}
              download
              className="focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-ink hover:bg-brandSoft"
            >
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Descargar horario CSV
            </a>
          </div>

          <div className="space-y-4 border-t border-line-subtle pt-4">
            <div className="grid gap-4 md:grid-cols-[12rem_minmax(0,1fr)]">
              {isAdmin ? (
                <label className="grid content-start gap-1.5 text-sm font-semibold text-ink">
                  Tope semanal (h)
                  <Input
                    max={99}
                    min={assignedHours}
                    step="0.5"
                    type="number"
                    value={maxHoursInput}
                    onChange={(event) => setMaxHoursInput(event.target.value)}
                  />
                </label>
              ) : (
                <dl className="text-sm">
                  <dt className="font-semibold text-ink">Tope semanal (h)</dt>
                  <dd className="mt-1 text-muted">{formatHours(maxHours)} h · Solo lectura</dd>
                </dl>
              )}

              <fieldset className="min-w-0">
                <legend className="text-sm font-semibold text-ink">
                  Especialidades que puede impartir
                </legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {profiles.length === 0 ? (
                    <span className="text-xs text-muted">
                      No hay especialidades registradas en Oferta académica.
                    </span>
                  ) : (
                    profiles.map((profile) => {
                      const checked = selectedProfiles.includes(profile.code);
                      return (
                        <label
                          key={profile.code}
                          className={
                            checked
                              ? "inline-flex cursor-pointer items-center gap-2 rounded-md border border-brand bg-brandSoft px-3 py-1.5 text-xs font-semibold text-brand"
                              : "inline-flex cursor-pointer items-center gap-2 rounded-md border border-line bg-card px-3 py-1.5 text-xs font-medium text-ink hover:bg-brandSoft/50"
                          }
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(event) => {
                              setSelectedProfiles((current) =>
                                event.target.checked
                                  ? [...current, profile.code]
                                  : current.filter((item) => item !== profile.code)
                              );
                            }}
                          />
                          <span>{profile.name}</span>
                        </label>
                      );
                    })
                  )}
                </div>
              </fieldset>
            </div>

            <div>
              <Button
                disabled={isPending || savingRow}
                type="button"
                variant="primary"
                onClick={() =>
                  void patchTeacher(
                    {
                      ...(isAdmin ? { maxHours: Number(maxHoursInput) } : {}),
                      availableProfileCodes: selectedProfiles
                    },
                    isAdmin ? "Horas máximas y especialidades guardadas." : "Especialidades guardadas."
                  )
                }
              >
                {isAdmin ? "Guardar cambios" : "Guardar especialidades"}
              </Button>
            </div>
          </div>

          {isAdmin ? (
            <div className="flex flex-wrap items-end justify-between gap-4 border-t border-line-subtle pt-4">
              {coordinators.length > 0 ? (
                <div className="flex flex-wrap items-end gap-2">
                  <label className="grid gap-1 text-xs font-semibold text-ink">
                    Coordinador responsable
                    <select
                      aria-label={`Coordinador responsable de ${teacher.name}`}
                      value={responsibleCoordId}
                      onChange={(event) => setResponsibleCoordId(event.target.value)}
                      className="focus-ring min-h-10 rounded-md border border-input bg-card px-3 py-2 text-sm font-normal text-foreground"
                    >
                      <option value="">Sin responsable</option>
                      {coordinators.map((coord) => (
                        <option key={coord.id} value={coord.id}>
                          {coord.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button
                    disabled={isPending || savingRow}
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      void patchTeacher(
                        {
                          name: teacher.name,
                          email: teacher.email ?? "",
                          notes: teacher.notes ?? "",
                          maxHours,
                          active: teacher.active,
                          responsibleCoordinatorId: responsibleCoordId || null,
                          coordinatorIds: Array.from(
                            new Set([
                              ...teacher.coordinators.map((item) => item.id),
                              ...(responsibleCoordId ? [responsibleCoordId] : [])
                            ])
                          ),
                          availableProfileCodes: [...teacher.availableProfileCodes]
                        },
                        "Coordinador responsable actualizado."
                      )
                    }
                  >
                    Asignar
                  </Button>
                </div>
              ) : null}

              <Button
                disabled={isPending || savingRow}
                type="button"
                variant="ghost"
                onClick={() =>
                  void patchTeacher(
                    {
                      name: teacher.name,
                      email: teacher.email ?? "",
                      notes: teacher.notes ?? "",
                      maxHours,
                      active: !teacher.active,
                      responsibleCoordinatorId: teacher.responsibleCoordinatorId ?? "",
                      coordinatorIds: teacher.coordinators.map((item) => item.id),
                      availableProfileCodes: [...teacher.availableProfileCodes]
                    },
                    teacher.active ? "Docente desactivado." : "Docente reactivado."
                  )
                }
              >
                {teacher.active ? "Desactivar docente" : "Reactivar docente"}
              </Button>
            </div>
          ) : null}
        </div>
      </details>
    </li>
  );
}

export function TeachersPanel({
  actorRole,
  initialTeachers,
  initialProfiles,
  coordinators
}: Readonly<{
  actorRole: UserRole;
  initialTeachers: readonly TeacherSummary[];
  initialProfiles: readonly TeacherProfile[];
  coordinators: readonly CoordinatorOption[];
}>) {
  const router = useRouter();
  const [teachers, setTeachers] = useState<TeacherSummary[]>([...initialTeachers]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loadFilter, setLoadFilter] = useState<LoadFilter>("all");
  const [newProfileCodes, setNewProfileCodes] = useState<string[]>([]);
  const [newCoordinatorIds, setNewCoordinatorIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [isPending, startTransition] = useTransition();

  const isAdmin = isAdminRole(actorRole);

  const profileNameByCode = useMemo(
    () => new Map(initialProfiles.map((profile) => [profile.code, profile.name])),
    [initialProfiles]
  );

  async function refreshTeachers(message?: string) {
    const res = await fetch("/api/teachers", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { teachers: TeacherSummary[] };
      setTeachers(data.teachers);
    }
    router.refresh();
    if (message) {
      setFeedback({ kind: "success", text: message });
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const visibleTeachers = teachers.filter((teacher) => {
    if (loadFilter === "available" && teacher.availableHoursHundredths <= 0) {
      return false;
    }
    if (loadFilter === "full" && teacher.availableHoursHundredths > 0) {
      return false;
    }
    if (!normalizedQuery) return true;
    return (
      teacher.name.toLowerCase().includes(normalizedQuery) ||
      (teacher.email ?? "").toLowerCase().includes(normalizedQuery) ||
      teacher.availableProfileCodes.some(
        (code) =>
          code.toLowerCase().includes(normalizedQuery) ||
          (profileNameByCode.get(code) ?? "").toLowerCase().includes(normalizedQuery)
      ) ||
      teacher.coordinators.some((coord) => coord.name.toLowerCase().includes(normalizedQuery))
    );
  });

  const availableCount = teachers.filter((t) => t.availableHoursHundredths > 0).length;
  const fullCount = teachers.length - availableCount;

  return (
    <div className="space-y-5">
      {feedback ? (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={
            feedback.kind === "error"
              ? "rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
              : "rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
          }
        >
          {feedback.text}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <details
          open={teachers.length === 0 || undefined}
          className="group rounded-xl border border-line bg-card p-5 shadow-subtle"
        >
          <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-3 rounded-md">
            <span className="inline-flex items-center gap-2 text-base font-semibold text-ink">
              <UserPlus className="h-4 w-4 text-brand" aria-hidden="true" />
              Registrar nuevo docente
            </span>
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
              Mostrar formulario
              <ChevronDown
                className="h-4 w-4 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </span>
          </summary>

          <p className="mt-2 text-sm text-muted">
            {isAdmin
              ? "Registra el nombre, tope semanal de horas, coordinador responsable y especialidades autorizadas."
              : "Da de alta un docente con tope inicial de 20 h semanales (ajustable por Administración). Si ya existe en otra carrera, se vinculará automáticamente a tu coordinación."}
          </p>

          <form
            className="mt-4 grid gap-4 sm:grid-cols-2"
            onSubmit={(event) => {
              event.preventDefault();
              const formElement = event.currentTarget;
              const form = new FormData(formElement);
              setFeedback(null);

              startTransition(async () => {
                const responsibleCoordinatorId = isAdmin
                  ? String(form.get("responsibleCoordinatorId") ?? "").trim() || null
                  : null;
                const res = await fetch("/api/teachers", {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "X-Requested-With": "XMLHttpRequest"
                  },
                  body: JSON.stringify({
                    name: String(form.get("name") ?? ""),
                    email: String(form.get("email") ?? ""),
                    maxHours: isAdmin ? Number(form.get("maxHours") ?? 20) : 20,
                    ...(isAdmin
                      ? {
                          responsibleCoordinatorId,
                          coordinatorIds: newCoordinatorIds
                        }
                      : {}),
                    availableProfileCodes: newProfileCodes,
                    active: true
                  })
                });
                const payload = (await res.json().catch(() => null)) as {
                  error?: string;
                  linkedExisting?: boolean;
                } | null;
                if (!res.ok) {
                  setFeedback({
                    kind: "error",
                    text: payload?.error ?? "No se pudo registrar el docente."
                  });
                  return;
                }
                formElement.reset();
                setNewProfileCodes([]);
                setNewCoordinatorIds([]);
                await refreshTeachers(
                  payload?.linkedExisting
                    ? "Docente existente vinculado a tu coordinación."
                    : "Docente registrado correctamente."
                );
              });
            }}
          >
            <label className="grid gap-1 text-sm font-semibold text-ink">
              Nombre completo
              <Input name="name" placeholder="Dra. Ana Pérez" required type="text" />
            </label>
            <label className="grid gap-1 text-sm font-semibold text-ink">
              Correo institucional (opcional)
              <Input name="email" placeholder="ana@institucion.edu" type="email" />
            </label>
            {isAdmin ? (
              <>
                <label className="grid gap-1 text-sm font-semibold text-ink">
                  Tope semanal de horas
                  <Input
                    defaultValue={20}
                    max={99}
                    min={0}
                    name="maxHours"
                    required
                    step="0.5"
                    type="number"
                  />
                </label>
                <label className="grid gap-1 text-sm font-semibold text-ink">
                  Coordinador responsable
                  <select
                    name="responsibleCoordinatorId"
                    defaultValue=""
                    className="focus-ring flex min-h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-normal text-foreground"
                  >
                    <option value="">Sin responsable</option>
                    {coordinators.map((coord) => (
                      <option key={coord.id} value={coord.id}>
                        {coord.name}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : null}

            {isAdmin && coordinators.length > 0 ? (
              <fieldset className="sm:col-span-2">
                <legend className="text-sm font-semibold text-ink">
                  Coordinaciones que comparten al docente
                </legend>
                <div className="mt-2 flex flex-wrap gap-2">
                  {coordinators.map((coord) => {
                    const checked = newCoordinatorIds.includes(coord.id);
                    return (
                      <label
                        key={coord.id}
                        className={
                          checked
                            ? "inline-flex cursor-pointer items-center gap-2 rounded-md border border-brand bg-brandSoft px-3 py-1.5 text-xs font-semibold text-brand"
                            : "inline-flex cursor-pointer items-center gap-2 rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-medium text-ink"
                        }
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => {
                            setNewCoordinatorIds((current) =>
                              event.target.checked
                                ? [...current, coord.id]
                                : current.filter((id) => id !== coord.id)
                            );
                          }}
                        />
                        <span>{coord.name}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}

            <fieldset className="sm:col-span-2">
              <legend className="text-sm font-semibold text-ink">
                Especialidades que puede impartir
              </legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {initialProfiles.length === 0 ? (
                  <span className="text-xs text-muted">
                    Registra especialidades primero en Oferta académica.
                  </span>
                ) : (
                  initialProfiles.map((profile) => {
                    const checked = newProfileCodes.includes(profile.code);
                    return (
                      <label
                        key={profile.code}
                        className={
                          checked
                            ? "inline-flex cursor-pointer items-center gap-2 rounded-md border border-brand bg-brandSoft px-3 py-1.5 text-xs font-semibold text-brand"
                            : "inline-flex cursor-pointer items-center gap-2 rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-medium text-ink"
                        }
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(event) => {
                            setNewProfileCodes((current) =>
                              event.target.checked
                                ? [...current, profile.code]
                                : current.filter((code) => code !== profile.code)
                            );
                          }}
                        />
                        <span>{profile.name}</span>
                      </label>
                    );
                  })
                )}
              </div>
            </fieldset>

            <div className="sm:col-span-2">
              <Button disabled={isPending} type="submit" variant="primary">
                Guardar docente
              </Button>
            </div>
          </form>
        </details>

        <CsvImportPanel
          kind="teachers"
          title="Importar docentes desde CSV"
          columnsHint="Columnas: Nombre, Correo, HorasMaximas (solo Administración), Especialidades (separadas por |) y Notas."
          onImported={() => refreshTeachers()}
        />
      </div>

      <section className="rounded-xl border border-line bg-card shadow-subtle">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line p-4 sm:p-5">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-ink">
              Docentes registrados ({visibleTeachers.length})
            </h2>
            <p className="text-sm text-muted">
              {isAdmin
                ? "Vista general de disponibilidad, especialidades y carga por coordinación."
                : "Docentes vinculados a tu coordinación con su disponibilidad total activa."}
            </p>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <Input
              aria-label="Buscar docente, perfil o coordinador"
              className="w-full sm:w-64"
              placeholder="Buscar por nombre, especialidad..."
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            <a
              href="/api/csv/export?kind=teachers"
              download
              className="focus-ring inline-flex min-h-10 items-center gap-1.5 rounded-md border border-line bg-panel px-3 py-2 text-xs font-semibold text-ink hover:bg-brandSoft"
            >
              <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Descargar CSV
            </a>
          </div>

          <div
            role="group"
            aria-label="Filtrar por disponibilidad"
            className="flex w-full flex-wrap items-center gap-2"
          >
            {(
              [
                { id: "all", label: `Todos (${teachers.length})` },
                { id: "available", label: `Con disponibilidad (${availableCount})` },
                { id: "full", label: `Carga completa (${fullCount})` }
              ] as const
            ).map((option) => {
              const active = loadFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setLoadFilter(option.id)}
                  className={
                    active
                      ? "focus-ring min-h-9 rounded-full border border-brand bg-brandSoft px-3.5 py-1 text-xs font-semibold text-brand"
                      : "focus-ring min-h-9 rounded-full border border-line bg-panel px-3.5 py-1 text-xs font-medium text-ink hover:bg-brandSoft/60"
                  }
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {visibleTeachers.length === 0 ? (
          <p className="p-5 text-sm text-muted">
            No hay docentes que coincidan con la búsqueda o el filtro actual.
          </p>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {visibleTeachers.map((teacher) => (
              <TeacherDirectoryRow
                key={`${teacher.id}-${teacher.updatedAtIso}`}
                coordinators={coordinators}
                isAdmin={isAdmin}
                isPending={isPending}
                profileNameByCode={profileNameByCode}
                profiles={initialProfiles}
                teacher={teacher}
                onError={(message) => setFeedback({ kind: "error", text: message })}
                onMutated={(message) => refreshTeachers(message)}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
