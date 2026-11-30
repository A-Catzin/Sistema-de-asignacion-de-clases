import Link from "next/link";
import { redirect } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { getIncompleteData } from "@/application/reports/incomplete-data-service";
import { IncompleteDataPanel } from "@/features/reports/incomplete-data-panel";
import { requireModuleAccess } from "@/lib/auth/server-scope";

export const dynamic = "force-dynamic";

export default async function IncompleteDataPage() {
  const scope = await requireModuleAccess("datos_incompletos");
  if (!scope.ok) {
    if (scope.status === 401 && scope.reason === "missing-session") {
      redirect("/login");
    }
    if (scope.status === 403 && scope.reason === "module-blocked") {
      redirect("/dashboard?notice=module-blocked");
    }
    redirect("/api/auth/clear");
  }

  const data = await getIncompleteData(scope.actor);
  const initialSummary = data.ok
    ? data.summary
    : { docentes: 0, materias: 0, grupos: 0, asignaciones: 0 };
  const initialIssues = data.ok ? data.issues : [];

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-card p-6 shadow-subtle">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-md border border-line-subtle bg-brandSoft px-2.5 py-0.5 text-xs font-semibold text-brand">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Datos incompletos · T21
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Auditoría de datos incompletos por ámbito
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/reportes"
            className="focus-ring rounded-md border border-line bg-panel px-3 py-2 text-xs font-semibold text-ink hover:bg-brandSoft"
          >
            Reportes y CSV
          </Link>
          <Link
            href="/dashboard"
            className="focus-ring rounded-md border border-line bg-panel px-3 py-2 text-xs font-semibold text-ink hover:bg-brandSoft"
          >
            Volver al panel
          </Link>
        </div>
      </header>

      <IncompleteDataPanel
        actorRole={scope.actor.role}
        initialIssues={initialIssues}
        initialSummary={initialSummary}
      />
    </main>
  );
}
