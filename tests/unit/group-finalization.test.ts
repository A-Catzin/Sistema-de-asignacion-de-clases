import { describe, expect, it } from "vitest";
import { checkGroupFinalization } from "../../src/domain/groups/group-finalization";

const classroomId = "room-1";
const complete = { groupSubjectId: "subject-1", plannedHoursHundredths: 350, activeHoursHundredths: 350 };

describe("AC25 group finalization", () => {
  it("requires an assigned classroom except for virtual modular groups", () => {
    expect(checkGroupFinalization("sabatino", null, [complete])).toEqual({ ok: false, reason: "classroom-required" });
    expect(checkGroupFinalization("virtual_modular", null, [complete])).toEqual({ ok: true });
  });

  it("rejects a group without subjects even when a classroom is assigned", () => {
    expect(checkGroupFinalization("escolarizado", classroomId, [])).toEqual({ ok: false, reason: "no-subjects" });
  });

  it("rejects individual underfilled and overfilled subjects even if their hours balance in total", () => {
    expect(checkGroupFinalization("escolarizado", classroomId, [
      { ...complete, activeHoursHundredths: 349 },
      { ...complete, groupSubjectId: "subject-2", activeHoursHundredths: 351 },
      { ...complete, groupSubjectId: "subject-3" }
    ])).toEqual({
      ok: false,
      reason: "subject-hours-mismatch",
      subjects: [
        { groupSubjectId: "subject-1", status: "underfilled" },
        { groupSubjectId: "subject-2", status: "overfilled" }
      ]
    });
  });

  it("allows finalization when each subject has exactly its planned active hours", () => {
    expect(checkGroupFinalization("escolarizado", classroomId, [complete])).toEqual({ ok: true });
  });

  it("does not treat an unassigned subject as complete even when its planned hours are zero", () => {
    expect(checkGroupFinalization("escolarizado", classroomId, [
      { ...complete, plannedHoursHundredths: 0, activeHoursHundredths: 0 }
    ])).toEqual({
      ok: false,
      reason: "subject-hours-mismatch",
      subjects: [{ groupSubjectId: "subject-1", status: "unassigned" }]
    });
  });
});
