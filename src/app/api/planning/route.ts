import { NextResponse, type NextRequest } from "next/server";
import { executePlanningCommand, getPlanningGroup } from "@/application/groups/planning-service";
import { canAccessModule } from "@/domain/auth/authorization-policy";
import { getCurrentActorScope, requireAnyModuleAccess } from "@/lib/auth/server-scope";
import { checkRequestCsrf, noStoreHeaders } from "@/lib/auth/session-cookie";

export const dynamic = "force-dynamic";

const GROUP_SUBJECT_ACTIONS = new Set([
  "add-group-subject",
  "adjust-subject-hours",
  "set-subject-profile",
  "remove-group-subject"
]);

function json(body: object, status: number) {
  return NextResponse.json(body, { status, headers: noStoreHeaders });
}

export async function GET(request: NextRequest) {
  const scope = await requireAnyModuleAccess(["grupos", "asignaciones"]);
  if (!scope.ok) return json({ ok: false, reason: scope.reason }, scope.status);
  const result = await getPlanningGroup(scope.actor, request.nextUrl.searchParams.get("groupId"));
  return json(result.body, result.status);
}

export async function POST(request: NextRequest) {
  const csrf = checkRequestCsrf(request);
  if (!csrf.ok) return json({ ok: false, reason: csrf.reason }, 403);
  const scope = await getCurrentActorScope();
  if (!scope.ok) return json({ ok: false, reason: scope.reason }, scope.status);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, reason: "invalid-json" }, 400);
  }

  const action =
    body && typeof body === "object" && "action" in body && typeof (body as { action: unknown }).action === "string"
      ? (body as { action: string }).action
      : "";
  const allowed = GROUP_SUBJECT_ACTIONS.has(action)
    ? canAccessModule(scope.actor, "grupos").ok || canAccessModule(scope.actor, "asignaciones").ok
    : canAccessModule(scope.actor, "grupos").ok;

  if (!allowed) {
    return json({ ok: false, reason: "module-blocked" }, 403);
  }

  const result = await executePlanningCommand(scope.actor, body);
  return json(result.body, result.status);
}
