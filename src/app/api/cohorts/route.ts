import { NextResponse, type NextRequest } from "next/server";
import { mutateCohort, readCohort } from "@/application/cohorts/cohort-service";
import { requireModuleAccess } from "@/lib/auth/server-scope";
import { checkRequestCsrf, noStoreHeaders } from "@/lib/auth/session-cookie";

export const dynamic = "force-dynamic";

function json(body: object, status: number) {
  return NextResponse.json(body, { status, headers: noStoreHeaders });
}

export async function GET(request: NextRequest) {
  const scope = await requireModuleAccess("cohortes");
  if (!scope.ok) return json({ ok: false, reason: scope.reason }, scope.status);
  const result = await readCohort(scope.actor, request.nextUrl.searchParams.get("cohortId"));
  return json(result.body, result.status);
}

export async function POST(request: NextRequest) {
  const csrf = checkRequestCsrf(request);
  if (!csrf.ok) return json({ ok: false, reason: csrf.reason }, 403);
  const scope = await requireModuleAccess("cohortes");
  if (!scope.ok) return json({ ok: false, reason: scope.reason }, scope.status);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, reason: "invalid-json" }, 400);
  }
  const result = await mutateCohort(scope.actor, body);
  return json(result.body, result.status);
}
