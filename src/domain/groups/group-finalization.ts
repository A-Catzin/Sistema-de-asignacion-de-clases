import type { Modality } from "../auth/authorization-policy";

type SubjectHours = Readonly<{
  groupSubjectId: string;
  plannedHoursHundredths: number;
  activeHoursHundredths: number;
}>;

type SubjectHoursMismatch = Readonly<{
  groupSubjectId: string;
  status: "unassigned" | "underfilled" | "overfilled";
}>;

type FinalizationDecision =
  | { ok: true }
  | { ok: false; reason: "classroom-required" | "no-subjects" }
  | { ok: false; reason: "subject-hours-mismatch"; subjects: readonly SubjectHoursMismatch[] };

/** Checks readiness against the active-subject and active-assignment totals of a group. */
export function checkGroupFinalization(
  modality: Modality,
  classroomId: string | null,
  subjects: readonly SubjectHours[]
): FinalizationDecision {
  if (modality !== "virtual_modular" && !classroomId) {
    return { ok: false, reason: "classroom-required" };
  }
  if (subjects.length === 0) {
    return { ok: false, reason: "no-subjects" };
  }

  const mismatches: SubjectHoursMismatch[] = [];
  for (const { groupSubjectId, plannedHoursHundredths, activeHoursHundredths } of subjects) {
    if (activeHoursHundredths === 0) {
      mismatches.push({ groupSubjectId, status: "unassigned" });
    } else if (activeHoursHundredths !== plannedHoursHundredths) {
      mismatches.push({
        groupSubjectId,
        status: activeHoursHundredths < plannedHoursHundredths ? "underfilled" : "overfilled"
      });
    }
  }
  return mismatches.length > 0
    ? { ok: false, reason: "subject-hours-mismatch", subjects: mismatches }
    : { ok: true };
}
