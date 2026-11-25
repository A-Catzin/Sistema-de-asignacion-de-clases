import "server-only";
import { assertActiveActor, canReadCareer, type ActorScope } from "@/domain/auth/authorization-policy";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";

export async function planningDirectory(actor: NonNullable<ActorScope>, careerId: string) {
  if (!assertActiveActor(actor).ok || (careerId && !canReadCareer(actor, careerId).ok)) {
    throw new Error("Planning directory unavailable for this scope.");
  }
  const db = getAdminFirestore();
  const [cycleRows, groups, history] = await Promise.all([
    db.collection("academicCycles").get(),
    careerId ? db.collection("groups").where("careerId", "==", careerId).get() : null,
    careerId ? db.collection("deletedGroupHistory").where("careerId", "==", careerId).get() : null
  ]);
  const cycles = cycleRows.docs.map(d => ({ id: d.id, name: String(d.get("name")), code: String(d.get("code")),
    active: d.get("status") === "active" && d.get("active") === true, status: String(d.get("status")),
    module1: (d.get("module1Dates") ?? []) as string[], module2: (d.get("module2Dates") ?? []) as string[] }))
    .sort((a,b) => Number(b.active) - Number(a.active) || b.code.localeCompare(a.code));
  const entries = [groups, history].flatMap((rows, i) => rows?.docs.map(d => ({ id: d.id, name: String(d.get("name")),
    cycleId: String(d.get("cycleId")), status: String(d.get("status")), deleted: i === 1 })) ?? [])
    .sort((a,b) => a.name.localeCompare(b.name, "es"));
  return { cycles, entries };
}
