import { NextResponse, type NextRequest } from "next/server";
import { readDefinedSchedules } from "@/application/schedules/defined-schedules";
import { requireModuleAccess } from "@/lib/auth/server-scope";
import { noStoreHeaders } from "@/lib/auth/session-cookie";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const scope = await requireModuleAccess("horarios");
  const json = (body: object, status: number) => NextResponse.json(body, { status, headers: noStoreHeaders });
  if (!scope.ok) return json({ ok: false, reason: scope.reason }, scope.status);
  const entries = [...request.nextUrl.searchParams.entries()];
  if (new Set(entries.map(([key]) => key)).size !== entries.length)
    return json({ ok: false, reason: "duplicate-schedule-filter" }, 400);
  const result = await readDefinedSchedules(scope.actor, Object.fromEntries(entries));
  return json(result.body, result.status);
}
