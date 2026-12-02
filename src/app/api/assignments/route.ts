import { NextResponse, type NextRequest } from "next/server";
import { mutateAssignment } from "@/application/assignments/assignment-service";
import { requireAnyModuleAccess } from "@/lib/auth/server-scope";
import { checkRequestCsrf, noStoreHeaders } from "@/lib/auth/session-cookie";

export const dynamic = "force-dynamic";

function json(body: object, status: number) {
  return NextResponse.json(body, { status, headers: noStoreHeaders });
}

export async function POST(request: NextRequest) {
  const csrf = checkRequestCsrf(request);
  if (!csrf.ok) return json({ ok: false, reason: csrf.reason }, 403);
  const scope = await requireAnyModuleAccess(["grupos", "asignaciones"]);
  if (!scope.ok) return json({ ok: false, reason: scope.reason }, scope.status);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, reason: "invalid-json" }, 400);
  }
  const result = await mutateAssignment(scope.actor, body);
  return json(result.body, result.status);
}
