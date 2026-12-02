import Link from "next/link";
import { redirect } from "next/navigation";
import { listTeacherProfiles } from "@/application/academic/offer-service";
import {
  listCoordinatorOptions,
  listTeachers
} from "@/application/teachers/teacher-service";
import { TeachersPanel } from "@/features/teachers/teachers-panel";
import { requireModuleAccess } from "@/lib/auth/server-scope";
import { isAdminRole } from "@/lib/auth/session-policy";

export const dynamic = "force-dynamic";

export default async function TeachersPage() {
  const scope = await requireModuleAccess("docentes");
  if (!scope.ok) {
    if (scope.status === 401 && scope.reason === "missing-session") {
      redirect("/login");
    }
    if (scope.status === 403 && scope.reason === "module-blocked") {
      redirect("/dashboard?notice=module-blocked");
    }
    redirect("/api/auth/clear");
  }

  const [teachersResult, profilesResult, coordinatorsResult] = await Promise.all([
    listTeachers(scope.actor),
    listTeacherProfiles(scope.actor),
    isAdminRole(scope.actor.role)
      ? listCoordinatorOptions(scope.actor)
      : Promise.resolve({ ok: true as const, coordinators: [] })
  ]);

  const initialTeachers = teachersResult.ok ? teachersResult.teachers : [];
  const initialProfiles = profilesResult.ok ? profilesResult.profiles : [];
  const coordinators = coordinatorsResult.ok ? coordinatorsResult.coordinators : [];

  return (
    <main id="main-content" tabIndex={-1} className="app-workspace">
      <header className="workspace-heading">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Directorio de docentes
          </h1>
          <p className="max-w-2xl text-sm text-muted">
            Consulta disponibilidad horaria, especialidades autorizadas y coordinaciones vinculadas.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="focus-ring rounded-md border border-line bg-card px-3.5 py-2 text-sm font-semibold text-ink hover:bg-brandSoft"
        >
          Volver al panel
        </Link>
      </header>

      <TeachersPanel
        actorRole={scope.actor.role}
        coordinators={coordinators}
        initialProfiles={initialProfiles}
        initialTeachers={initialTeachers}
      />
    </main>
  );
}
