import { NextResponse, type NextRequest } from "next/server";
import { exportCsvByKind } from "@/application/csv/csv-transfer-service";
import { getCurrentActorScope } from "@/lib/auth/server-scope";
import { noStoreHeaders } from "@/lib/auth/session-cookie";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const scope = await getCurrentActorScope();
  if (!scope.ok) {
    return NextResponse.json(
      { ok: false, reason: scope.reason, error: "No autorizado." },
      { status: scope.status, headers: noStoreHeaders }
    );
  }

  const sp = request.nextUrl.searchParams;
  const kind = sp.get("kind")?.trim() ?? "";
  const template = sp.get("template") === "1" || sp.get("template") === "true";
  const careerId = sp.get("careerId")?.trim() || undefined;
  const cycleId = sp.get("cycleId")?.trim() || undefined;
  const teacherId = sp.get("teacherId")?.trim() || undefined;
  const groupId = sp.get("groupId")?.trim() || undefined;

  const result = await exportCsvByKind(scope.actor, {
    kind,
    template,
    careerId,
    cycleId,
    teacherId,
    groupId
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, reason: result.reason, error: result.error },
      { status: result.status, headers: noStoreHeaders }
    );
  }

  return new NextResponse(result.csv, {
    status: 200,
    headers: {
      ...noStoreHeaders,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${result.filename}"`,
      "X-Content-Type-Options": "nosniff"
    }
  });
}
