"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Layers, Pencil, Plus, Trash2, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isTeacherCompatibleWithRequirements } from "@/domain/academic/academic-offer";
import type { GroupStatus, Modality, Shift } from "@/domain/auth/authorization-policy";
import {
  formatMinutesToHhMm,
  MODALITIES,
  SHIFTS,
  WEEKDAYS,
} from "@/domain/schedules/schedule-catalog";
import {
  buildEscolarizadoTimeline,
  buildMaestriasLayout,
  buildModularPanels,
  resolveBannerClassroom,
  resolveCuadroTemplate,
  type CuadroTemplateKind,
  type ScheduleCuadroMeta,
  type ScheduleCuadroRow,
} from "@/features/schedules/schedule-cuadro";

export type BoardCareer = { id: string; code: string; name: string };
export type BoardGroup = {
  id: string;
  name: string;
  careerId: string;
  cycleName: string | null;
  quarter: number;
  modality: Modality;
  shift: Shift;
  status: GroupStatus;
  classroomId: string | null;
  classroomName: string | null;
};
export type BoardGroupSubject = {
  groupId: string;
  subjectId: string;
  subjectCode: string;
  plannedHoursHundredths: number;
  requiredProfileCode: string | null;
};
export type BoardSubject = {
  id: string;
  careerId: string;
  code: string;
  name: string;
  defaultHoursHundredths: number;
  requiredProfileCodes: string[];
};
export type BoardTeacher = {
  id: string;
  name: string;
  email: string | null;
  assignedHoursHundredths: number;
  maxHoursHundredths: number;
  availableHoursHundredths: number;
  profileCodes: string[];
};
export type BoardBlock = {
  id: string;
  templateId: string;
  modality: Modality;
  shift: Shift;
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  module: 0 | 1 | 2;
  label: string;
};
export type BoardAssignment = {
  id: string;
  isOwnCareer: boolean;
  careerCode: string;
  careerName: string;
  groupId: string;
  groupName: string;
  groupStatus: GroupStatus;
  groupModality: Modality;
  groupShift: Shift;
  careerId: string;
  subjectId: string;
  subjectCode: string;
  subjectName: string;
  teacherId: string;
  teacherName: string;
  scheduleBlockId: string;
  classroomId: string | null;
  explicitClassroomId: string | null;
  classroomName: string | null;
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  module: 0 | 1 | 2;
  assignedHoursHundredths: number;
};

type SlotEditorState =
  | {
      kind: "create";
      slotKey: string;
      slotTitle: string;
      dayOfWeek: number;
      startMinute: number;
      endMinute: number;
      module: 0 | 1 | 2;
      matchedBlockId: string | null;
      defaultGroupId: string;
      defaultTeacherId: string;
    }
  | {
      kind: "edit";
      slotKey: string;
      slotTitle: string;
      assignment: BoardAssignment;
    };

type TimeInterval = { key: string; startMinute: number; endMinute: number };

const STATUS_LABELS: Record<GroupStatus, string> = {
  draft: "Borrador",
  review: "En revisión",
  final: "Finalizado",
  archived: "Archivado",
};

function statusBadgeClass(status: GroupStatus): string {
  switch (status) {
    case "final":
      return "inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200";
    case "review":
      return "inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200";
    case "archived":
      return "inline-flex items-center rounded-full border border-line bg-panel px-2 py-0.5 text-[11px] font-semibold text-muted";
    default:
      return "inline-flex items-center rounded-full border border-line-subtle bg-brandSoft px-2 py-0.5 text-[11px] font-semibold text-brand";
  }
}

function formatHours(hundredths: number): string {
  const value = hundredths / 100;
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

function formatRange(startMinute: number, endMinute: number): string {
  return `${formatMinutesToHhMm(startMinute)}–${formatMinutesToHhMm(endMinute)}`;
}

function modalityLabel(modality: Modality): string {
  return MODALITIES.find((m) => m.value === modality)?.label ?? modality;
}

function shiftLabel(shift: Shift): string {
  return SHIFTS.find((s) => s.value === shift)?.label ?? shift;
}

function dayLabel(dayOfWeek: number): string {
  return WEEKDAYS.find((d) => d.value === dayOfWeek)?.label ?? "Sábado";
}

function toCuadroRow(assignment: BoardAssignment): ScheduleCuadroRow {
  return {
    subjectCode: assignment.subjectCode,
    subjectName: assignment.subjectName,
    teacherName: assignment.teacherName,
    classroomName: assignment.classroomName,
    dayOfWeek: assignment.dayOfWeek,
    startMinute: assignment.startMinute,
    endMinute: assignment.endMinute,
    module: assignment.module,
    moduleDates: [],
    group: {
      id: assignment.groupId,
      name: assignment.groupName,
      status: assignment.groupStatus,
    },
  };
}

function collectSortedIntervals(
  items: ReadonlyArray<{ startMinute: number; endMinute: number }>,
): TimeInterval[] {
  const map = new Map<string, TimeInterval>();
  for (const item of items) {
    const key = `${item.startMinute}-${item.endMinute}`;
    if (!map.has(key)) {
      map.set(key, { key, startMinute: item.startMinute, endMinute: item.endMinute });
    }
  }
  return [...map.values()].sort(
    (a, b) => a.startMinute - b.startMinute || a.endMinute - b.endMinute,
  );
}

export function InteractiveAssignmentsBoard({
  careers,
  groups,
  groupSubjects,
  subjects,
  teachers,
  profiles,
  classrooms,
  blocks,
  assignments,
  initialMode,
  initialSelectedId,
  initialCareerId,
}: Readonly<{
  careers: readonly BoardCareer[];
  groups: readonly BoardGroup[];
  groupSubjects: readonly BoardGroupSubject[];
  subjects: readonly BoardSubject[];
  teachers: readonly BoardTeacher[];
  profiles: readonly { code: string; name: string }[];
  classrooms: readonly { id: string; name: string }[];
  blocks: readonly BoardBlock[];
  assignments: readonly BoardAssignment[];
  initialMode: "groups" | "teachers";
  initialSelectedId: string | null;
  initialCareerId: string;
}>) {
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();

  const [mode, setMode] = useState<"groups" | "teachers">(initialMode);
  const [careerFilter, setCareerFilter] = useState<string>(initialCareerId);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [onlyOpenGroups, setOnlyOpenGroups] = useState<boolean>(false);

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(
    initialMode === "groups" ? initialSelectedId : null,
  );
  const [selectedTeacherId, setSelectedTeacherId] = useState<string | null>(
    initialMode === "teachers" ? initialSelectedId : null,
  );

  const [editor, setEditor] = useState<SlotEditorState | null>(null);
  const editorSectionRef = useRef<HTMLElement | null>(null);
  const [formGroupId, setFormGroupId] = useState<string>("");
  const [formSubjectId, setFormSubjectId] = useState<string>("");
  const [formTeacherId, setFormTeacherId] = useState<string>("");
  const [formBlockId, setFormBlockId] = useState<string>("");
  const [formHours, setFormHours] = useState<string>("1.5");
  const [formClassroomId, setFormClassroomId] = useState<string>("");
  const [saving, setSaving] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "warning" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (editor && typeof editorSectionRef.current?.scrollIntoView === "function") {
      editorSectionRef.current.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [editor]);

  const profileNameByCode = useMemo(
    () => new Map(profiles.map((p) => [p.code, p.name])),
    [profiles],
  );
  const careerNameById = useMemo(
    () => new Map(careers.map((c) => [c.id, c.name])),
    [careers],
  );

  const normalizedSearch = searchQuery.trim().toLocaleLowerCase("es");

  const visibleGroups = useMemo(() => {
    const statusOrder = (s: GroupStatus) =>
      s === "draft" ? 0 : s === "review" ? 1 : s === "final" ? 2 : 3;
    return groups
      .filter((g) => {
        if (careerFilter && g.careerId !== careerFilter) return false;
        if (onlyOpenGroups && g.status !== "draft" && g.status !== "review") return false;
        if (!normalizedSearch) return true;
        return (
          g.name.toLocaleLowerCase("es").includes(normalizedSearch) ||
          (careerNameById.get(g.careerId) ?? "").toLocaleLowerCase("es").includes(normalizedSearch)
        );
      })
      .sort((a, b) => statusOrder(a.status) - statusOrder(b.status) || a.name.localeCompare(b.name, "es"));
  }, [groups, careerFilter, onlyOpenGroups, normalizedSearch, careerNameById]);

  const visibleTeachers = useMemo(() => {
    return teachers.filter((t) => {
      if (!normalizedSearch) return true;
      return (
        t.name.toLocaleLowerCase("es").includes(normalizedSearch) ||
        t.profileCodes.some((code) =>
          (profileNameByCode.get(code) ?? code).toLocaleLowerCase("es").includes(normalizedSearch),
        )
      );
    });
  }, [teachers, normalizedSearch, profileNameByCode]);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) ?? null,
    [groups, selectedGroupId],
  );
  const selectedTeacher = useMemo(
    () => teachers.find((t) => t.id === selectedTeacherId) ?? null,
    [teachers, selectedTeacherId],
  );

  const groupAssignmentsList = useMemo(
    () => (selectedGroup ? assignments.filter((a) => a.groupId === selectedGroup.id) : []),
    [assignments, selectedGroup],
  );

  const teacherAssignmentsAll = useMemo(
    () => (selectedTeacher ? assignments.filter((a) => a.teacherId === selectedTeacher.id) : []),
    [assignments, selectedTeacher],
  );

  function findBlockForGroupSlot(
    group: BoardGroup,
    dayOfWeek: number,
    startMinute: number,
    endMinute: number,
    moduleValue: 0 | 1 | 2,
  ): BoardBlock | null {
    const exact = blocks.find(
      (b) =>
        b.modality === group.modality &&
        b.shift === group.shift &&
        b.dayOfWeek === dayOfWeek &&
        b.startMinute === startMinute &&
        b.endMinute === endMinute &&
        b.module === moduleValue,
    );
    if (exact) return exact;
    if (dayOfWeek !== 6) return null;
    return (
      blocks.find(
        (b) =>
          b.modality === group.modality &&
          b.shift === group.shift &&
          b.startMinute === startMinute &&
          b.endMinute === endMinute &&
          b.module === moduleValue,
      ) ?? null
    );
  }

  function hasCatalogBlockForSlot(
    dayOfWeek: number,
    startMinute: number,
    endMinute: number,
    moduleValue: 0 | 1 | 2,
  ): boolean {
    if (dayOfWeek <= 5) {
      return blocks.some(
        (b) =>
          b.dayOfWeek === dayOfWeek &&
          b.startMinute === startMinute &&
          b.endMinute === endMinute &&
          b.module === moduleValue,
      );
    }
    return blocks.some(
      (b) =>
        b.startMinute === startMinute &&
        b.endMinute === endMinute &&
        b.module === moduleValue &&
        (b.dayOfWeek === 6 || b.module > 0),
    );
  }

  function findCompatibleOpenGroupsForSlot(
    dayOfWeek: number,
    startMinute: number,
    endMinute: number,
    moduleValue: 0 | 1 | 2,
  ): BoardGroup[] {
    return groups.filter((g) => {
      if (g.status !== "draft" && g.status !== "review") return false;
      if (careerFilter && g.careerId !== careerFilter) return false;
      return Boolean(findBlockForGroupSlot(g, dayOfWeek, startMinute, endMinute, moduleValue));
    });
  }

  function findCompatibleClosedGroupsForSlot(
    dayOfWeek: number,
    startMinute: number,
    endMinute: number,
    moduleValue: 0 | 1 | 2,
  ): BoardGroup[] {
    return groups.filter((g) => {
      if (g.status !== "final" && g.status !== "archived") return false;
      if (careerFilter && g.careerId !== careerFilter) return false;
      return Boolean(findBlockForGroupSlot(g, dayOfWeek, startMinute, endMinute, moduleValue));
    });
  }

  // Unified General Teacher Schedule intervals (no format tabs needed).
  const teacherMorningTimeline = useMemo(() => {
    const morningRows = teacherAssignmentsAll
      .filter((a) => a.dayOfWeek <= 5 && a.module === 0 && a.startMinute < 840)
      .map(toCuadroRow);
    return buildEscolarizadoTimeline("escolarizado_matutino", morningRows);
  }, [teacherAssignmentsAll]);

  const teacherEveningTimeline = useMemo(() => {
    const eveningRows = teacherAssignmentsAll
      .filter((a) => a.dayOfWeek <= 5 && a.module === 0 && a.startMinute >= 840)
      .map(toCuadroRow);
    return buildEscolarizadoTimeline("escolarizado_vespertino", eveningRows);
  }, [teacherAssignmentsAll]);

  const teacherModularM1Slots = useMemo(() => {
    const fromTeacher = teacherAssignmentsAll.filter((a) => a.module === 1);
    const fromCatalogBlocks = blocks.filter((b) => b.module === 1);
    return collectSortedIntervals([...fromTeacher, ...fromCatalogBlocks]);
  }, [teacherAssignmentsAll, blocks]);

  const teacherModularM2Slots = useMemo(() => {
    const fromTeacher = teacherAssignmentsAll.filter((a) => a.module === 2);
    const fromCatalogBlocks = blocks.filter((b) => b.module === 2);
    return collectSortedIntervals([...fromTeacher, ...fromCatalogBlocks]);
  }, [teacherAssignmentsAll, blocks]);

  const teacherSatSingleSlots = useMemo(() => {
    const fromTeacher = teacherAssignmentsAll.filter((a) => a.dayOfWeek === 6 && a.module === 0);
    const fromCatalogBlocks = blocks.filter((b) => b.dayOfWeek === 6 && b.module === 0);
    return collectSortedIntervals([...fromTeacher, ...fromCatalogBlocks]);
  }, [teacherAssignmentsAll, blocks]);

  const showTeacherSaturdaySection =
    teacherModularM1Slots.length > 0 ||
    teacherModularM2Slots.length > 0 ||
    teacherSatSingleSlots.length > 0;

  function openCreateEditor(params: {
    slotKey: string;
    slotTitle: string;
    dayOfWeek: number;
    startMinute: number;
    endMinute: number;
    module: 0 | 1 | 2;
  }) {
    setFeedback(null);
    const defaultHours = formatHours(Math.round(((params.endMinute - params.startMinute) / 60) * 100));

    if (mode === "groups" && selectedGroup) {
      const matched = findBlockForGroupSlot(
        selectedGroup,
        params.dayOfWeek,
        params.startMinute,
        params.endMinute,
        params.module,
      );
      const existingSubjects = groupSubjects.filter((gs) => gs.groupId === selectedGroup.id);
      const careerSubjects = subjects.filter((s) => s.careerId === selectedGroup.careerId);
      const defaultSubject = existingSubjects[0]?.subjectId ?? careerSubjects[0]?.id ?? "";

      setFormGroupId(selectedGroup.id);
      setFormSubjectId(defaultSubject);
      setFormTeacherId(teachers[0]?.id ?? "");
      setFormBlockId(matched?.id ?? "");
      setFormHours(defaultHours);
      setFormClassroomId("");
      setEditor({
        kind: "create",
        ...params,
        matchedBlockId: matched?.id ?? null,
        defaultGroupId: selectedGroup.id,
        defaultTeacherId: teachers[0]?.id ?? "",
      });
      return;
    }

    if (mode === "teachers" && selectedTeacher) {
      const openGroups = findCompatibleOpenGroupsForSlot(
        params.dayOfWeek,
        params.startMinute,
        params.endMinute,
        params.module,
      );
      const firstGroup = openGroups[0] ?? null;
      const matched = firstGroup
        ? findBlockForGroupSlot(
            firstGroup,
            params.dayOfWeek,
            params.startMinute,
            params.endMinute,
            params.module,
          )
        : null;
      const existingSubjects = firstGroup
        ? groupSubjects.filter((gs) => gs.groupId === firstGroup.id)
        : [];
      const careerSubjects = firstGroup
        ? subjects.filter((s) => s.careerId === firstGroup.careerId)
        : [];
      const defaultSubject = existingSubjects[0]?.subjectId ?? careerSubjects[0]?.id ?? "";

      setFormGroupId(firstGroup?.id ?? "");
      setFormSubjectId(defaultSubject);
      setFormTeacherId(selectedTeacher.id);
      setFormBlockId(matched?.id ?? "");
      setFormHours(defaultHours);
      setFormClassroomId("");
      setEditor({
        kind: "create",
        ...params,
        matchedBlockId: matched?.id ?? null,
        defaultGroupId: firstGroup?.id ?? "",
        defaultTeacherId: selectedTeacher.id,
      });
    }
  }

  function openEditEditor(assignment: BoardAssignment, slotKey: string, slotTitle: string) {
    setFeedback(null);
    setFormGroupId(assignment.groupId);
    setFormSubjectId(assignment.subjectId);
    setFormTeacherId(assignment.teacherId);
    setFormBlockId(assignment.scheduleBlockId);
    setFormHours(formatHours(assignment.assignedHoursHundredths));
    setFormClassroomId(assignment.explicitClassroomId ?? "");
    setEditor({
      kind: "edit",
      slotKey,
      slotTitle,
      assignment,
    });
  }

  function handleSelectTeacher(teacherId: string) {
    setSelectedTeacherId(teacherId);
    setEditor(null);
    setFeedback(null);
  }

  function handleSelectGroup(groupId: string) {
    setSelectedGroupId(groupId);
    setEditor(null);
    setFeedback(null);
  }

  function handleEditorGroupChange(nextGroupId: string) {
    setFormGroupId(nextGroupId);
    const nextGroup = groups.find((g) => g.id === nextGroupId);
    if (!nextGroup || !editor || editor.kind !== "create") return;
    const matched = findBlockForGroupSlot(
      nextGroup,
      editor.dayOfWeek,
      editor.startMinute,
      editor.endMinute,
      editor.module,
    );
    setFormBlockId(matched?.id ?? "");
    const existingSubjects = groupSubjects.filter((gs) => gs.groupId === nextGroup.id);
    const careerSubjects = subjects.filter((s) => s.careerId === nextGroup.careerId);
    setFormSubjectId(existingSubjects[0]?.subjectId ?? careerSubjects[0]?.id ?? "");
  }

  async function handleSaveSlot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || saving || refreshing) return;

    const targetGroup = groups.find((g) => g.id === formGroupId);
    if (!targetGroup) {
      setFeedback({ kind: "error", text: "Selecciona un grupo abierto para guardar la asignación." });
      return;
    }
    if (!formSubjectId || !formTeacherId || !formBlockId) {
      setFeedback({ kind: "error", text: "Selecciona materia, docente y bloque horario." });
      return;
    }

    const assignedHoursHundredths = Math.round(Number(formHours) * 100);
    if (!Number.isFinite(assignedHoursHundredths) || assignedHoursHundredths <= 0) {
      setFeedback({ kind: "error", text: "Ingresa una cantidad de horas válida mayor a 0." });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const alreadyInGroup = groupSubjects.some(
        (gs) => gs.groupId === targetGroup.id && gs.subjectId === formSubjectId,
      );
      const needsAdd =
        (editor.kind === "create" || formSubjectId !== editor.assignment.subjectId) && !alreadyInGroup;
      if (needsAdd) {
        const subjectMeta = subjects.find((s) => s.id === formSubjectId);
        const plannedHoursHundredths = Math.max(
          subjectMeta?.defaultHoursHundredths ?? assignedHoursHundredths,
          assignedHoursHundredths,
        );
        const addRes = await fetch("/api/planning", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
          body: JSON.stringify({
            action: "add-group-subject",
            groupId: targetGroup.id,
            subjectId: formSubjectId,
            plannedHoursHundredths,
          }),
        });
        const addBody = (await addRes.json().catch(() => null)) as { error?: string } | null;
        if (!addRes.ok) {
          setFeedback({
            kind: "error",
            text: addBody?.error ?? "No se pudo agregar la materia al grupo antes de asignar.",
          });
          return;
        }
      }

      const payload =
        editor.kind === "create"
          ? {
              action: "create",
              groupId: targetGroup.id,
              subjectId: formSubjectId,
              teacherId: formTeacherId,
              scheduleBlockId: formBlockId,
              assignedHoursHundredths,
              classroomId: formClassroomId || null,
              specialDates: [],
            }
          : {
              action: "update",
              groupId: targetGroup.id,
              assignmentId: editor.assignment.id,
              subjectId: formSubjectId,
              teacherId: formTeacherId,
              scheduleBlockId: formBlockId,
              assignedHoursHundredths,
              classroomId: formClassroomId || null,
              specialDates: [],
            };

      const res = await fetch("/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify(payload),
      });
      const result = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        warning?: string;
      } | null;

      if (!res.ok || result?.ok !== true) {
        setFeedback({
          kind: "error",
          text: result?.error ?? "No se pudo guardar la asignación en ese bloque.",
        });
        return;
      }

      const warning = typeof result.warning === "string" ? result.warning : "";
      setFeedback({
        kind: warning ? "warning" : "success",
        text:
          warning ||
          (editor.kind === "create"
            ? "Bloque asignado correctamente."
            : "Bloque actualizado correctamente."),
      });
      setEditor(null);
      startTransition(() => router.refresh());
    } catch {
      setFeedback({
        kind: "error",
        text: "No se pudo confirmar el cambio. Actualiza la página antes de reintentar.",
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleCancelAssignment() {
    if (!editor || editor.kind !== "edit" || saving || refreshing) return;
    if (!window.confirm("¿Vaciar este bloque y cancelar la asignación? Se conservará su historial.")) return;

    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/assignments", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
        body: JSON.stringify({
          action: "cancel",
          groupId: editor.assignment.groupId,
          assignmentId: editor.assignment.id,
        }),
      });
      const result = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || result?.ok !== true) {
        setFeedback({
          kind: "error",
          text: result?.error ?? "No se pudo vaciar el bloque.",
        });
        return;
      }
      setFeedback({ kind: "success", text: "Bloque vaciado correctamente." });
      setEditor(null);
      startTransition(() => router.refresh());
    } catch {
      setFeedback({ kind: "error", text: "Error de red al vaciar el bloque." });
    } finally {
      setSaving(false);
    }
  }

  const groupTemplate: CuadroTemplateKind | null =
    mode === "groups" && selectedGroup
      ? resolveCuadroTemplate(groupAssignmentsList.map(toCuadroRow), {
          careerName: careerNameById.get(selectedGroup.careerId) ?? null,
          cycleName: selectedGroup.cycleName,
          quarter: selectedGroup.quarter,
          modality: selectedGroup.modality,
          shift: selectedGroup.shift,
          classroomName: selectedGroup.classroomName,
          module1Dates: [],
          module2Dates: [],
        })
      : null;

  const groupMeta: ScheduleCuadroMeta | null =
    mode === "groups" && selectedGroup
      ? {
          careerName: careerNameById.get(selectedGroup.careerId) ?? null,
          cycleName: selectedGroup.cycleName,
          quarter: selectedGroup.quarter,
          modality: selectedGroup.modality,
          shift: selectedGroup.shift,
          classroomName: selectedGroup.classroomName,
          module1Dates: [],
          module2Dates: [],
        }
      : null;

  const groupBannerClassroom = groupTemplate
    ? resolveBannerClassroom(groupTemplate, groupAssignmentsList.map(toCuadroRow), groupMeta)
    : "";

  const canEditSelectedGroup =
    mode === "groups" && selectedGroup
      ? selectedGroup.status === "draft" || selectedGroup.status === "review"
      : false;

  const editorTargetGroup = groups.find((g) => g.id === formGroupId) ?? null;
  const editorIsReadOnly =
    editor?.kind === "edit" &&
    (!editor.assignment.isOwnCareer ||
      (editor.assignment.groupStatus !== "draft" && editor.assignment.groupStatus !== "review"));

  const editorGroupSubjects = useMemo(
    () => (editorTargetGroup ? groupSubjects.filter((gs) => gs.groupId === editorTargetGroup.id) : []),
    [editorTargetGroup, groupSubjects],
  );
  const editorCareerSubjects = useMemo(() => {
    if (!editorTargetGroup) return [];
    const inGroupIds = new Set(editorGroupSubjects.map((gs) => gs.subjectId));
    return subjects.filter((s) => s.careerId === editorTargetGroup.careerId && !inGroupIds.has(s.id));
  }, [editorTargetGroup, editorGroupSubjects, subjects]);

  const editorSelectedSubject = subjects.find((s) => s.id === formSubjectId) ?? null;
  const editorSelectedGroupSubject = editorGroupSubjects.find((gs) => gs.subjectId === formSubjectId) ?? null;

  const editorCompatibleBlocks = useMemo(() => {
    if (!editorTargetGroup) return [];
    return blocks.filter(
      (b) => b.modality === editorTargetGroup.modality && b.shift === editorTargetGroup.shift,
    );
  }, [blocks, editorTargetGroup]);

  const editorTeacherModeGroups = useMemo(() => {
    if (mode !== "teachers" || !editor || editor.kind !== "create") return [];
    return findCompatibleOpenGroupsForSlot(
      editor.dayOfWeek,
      editor.startMinute,
      editor.endMinute,
      editor.module,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, editor, groups, blocks, careerFilter]);

  const editorClosedCompatibleGroups = useMemo(() => {
    if (mode !== "teachers" || !editor || editor.kind !== "create") return [];
    return findCompatibleClosedGroupsForSlot(
      editor.dayOfWeek,
      editor.startMinute,
      editor.endMinute,
      editor.module,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, editor, groups, blocks, careerFilter]);

  function renderSlotCell(params: {
    slotKey: string;
    slotTitle: string;
    dayOfWeek: number;
    startMinute: number;
    endMinute: number;
    module: 0 | 1 | 2;
    matches: BoardAssignment[];
    minHeightClass?: string;
  }) {
    const isSelectedSlot = editor?.slotKey === params.slotKey;
    const cellCanCreate =
      mode === "groups"
        ? canEditSelectedGroup &&
          Boolean(
            selectedGroup &&
              findBlockForGroupSlot(
                selectedGroup,
                params.dayOfWeek,
                params.startMinute,
                params.endMinute,
                params.module,
              ),
          )
        : hasCatalogBlockForSlot(
            params.dayOfWeek,
            params.startMinute,
            params.endMinute,
            params.module,
          );

    if (params.matches.length === 0) {
      if (!cellCanCreate) {
        return <div className={`flex flex-1 bg-card ${params.minHeightClass ?? "min-h-24"}`} />;
      }
      return (
        <div className={`flex flex-1 bg-card p-1.5 ${params.minHeightClass ?? "min-h-24"}`}>
          <button
            type="button"
            aria-label={`Asignar en ${params.slotTitle}`}
            onClick={() =>
              openCreateEditor({
                slotKey: params.slotKey,
                slotTitle: params.slotTitle,
                dayOfWeek: params.dayOfWeek,
                startMinute: params.startMinute,
                endMinute: params.endMinute,
                module: params.module,
              })
            }
            className={
              isSelectedSlot
                ? "focus-ring flex flex-1 flex-col items-center justify-center gap-1 rounded-md border-2 border-brand bg-brandSoft/70 px-2 py-3 text-xs font-semibold text-brand transition-colors"
                : "focus-ring group flex flex-1 flex-col items-center justify-center gap-1 rounded-md border border-dashed border-line bg-panel/25 px-2 py-3 text-xs font-medium text-muted transition-colors hover:border-brand hover:bg-brandSoft/45 hover:text-brand"
            }
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Asignar</span>
          </button>
        </div>
      );
    }

    return (
      <div className={`flex flex-1 flex-col gap-1.5 bg-card p-1.5 ${params.minHeightClass ?? "min-h-24"}`}>
        {params.matches.map((item) => {
          const isSelectedCard =
            editor?.kind === "edit" && editor.assignment.id === item.id;
          const isItemEditable =
            item.isOwnCareer && (item.groupStatus === "draft" || item.groupStatus === "review");
          return (
            <article
              key={item.id}
              className={
                isSelectedCard
                  ? "flex flex-1 flex-col border-2 border-brand bg-brandSoft/60 [overflow-wrap:break-word]"
                  : item.isOwnCareer
                    ? "flex flex-1 flex-col border border-line-subtle bg-card [overflow-wrap:break-word]"
                    : "flex flex-1 flex-col border border-line bg-panel/45 [overflow-wrap:break-word]"
              }
            >
              <button
                type="button"
                aria-label={`${isItemEditable ? "Editar" : "Ver"} ${item.subjectCode} · ${item.subjectName} en ${params.slotTitle}`}
                onClick={() => openEditEditor(item, params.slotKey, params.slotTitle)}
                className="focus-ring flex flex-1 flex-col items-center justify-center gap-1 px-2 py-2.5 text-center transition-colors hover:bg-brandSoft/40"
              >
                <span className="text-[11px] font-bold leading-snug text-ink sm:text-xs">
                  <span className="text-brand">{item.subjectCode}</span> · {item.subjectName}
                </span>
                <span className="text-[11px] leading-snug text-muted sm:text-xs">
                  {mode === "groups"
                    ? item.teacherName
                    : item.isOwnCareer
                      ? `${item.groupName} (${STATUS_LABELS[item.groupStatus]})`
                      : `${item.careerCode ? `${item.careerCode} · ` : ""}${item.groupName} (Otra carrera · Solo lectura)`}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium tabular-nums text-muted">
                  {formatHours(item.assignedHoursHundredths)} h
                  {mode === "teachers" && item.classroomName ? ` · ${item.classroomName}` : ""}
                  {isItemEditable ? (
                    <Pencil className="h-3 w-3 text-brand" aria-hidden="true" />
                  ) : null}
                </span>
              </button>
            </article>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Top mode selector: Grupos vs Docentes */}
      <section className="space-y-4 rounded-xl border border-line bg-card p-5 shadow-subtle">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Modo de asignación" className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={mode === "groups"}
              onClick={() => {
                setMode("groups");
                setEditor(null);
                setFeedback(null);
              }}
              className={
                mode === "groups"
                  ? "focus-ring inline-flex min-h-11 items-center gap-2 rounded-lg border border-brand bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-subtle"
                  : "focus-ring inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-4 py-2 text-sm font-semibold text-ink hover:bg-brandSoft"
              }
            >
              <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />
              Grupos ({visibleGroups.length})
            </button>

            <button
              type="button"
              aria-pressed={mode === "teachers"}
              onClick={() => {
                setMode("teachers");
                setEditor(null);
                setFeedback(null);
              }}
              className={
                mode === "teachers"
                  ? "focus-ring inline-flex min-h-11 items-center gap-2 rounded-lg border border-brand bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-subtle"
                  : "focus-ring inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-panel px-4 py-2 text-sm font-semibold text-ink hover:bg-brandSoft"
              }
            >
              <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
              Docentes ({visibleTeachers.length})
            </button>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {careers.length > 1 && (
              <select
                aria-label="Filtrar por carrera"
                value={careerFilter}
                onChange={(e) => {
                  setCareerFilter(e.target.value);
                  setEditor(null);
                }}
                className="focus-ring min-h-10 rounded-md border border-input bg-card px-3 py-2 text-sm text-foreground"
              >
                <option value="">Todas las carreras</option>
                {careers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            <Input
              aria-label={mode === "groups" ? "Buscar grupo" : "Buscar docente"}
              placeholder={mode === "groups" ? "Buscar grupo..." : "Buscar docente o especialidad..."}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full sm:w-72"
            />

            {mode === "groups" && (
              <button
                type="button"
                aria-pressed={onlyOpenGroups}
                onClick={() => setOnlyOpenGroups((prev) => !prev)}
                className={
                  onlyOpenGroups
                    ? "focus-ring min-h-10 rounded-md border border-brand bg-brandSoft px-3 text-xs font-semibold text-brand"
                    : "focus-ring min-h-10 rounded-md border border-line bg-panel px-3 text-xs font-semibold text-ink hover:bg-brandSoft/60"
                }
              >
                Solo abiertos
              </button>
            )}
          </div>
        </div>

        {/* Clickable entity buttons: Groups OR Teachers */}
        {mode === "groups" ? (
          visibleGroups.length === 0 ? (
            <p className="rounded-lg border border-line-subtle bg-panel/60 p-4 text-sm text-muted">
              No hay grupos disponibles con este filtro.
            </p>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {visibleGroups.map((g) => {
                const isSelected = selectedGroup?.id === g.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => handleSelectGroup(g.id)}
                    className={
                      isSelected
                        ? "focus-ring flex min-h-[44px] flex-col items-start gap-1 rounded-2xl border-2 border-[#1e3a5f] bg-[#1e3a5f] p-4 text-left text-white shadow-card transition-all"
                        : "focus-ring flex min-h-[44px] flex-col items-start gap-1 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-subtle transition-all hover:border-[#1e3a5f]/40 hover:bg-[#e8edf5]/50 dark:border-line dark:bg-card dark:hover:bg-brandSoft/45"
                    }
                  >
                    <div className="flex w-full flex-wrap items-center justify-between gap-1.5">
                      <span className={isSelected ? "font-semibold text-white" : "font-semibold text-ink"}>
                        {g.name}
                      </span>
                      <span
                        className={
                          isSelected
                            ? "inline-flex items-center rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white"
                            : statusBadgeClass(g.status)
                        }
                      >
                        {STATUS_LABELS[g.status]}
                      </span>
                    </div>
                    <span className={isSelected ? "text-xs text-slate-200" : "text-xs text-muted"}>
                      {modalityLabel(g.modality)} · {shiftLabel(g.shift)}
                    </span>
                  </button>
                );
              })}
            </div>
          )
        ) : visibleTeachers.length === 0 ? (
          <p className="rounded-lg border border-line-subtle bg-panel/60 p-4 text-sm text-muted">
            No hay docentes disponibles con este filtro.
          </p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleTeachers.map((t) => {
              const isSelected = selectedTeacher?.id === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleSelectTeacher(t.id)}
                  className={
                    isSelected
                      ? "focus-ring flex min-h-[44px] flex-col items-start gap-1.5 rounded-2xl border-2 border-[#1e3a5f] bg-[#1e3a5f] p-4 text-left text-white shadow-card transition-all"
                      : "focus-ring flex min-h-[44px] flex-col items-start gap-1.5 rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-subtle transition-all hover:border-[#1e3a5f]/40 hover:bg-[#e8edf5]/50 dark:border-line dark:bg-card dark:hover:bg-brandSoft/45"
                  }
                >
                  <div className="flex w-full flex-wrap items-baseline justify-between gap-2">
                    <span className={isSelected ? "font-semibold text-white" : "font-semibold text-ink"}>
                      {t.name}
                    </span>
                    <span
                      className={
                        isSelected
                          ? "text-xs font-semibold tabular-nums text-[#fef9ee]"
                          : "text-xs font-semibold tabular-nums text-brand"
                      }
                    >
                      {formatHours(t.assignedHoursHundredths)} / {formatHours(t.maxHoursHundredths)} h
                    </span>
                  </div>
                  <span className={isSelected ? "line-clamp-1 text-xs text-slate-200" : "line-clamp-1 text-xs text-muted"}>
                    {t.profileCodes.length > 0
                      ? t.profileCodes.map((code) => profileNameByCode.get(code) ?? code).join(" · ")
                      : "Sin especialidades registradas"}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {feedback && (
        <div
          role={feedback.kind === "error" ? "alert" : "status"}
          className={
            feedback.kind === "error"
              ? "rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
              : feedback.kind === "warning"
                ? "rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-950 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-100"
                : "rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
          }
        >
          {feedback.text}
        </div>
      )}

      {/* 2. Contextual Slot Editor Panel */}
      {editor && (
        <section
          ref={editorSectionRef}
          aria-label="Editor del bloque seleccionado"
          className="space-y-4 rounded-xl border-2 border-brand bg-card p-5 shadow-md"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line-subtle pb-3">
            <div>
              <h3 className="text-base font-bold text-ink">
                {editor.kind === "create"
                  ? `Asignar bloque · ${editor.slotTitle}`
                  : editorIsReadOnly
                    ? `Detalle del bloque · ${editor.slotTitle}`
                    : `Modificar bloque · ${editor.slotTitle}`}
              </h3>
              <p className="text-xs text-muted">
                {editor.kind === "edit" && !editor.assignment.isOwnCareer
                  ? "Horario ocupado en otra coordinación (solo lectura)."
                  : editorIsReadOnly
                    ? "Este grupo está cerrado (solo lectura)."
                    : "Al elegir una materia nueva de la carrera se agregará automáticamente al grupo."}
              </p>
            </div>
            <button
              type="button"
              aria-label="Cerrar editor de bloque"
              onClick={() => setEditor(null)}
              className="focus-ring inline-flex min-h-9 items-center gap-1 rounded-md border border-line bg-panel px-2.5 py-1 text-xs font-semibold text-ink hover:bg-brandSoft"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Cerrar
            </button>
          </div>

          {editorIsReadOnly && editor.kind === "edit" ? (
            <div className="space-y-3 text-sm">
              <p className="text-ink">
                <strong>
                  {editor.assignment.subjectCode} · {editor.assignment.subjectName}
                </strong>{" "}
                — {editor.assignment.teacherName} ({formatHours(editor.assignment.assignedHoursHundredths)} h)
              </p>
              {!editor.assignment.isOwnCareer ? (
                <p className="text-xs text-muted">
                  Grupo: {editor.assignment.groupName} ({STATUS_LABELS[editor.assignment.groupStatus]})
                  {editor.assignment.careerName ? ` · Carrera: ${editor.assignment.careerName}` : ""}. Esta clase
                  fue registrada por otra coordinación y se muestra en solo lectura para evitar choques de horario.
                </p>
              ) : (
                <p className="text-xs text-muted">
                  Grupo: {editor.assignment.groupName} ({STATUS_LABELS[editor.assignment.groupStatus]}). Si necesitas
                  modificarlo, vuelve el grupo a borrador desde{" "}
                  <Link
                    href={`/grupos?career=${editor.assignment.careerId}&group=${editor.assignment.groupId}#ficha`}
                    className="font-semibold text-brand underline underline-offset-4"
                  >
                    Planificación de grupos
                  </Link>
                  .
                </p>
              )}
            </div>
          ) : mode === "teachers" && editor.kind === "create" && editorTeacherModeGroups.length === 0 ? (
            <div className="space-y-2 text-sm text-muted">
              <p>
                No hay grupos abiertos (en Borrador o En revisión) compatibles con este horario.
                {editorClosedCompatibleGroups.length > 0 ? (
                  <>
                    {" "}
                    Los grupos compatibles existentes están cerrados para edición:{" "}
                    <strong className="font-semibold text-ink">
                      {editorClosedCompatibleGroups
                        .map((g) => `${g.name} (${STATUS_LABELS[g.status]})`)
                        .join(", ")}
                    </strong>
                    .
                  </>
                ) : null}
              </p>
              <p>
                Puedes crear un grupo abierto o volver uno a borrador desde{" "}
                <Link href="/grupos" className="font-semibold text-brand underline underline-offset-4">
                  Planificación de grupos
                </Link>
                .
              </p>
            </div>
          ) : (
            <form onSubmit={handleSaveSlot} aria-label="Guardar bloque horario" className="space-y-4">
              <fieldset disabled={saving || refreshing} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {mode === "teachers" && editor.kind === "create" && (
                  <label className="grid min-w-0 gap-1 text-sm font-medium text-ink">
                    Grupo abierto
                    <select
                      aria-label="Grupo abierto"
                      value={formGroupId}
                      onChange={(e) => handleEditorGroupChange(e.target.value)}
                      required
                      className="focus-ring min-h-10 rounded-md border border-line bg-card px-2.5 text-sm text-foreground"
                    >
                      <option value="">Selecciona un grupo</option>
                      {editorTeacherModeGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name} ({STATUS_LABELS[g.status]})
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="grid min-w-0 gap-1 text-sm font-medium text-ink">
                  Materia
                  <select
                    aria-label="Materia"
                    value={formSubjectId}
                    onChange={(e) => setFormSubjectId(e.target.value)}
                    required
                    className="focus-ring min-h-10 rounded-md border border-line bg-card px-2.5 text-sm text-foreground"
                  >
                    <option value="">Selecciona una materia</option>
                    {editorGroupSubjects.length > 0 && (
                      <optgroup label="Materias del grupo">
                        {editorGroupSubjects.map((gs) => {
                          const s = subjects.find((item) => item.id === gs.subjectId);
                          return (
                            <option key={gs.subjectId} value={gs.subjectId}>
                              {gs.subjectCode} · {s?.name ?? "Materia"}
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                    {editorCareerSubjects.length > 0 && (
                      <optgroup label="Otras materias de la carrera (se agregará al grupo)">
                        {editorCareerSubjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            + {s.code} · {s.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                </label>

                {mode === "groups" || editor.kind === "edit" ? (
                  <label className="grid min-w-0 gap-1 text-sm font-medium text-ink">
                    Docente
                    <select
                      aria-label="Docente"
                      value={formTeacherId}
                      onChange={(e) => setFormTeacherId(e.target.value)}
                      required
                      className="focus-ring min-h-10 rounded-md border border-line bg-card px-2.5 text-sm text-foreground"
                    >
                      <option value="">Selecciona un docente</option>
                      {teachers.map((t) => {
                        const compatible = editorSelectedSubject
                          ? isTeacherCompatibleWithRequirements({
                              teacherProfileCodes: t.profileCodes,
                              subjectRequiredProfileCodes: editorSelectedSubject.requiredProfileCodes,
                              groupSubjectRequiredProfileCode:
                                editorSelectedGroupSubject?.requiredProfileCode ?? null,
                            })
                          : true;
                        return (
                          <option key={t.id} value={t.id}>
                            {t.name} ({formatHours(t.availableHoursHundredths)} h disp.)
                            {!compatible ? " — sin perfil" : ""}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                ) : null}

                {(editor.kind === "edit" || !editor.matchedBlockId) && (
                  <label className="grid min-w-0 gap-1 text-sm font-medium text-ink">
                    Bloque horario
                    <select
                      aria-label="Bloque horario"
                      value={formBlockId}
                      onChange={(e) => setFormBlockId(e.target.value)}
                      required
                      className="focus-ring min-h-10 rounded-md border border-line bg-card px-2.5 text-sm text-foreground"
                    >
                      <option value="">Selecciona un bloque</option>
                      {editorCompatibleBlocks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {dayLabel(b.dayOfWeek)} {formatRange(b.startMinute, b.endMinute)}
                          {b.module > 0 ? ` · Módulo ${b.module}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="grid min-w-0 gap-1 text-sm font-medium text-ink">
                  Horas asignadas
                  <Input
                    type="number"
                    min="0.25"
                    max="99"
                    step="0.25"
                    required
                    value={formHours}
                    onChange={(e) => setFormHours(e.target.value)}
                  />
                </label>

                <label className="grid min-w-0 gap-1 text-sm font-medium text-ink">
                  Aula
                  <select
                    aria-label="Aula"
                    value={formClassroomId}
                    onChange={(e) => setFormClassroomId(e.target.value)}
                    className="focus-ring min-h-10 rounded-md border border-line bg-card px-2.5 text-sm text-foreground"
                  >
                    <option value="">Usar el aula del grupo</option>
                    {classrooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>
              </fieldset>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <Button type="submit" variant="primary" disabled={saving || refreshing}>
                  {saving || refreshing
                    ? "Guardando…"
                    : editor.kind === "create"
                      ? "Guardar en este bloque"
                      : "Guardar cambios"}
                </Button>

                {editor.kind === "edit" && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={saving || refreshing}
                    onClick={() => void handleCancelAssignment()}
                    className="border border-destructive/30 text-destructive hover:bg-red-50 dark:hover:bg-red-950/40"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Vaciar bloque
                  </Button>
                )}
              </div>
            </form>
          )}
        </section>
      )}

      {/* 3. Visual Schedule: Group Cuadro OR Unified General Teacher Schedule */}
      {mode === "groups" && !selectedGroup ? (
        <section className="rounded-xl border border-line bg-card p-6 text-center shadow-subtle">
          <p className="text-sm font-medium text-ink">Selecciona un grupo arriba para ver y editar su horario.</p>
          <p className="mt-1 text-xs text-muted">
            Al hacer clic en cualquier bloque (ocupado o en blanco) podrás asignar, cambiar o vaciar la clase.
          </p>
        </section>
      ) : mode === "teachers" && !selectedTeacher ? (
        <section className="rounded-xl border border-line bg-card p-6 text-center shadow-subtle">
          <p className="text-sm font-medium text-ink">
            Selecciona un docente arriba para ver su horario general completo.
          </p>
          <p className="mt-1 text-xs text-muted">
            Verás todas sus clases de la semana y sábado en una sola vista, con opción de editar o asignar bloques.
          </p>
        </section>
      ) : mode === "groups" && selectedGroup && groupTemplate ? (
        <section id="ficha" className="space-y-4 rounded-xl border border-line bg-card p-4 shadow-subtle sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line-subtle pb-4">
            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className={statusBadgeClass(selectedGroup.status)}>
                  {STATUS_LABELS[selectedGroup.status]}
                </span>
                {selectedGroup.cycleName && (
                  <span className="text-xs font-medium text-muted">{selectedGroup.cycleName}</span>
                )}
              </div>
              <h2 className="text-xl font-bold text-ink">{selectedGroup.name}</h2>
              <p className="text-xs text-muted">
                {canEditSelectedGroup
                  ? "Haz clic en cualquier bloque ocupado o en blanco del cuadro para asignar o modificar."
                  : "Grupo cerrado (solo lectura). Para editar bloques vuelve el grupo a borrador en Planificación de grupos."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`/api/csv/export?kind=group-schedule&groupId=${encodeURIComponent(selectedGroup.id)}`}
                download
                className="focus-ring inline-flex min-h-10 items-center gap-1.5 rounded-md border border-line bg-panel px-3.5 py-2 text-sm font-semibold text-ink hover:bg-brandSoft"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                Descargar horario CSV
              </a>
              <Link
                href={`/grupos?career=${selectedGroup.careerId}&group=${selectedGroup.id}#ficha`}
                className="focus-ring inline-flex min-h-10 items-center rounded-md border border-line bg-panel px-3.5 py-2 text-sm font-semibold text-ink hover:bg-brandSoft"
              >
                Ver en Planificación de grupos
              </Link>
            </div>
          </div>

          <div className="min-w-0 overflow-hidden rounded-lg border border-line bg-card shadow-subtle">
            <div className="grid grid-cols-1 border-b border-line sm:grid-cols-[minmax(0,1fr)_auto]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 bg-[#1e3a5f] px-4 py-3 text-white">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-200">CARRERA:</span>
                <span className="min-w-0 break-words text-sm font-bold uppercase tracking-wide sm:text-base">
                  {careerNameById.get(selectedGroup.careerId) ?? selectedGroup.name}
                </span>
                <span className="rounded bg-white/15 px-2 py-0.5 text-xs font-semibold text-white">
                  {selectedGroup.name}
                </span>
              </div>

              <div className="flex min-w-40 items-center justify-center gap-1.5 border-t border-line bg-slate-200 px-4 py-2.5 text-xs font-bold uppercase tracking-wide text-slate-900 dark:bg-slate-800 dark:text-slate-100 sm:border-l sm:border-t-0">
                <span>AULA:</span>
                {groupBannerClassroom ? <span>{groupBannerClassroom}</span> : null}
              </div>
            </div>

            {(groupTemplate === "escolarizado_matutino" ||
              groupTemplate === "escolarizado_vespertino") && (
              <>
                <div className="border-b border-line bg-card px-4 py-2 text-center">
                  <span className="text-xs font-bold uppercase tracking-wider text-brand">
                    CUATRIMESTRAL
                  </span>
                </div>
                <div className="max-w-full overflow-x-auto">
                  <div className="min-w-[44rem]">
                    <div className="grid grid-cols-5 border-b border-line bg-slate-200 dark:bg-slate-800">
                      {WEEKDAYS.slice(0, 5).map((day) => (
                        <div
                          key={day.value}
                          className="border-r border-line px-2 py-2 text-center text-xs font-bold uppercase tracking-wider text-[#1e3a5f] last:border-r-0 dark:text-slate-100"
                        >
                          {day.label}
                        </div>
                      ))}
                    </div>
                    <div className="divide-y divide-line">
                      {buildEscolarizadoTimeline(
                        groupTemplate,
                        groupAssignmentsList.map(toCuadroRow),
                      ).map((item) => {
                        if (item.kind === "receso") {
                          return (
                            <div
                              key={item.key}
                              className="grid grid-cols-5 divide-x divide-line bg-slate-600 dark:bg-slate-700"
                            >
                              {WEEKDAYS.slice(0, 5).map((day) => (
                                <div
                                  key={day.value}
                                  className="px-2 py-1.5 text-center text-xs font-bold uppercase tracking-wider text-white"
                                >
                                  RECESO
                                </div>
                              ))}
                            </div>
                          );
                        }

                        const rangeLabel = formatRange(item.startMinute, item.endMinute);
                        return (
                          <div key={item.key} className="grid grid-cols-5 divide-x divide-line">
                            {WEEKDAYS.slice(0, 5).map((day) => {
                              const matches = groupAssignmentsList.filter(
                                (a) =>
                                  a.dayOfWeek === day.value &&
                                  a.startMinute === item.startMinute &&
                                  a.endMinute === item.endMinute,
                              );
                              return (
                                <div key={day.value} className="flex min-w-0 flex-col">
                                  <div className="bg-[#1e3a5f] px-2 py-1 text-center text-xs font-bold tabular-nums text-white">
                                    {rangeLabel}
                                  </div>
                                  {renderSlotCell({
                                    slotKey: `d${day.value}-${item.key}`,
                                    slotTitle: `${day.label} ${rangeLabel}`,
                                    dayOfWeek: day.value,
                                    startMinute: item.startMinute,
                                    endMinute: item.endMinute,
                                    module: 0,
                                    matches,
                                  })}
                                </div>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </>
            )}

            {(groupTemplate === "modular_matutino" ||
              groupTemplate === "modular_vespertino" ||
              groupTemplate === "modular_virtual") && (
              <div className="max-w-full overflow-x-auto p-3 sm:p-4">
                {(() => {
                  const panels = buildModularPanels(
                    groupTemplate,
                    groupAssignmentsList.map(toCuadroRow),
                  );
                  return (
                    <div
                      className="grid min-w-[44rem] gap-4"
                      style={{
                        gridTemplateColumns: `minmax(0, ${panels[0].columns.length}fr) minmax(0, ${panels[1].columns.length}fr)`,
                      }}
                    >
                      {panels.map((panel) => (
                        <section
                          key={panel.moduleNumber}
                          aria-label={panel.title}
                          className="min-w-0 overflow-hidden rounded-md border border-line bg-card"
                        >
                          <div className="border-b border-line bg-card px-3 py-2 text-center">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-brand">
                              {panel.title}
                            </h3>
                          </div>
                          <div
                            className="grid divide-x divide-line"
                            style={{
                              gridTemplateColumns: `repeat(${panel.columns.length}, minmax(0, 1fr))`,
                            }}
                          >
                            {panel.columns.map((col) => {
                              if (col.kind === "unlabeled") {
                                return (
                                  <div key={col.key} className="flex min-w-0 flex-col">
                                    <div
                                      aria-hidden="true"
                                      className="min-h-7 bg-[#1e3a5f] px-2 py-1.5 text-center text-xs font-bold text-white"
                                    >
                                      &nbsp;
                                    </div>
                                    <div className="min-h-28 flex-1 bg-panel/35" />
                                  </div>
                                );
                              }
                              const rangeLabel = formatRange(col.startMinute, col.endMinute);
                              const matches = groupAssignmentsList.filter(
                                (a) =>
                                  (panel.moduleNumber === 1
                                    ? a.module === 1 || a.module === 0
                                    : a.module === 2) &&
                                  a.startMinute === col.startMinute &&
                                  a.endMinute === col.endMinute,
                              );
                              return (
                                <div key={col.key} className="flex min-w-0 flex-col">
                                  <div className="bg-[#1e3a5f] px-2 py-1.5 text-center text-xs font-bold tabular-nums text-white">
                                    {rangeLabel}
                                  </div>
                                  {renderSlotCell({
                                    slotKey: `m${panel.moduleNumber}-${col.key}`,
                                    slotTitle: `${panel.title} ${rangeLabel}`,
                                    dayOfWeek: 6,
                                    startMinute: col.startMinute,
                                    endMinute: col.endMinute,
                                    module: panel.moduleNumber,
                                    matches,
                                    minHeightClass: "min-h-28",
                                  })}
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      ))}
                    </div>
                  );
                })()}
              </div>
            )}

            {groupTemplate === "maestrias" && (() => {
              const layout = buildMaestriasLayout(groupAssignmentsList.map(toCuadroRow));
              const topRange = formatRange(layout.topSlot.startMinute, layout.topSlot.endMinute);
              const combRange = formatRange(
                layout.combinedSlot.startMinute,
                layout.combinedSlot.endMinute,
              );
              return (
                <div className="divide-y divide-line">
                  <div className="grid grid-cols-1 divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                    {([1, 2] as const).map((modNum) => {
                      const matches = groupAssignmentsList.filter(
                        (a) =>
                          a.startMinute === layout.topSlot.startMinute &&
                          a.endMinute === layout.topSlot.endMinute &&
                          (modNum === 1 ? a.module === 1 || a.module === 0 : a.module === 2),
                      );
                      return (
                        <section key={modNum} aria-label={`MÓDULO ${modNum}`} className="flex min-w-0 flex-col">
                          <div className="border-b border-line bg-card px-3 py-2 text-center">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-brand">
                              MÓDULO {modNum}
                            </h3>
                          </div>
                          <div className="bg-[#1e3a5f] px-3 py-1.5 text-center text-xs font-bold tabular-nums text-white">
                            {topRange}
                          </div>
                          {renderSlotCell({
                            slotKey: `mae-m${modNum}-${layout.topSlot.key}`,
                            slotTitle: `Módulo ${modNum} ${topRange}`,
                            dayOfWeek: 6,
                            startMinute: layout.topSlot.startMinute,
                            endMinute: layout.topSlot.endMinute,
                            module: 0,
                            matches,
                          })}
                        </section>
                      );
                    })}
                  </div>

                  <section aria-label={`Bloque combinado ${combRange}`} className="flex min-w-0 flex-col">
                    <div className="bg-[#1e3a5f] px-3 py-1.5 text-center text-xs font-bold tabular-nums text-white">
                      {combRange}
                    </div>
                    {renderSlotCell({
                      slotKey: `mae-comb-${layout.combinedSlot.key}`,
                      slotTitle: `Bloque combinado ${combRange}`,
                      dayOfWeek: 6,
                      startMinute: layout.combinedSlot.startMinute,
                      endMinute: layout.combinedSlot.endMinute,
                      module: 0,
                      matches: groupAssignmentsList.filter(
                        (a) =>
                          a.startMinute === layout.combinedSlot.startMinute &&
                          a.endMinute === layout.combinedSlot.endMinute,
                      ),
                    })}
                  </section>
                </div>
              );
            })()}
          </div>
        </section>
      ) : mode === "teachers" && selectedTeacher ? (
        /* Unified General Teacher Schedule: All Weekday Shifts + Saturday/Modular in ONE view */
        <section id="ficha" className="space-y-4 rounded-xl border border-line bg-card p-4 shadow-subtle sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line-subtle pb-4">
            <div>
              <h2 className="text-xl font-bold text-ink">{selectedTeacher.name}</h2>
              <p className="text-xs text-muted">
                Horario general completo (semana y módulos de sábado). Haz clic en cualquier bloque para asignar o editar.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-line-subtle bg-brandSoft px-3 py-1 text-xs font-semibold tabular-nums text-brand">
                {formatHours(selectedTeacher.assignedHoursHundredths)} de{" "}
                {formatHours(selectedTeacher.maxHoursHundredths)} h asignadas ·{" "}
                {formatHours(selectedTeacher.availableHoursHundredths)} h disponibles
              </span>
              <a
                href={`/api/csv/export?kind=teacher-schedule&teacherId=${encodeURIComponent(selectedTeacher.id)}`}
                download
                className="focus-ring inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-semibold text-ink hover:bg-brandSoft"
              >
                <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                Descargar horario CSV
              </a>
            </div>
          </div>

          <div className="min-w-0 overflow-hidden rounded-lg border border-line bg-card shadow-subtle">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-[#1e3a5f] px-4 py-3 text-white">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-200">DOCENTE:</span>
                <span className="text-sm font-bold uppercase tracking-wide sm:text-base">
                  {selectedTeacher.name}
                </span>
              </div>
              <span className="text-xs font-semibold text-slate-200">
                {teacherAssignmentsAll.length}{" "}
                {teacherAssignmentsAll.length === 1 ? "clase activa" : "clases activas"}
              </span>
            </div>

            {/* Part A: Unified Mon–Fri Schedule (Morning + Evening) */}
            <div className="max-w-full overflow-x-auto">
              <div className="min-w-[44rem]">
                <div className="grid grid-cols-5 border-b border-line bg-slate-200 dark:bg-slate-800">
                  {WEEKDAYS.slice(0, 5).map((day) => (
                    <div
                      key={day.value}
                      className="border-r border-line px-2 py-2 text-center text-xs font-bold uppercase tracking-wider text-[#1e3a5f] last:border-r-0 dark:text-slate-100"
                    >
                      {day.label}
                    </div>
                  ))}
                </div>

                {/* Morning Shift */}
                <div className="border-b border-line bg-panel px-4 py-1.5 text-center">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-brand">
                    Turno Matutino
                  </span>
                </div>
                <div className="divide-y divide-line">
                  {teacherMorningTimeline.map((item) => {
                    if (item.kind === "receso") {
                      return (
                        <div
                          key={`tm-${item.key}`}
                          className="grid grid-cols-5 divide-x divide-line bg-slate-600 dark:bg-slate-700"
                        >
                          {WEEKDAYS.slice(0, 5).map((day) => (
                            <div
                              key={day.value}
                              className="px-2 py-1 text-center text-xs font-bold uppercase tracking-wider text-white"
                            >
                              RECESO
                            </div>
                          ))}
                        </div>
                      );
                    }
                    const rangeLabel = formatRange(item.startMinute, item.endMinute);
                    return (
                      <div key={`tm-${item.key}`} className="grid grid-cols-5 divide-x divide-line">
                        {WEEKDAYS.slice(0, 5).map((day) => {
                          const matches = teacherAssignmentsAll.filter(
                            (a) =>
                              a.dayOfWeek === day.value &&
                              a.module === 0 &&
                              a.startMinute === item.startMinute &&
                              a.endMinute === item.endMinute,
                          );
                          return (
                            <div key={day.value} className="flex min-w-0 flex-col">
                              <div className="bg-[#1e3a5f] px-2 py-1 text-center text-xs font-bold tabular-nums text-white">
                                {rangeLabel}
                              </div>
                              {renderSlotCell({
                                slotKey: `t-d${day.value}-${item.key}`,
                                slotTitle: `${day.label} ${rangeLabel}`,
                                dayOfWeek: day.value,
                                startMinute: item.startMinute,
                                endMinute: item.endMinute,
                                module: 0,
                                matches,
                              })}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>

                {/* Evening Shift */}
                <div className="border-y border-line bg-panel px-4 py-1.5 text-center">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-brand">
                    Turno Vespertino
                  </span>
                </div>
                <div className="divide-y divide-line">
                  {teacherEveningTimeline.map((item) => {
                    if (item.kind === "receso") {
                      return (
                        <div
                          key={`te-${item.key}`}
                          className="grid grid-cols-5 divide-x divide-line bg-slate-600 dark:bg-slate-700"
                        >
                          {WEEKDAYS.slice(0, 5).map((day) => (
                            <div
                              key={day.value}
                              className="px-2 py-1 text-center text-xs font-bold uppercase tracking-wider text-white"
                            >
                              RECESO
                            </div>
                          ))}
                        </div>
                      );
                    }
                    const rangeLabel = formatRange(item.startMinute, item.endMinute);
                    return (
                      <div key={`te-${item.key}`} className="grid grid-cols-5 divide-x divide-line">
                        {WEEKDAYS.slice(0, 5).map((day) => {
                          const matches = teacherAssignmentsAll.filter(
                            (a) =>
                              a.dayOfWeek === day.value &&
                              a.module === 0 &&
                              a.startMinute === item.startMinute &&
                              a.endMinute === item.endMinute,
                          );
                          return (
                            <div key={day.value} className="flex min-w-0 flex-col">
                              <div className="bg-[#1e3a5f] px-2 py-1 text-center text-xs font-bold tabular-nums text-white">
                                {rangeLabel}
                              </div>
                              {renderSlotCell({
                                slotKey: `t-d${day.value}-${item.key}`,
                                slotTitle: `${day.label} ${rangeLabel}`,
                                dayOfWeek: day.value,
                                startMinute: item.startMinute,
                                endMinute: item.endMinute,
                                module: 0,
                                matches,
                              })}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Part B: Saturday / Modular & Posgrado (consolidated right underneath) */}
            {showTeacherSaturdaySection && (
              <div className="border-t border-line">
                <div className="border-b border-line bg-panel px-4 py-1.5 text-center">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-brand">
                    Sábado · Modular y Posgrado
                  </span>
                </div>

                <div className="space-y-4 p-3 sm:p-4">
                  {(teacherModularM1Slots.length > 0 || teacherModularM2Slots.length > 0) && (
                    <div className="grid gap-4 lg:grid-cols-2">
                      {(
                        [
                          { modNum: 1 as const, title: "MÓDULO 1", slots: teacherModularM1Slots },
                          { modNum: 2 as const, title: "MÓDULO 2", slots: teacherModularM2Slots },
                        ] as const
                      ).map((panel) => (
                        <section
                          key={panel.modNum}
                          aria-label={panel.title}
                          className="min-w-0 overflow-hidden rounded-md border border-line bg-card"
                        >
                          <div className="border-b border-line bg-card px-3 py-2 text-center">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-brand">
                              {panel.title}
                            </h3>
                          </div>
                          {panel.slots.length === 0 ? (
                            <p className="p-4 text-center text-xs text-muted">Sin bloques en este módulo.</p>
                          ) : (
                            <div className="max-w-full overflow-x-auto">
                              <div
                                className="grid min-w-max divide-x divide-line"
                                style={{
                                  gridTemplateColumns: `repeat(${panel.slots.length}, minmax(9.5rem, 1fr))`,
                                }}
                              >
                                {panel.slots.map((slot) => {
                                  const rangeLabel = formatRange(slot.startMinute, slot.endMinute);
                                  const matches = teacherAssignmentsAll.filter(
                                    (a) =>
                                      a.module === panel.modNum &&
                                      a.startMinute === slot.startMinute &&
                                      a.endMinute === slot.endMinute,
                                  );
                                  return (
                                    <div key={slot.key} className="flex min-w-0 flex-col">
                                      <div className="bg-[#1e3a5f] px-2 py-1.5 text-center text-xs font-bold tabular-nums text-white">
                                        {rangeLabel}
                                      </div>
                                      {renderSlotCell({
                                        slotKey: `t-m${panel.modNum}-${slot.key}`,
                                        slotTitle: `${panel.title} ${rangeLabel}`,
                                        dayOfWeek: 6,
                                        startMinute: slot.startMinute,
                                        endMinute: slot.endMinute,
                                        module: panel.modNum,
                                        matches,
                                        minHeightClass: "min-h-24",
                                      })}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </section>
                      ))}
                    </div>
                  )}

                  {teacherSatSingleSlots.length > 0 && (
                    <section
                      aria-label="Sábado Posgrado"
                      className="min-w-0 overflow-hidden rounded-md border border-line bg-card"
                    >
                      <div className="border-b border-line bg-card px-3 py-2 text-center">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-brand">
                          Posgrado / Bloque sabatino único
                        </h3>
                      </div>
                      <div className="grid divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                        {teacherSatSingleSlots.map((slot) => {
                          const rangeLabel = formatRange(slot.startMinute, slot.endMinute);
                          const matches = teacherAssignmentsAll.filter(
                            (a) =>
                              a.dayOfWeek === 6 &&
                              a.module === 0 &&
                              a.startMinute === slot.startMinute &&
                              a.endMinute === slot.endMinute,
                          );
                          return (
                            <div key={slot.key} className="flex min-w-0 flex-col">
                              <div className="bg-[#1e3a5f] px-2 py-1.5 text-center text-xs font-bold tabular-nums text-white">
                                {rangeLabel}
                              </div>
                              {renderSlotCell({
                                slotKey: `t-sat0-${slot.key}`,
                                slotTitle: `Sábado ${rangeLabel}`,
                                dayOfWeek: 6,
                                startMinute: slot.startMinute,
                                endMinute: slot.endMinute,
                                module: 0,
                                matches,
                              })}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
