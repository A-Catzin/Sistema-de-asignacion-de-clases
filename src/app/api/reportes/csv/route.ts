import { NextResponse, type NextRequest } from "next/server";
import { getReportData } from "@/application/reports/report-service";
import { rowsToCsv } from "@/domain/reports/csv";
import { requireModuleAccess } from "@/lib/auth/server-scope";
import { noStoreHeaders } from "@/lib/auth/session-cookie";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const scope = await requireModuleAccess("reportes");
  if (!scope.ok) {
    return NextResponse.json(
      { ok: false, reason: scope.reason, error: "No autorizado." },
      { status: scope.status, headers: noStoreHeaders }
    );
  }

  const groupId = request.nextUrl.searchParams.get("groupId")?.trim() || undefined;
  const teacherId = request.nextUrl.searchParams.get("teacherId")?.trim() || undefined;
  const cycleId = request.nextUrl.searchParams.get("cycleId")?.trim() || undefined;
  const result = await getReportData(scope.actor, { groupId, teacherId, cycleId });
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, reason: result.reason, error: result.error },
      { status: result.status, headers: noStoreHeaders }
    );
  }

  const csv = rowsToCsv(result.rows);
  const safeGroupSlug = groupId ? groupId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16) : "";
  const safeTeacherSlug = teacherId ? teacherId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 16) : "";
  const filename = safeGroupSlug
    ? `reporte-grupo-${safeGroupSlug}.csv`
    : safeTeacherSlug
      ? `reporte-docente-${safeTeacherSlug}.csv`
      : `reporte-completo-${new Date().toISOString().slice(0, 10)}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      ...noStoreHeaders,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff"
    }
  });
}
