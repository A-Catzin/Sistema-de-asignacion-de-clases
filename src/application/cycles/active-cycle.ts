import "server-only";

import type { Firestore, Transaction } from "firebase-admin/firestore";

// The active cycle is the one referenced by systemLocks/activeAcademicCycle,
// as long as that cycle document is still marked active.
export async function readActiveCycleId(db: Firestore, tx?: Transaction): Promise<string | null> {
  const lock = db.collection("systemLocks").doc("activeAcademicCycle");
  const pointer = await (tx ? tx.get(lock) : lock.get());
  const cycleId: unknown = pointer.get("cycleId");
  if (typeof cycleId !== "string" || !cycleId) return null;

  const ref = db.collection("academicCycles").doc(cycleId);
  const cycle = await (tx ? tx.get(ref) : ref.get());
  return cycle.get("status") === "active" && cycle.get("active") === true ? cycleId : null;
}
