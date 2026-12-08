import Link from "next/link";
import { redirect } from "next/navigation";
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
  const initialTeachers = report.ok ? report.teachers : [];
  const initialCycles = report.ok ? report.cycles : [];
  const initialCycleId = report.ok ? report.selectedCycleId : null;

  return (
    <main id="main-content" tabIndex={-1} className="app-workspace">
      <header className="workspace-heading">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight text-ink">
            Reportes de asignaciones activas
          </h1>
          <p className="text-sm text-muted">
            Filtra asignaciones por ciclo, grupo o docente y descarga catálogos y horarios en CSV. Por defecto se muestra el ciclo activo.
          </p>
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
        initialTeachers={initialTeachers}
        initialRows={initialRows}
        initialCycles={initialCycles}
        initialCycleId={initialCycleId}
      />
    </main>
  );
}
