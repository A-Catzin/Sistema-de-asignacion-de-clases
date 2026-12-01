import Link from "next/link";
import { redirect } from "next/navigation";
import { FileSpreadsheet } from "lucide-react";
import { getReportData } from "@/application/reports/report-service";
import { ReportsPanel } from "@/features/reports/reports-panel";
import { requireModuleAccess } from "@/lib/auth/server-scope";

export const dynamic = "force-dynamic";

export default async function ReportsPage() {
  const scope = await requireModuleAccess("reportes");
  if (!scope.ok) {
    if (scope.status === 401 && scope.reason === "missing-session") {
      redirect("/login");
    }
    if (scope.status === 403 && scope.reason === "module-blocked") {
      redirect("/dashboard?notice=module-blocked");
    }
    redirect("/api/auth/clear");
  }

  const report = await getReportData(scope.actor);
  const initialRows = report.ok ? report.rows : [];
  const initialGroups = report.ok ? report.groups : [];

  return (
    <main id="main-content" tabIndex={-1} className="app-workspace">
      <header className="workspace-heading">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-md border border-line-subtle bg-brandSoft px-2.5 py-0.5 text-xs font-semibold text-brand">
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            Reportes y CSV
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Reportes de asignaciones activas
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/datos-incompletos"
            className="focus-ring rounded-md border border-line bg-panel px-3 py-2 text-xs font-semibold text-ink hover:bg-brandSoft"
          >
            Datos incompletos
          </Link>
          <Link
            href="/dashboard"
            className="focus-ring rounded-md border border-line bg-panel px-3 py-2 text-xs font-semibold text-ink hover:bg-brandSoft"
          >
            Volver al panel
          </Link>
        </div>
      </header>

      <ReportsPanel
        actorRole={scope.actor.role}
        initialGroups={initialGroups}
        initialRows={initialRows}
      />
    </main>
  );
}
