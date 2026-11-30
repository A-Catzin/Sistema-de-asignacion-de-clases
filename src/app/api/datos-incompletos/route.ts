import { NextResponse } from "next/server";
import { getIncompleteData } from "@/application/reports/incomplete-data-service";
import { requireModuleAccess } from "@/lib/auth/server-scope";
import { noStoreHeaders } from "@/lib/auth/session-cookie";

export const dynamic = "force-dynamic";

export async function GET() {
  const scope = await requireModuleAccess("datos_incompletos");
  if (!scope.ok) {
    return NextResponse.json(
      { ok: false, reason: scope.reason, error: "No autorizado." },
      { status: scope.status, headers: noStoreHeaders }
    );
  }

  const result = await getIncompleteData(scope.actor);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, reason: result.reason, error: result.error },
      { status: result.status, headers: noStoreHeaders }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      total: result.issues.length,
      summary: result.summary,
      issues: result.issues
    },
    { status: 200, headers: noStoreHeaders }
  );
}
