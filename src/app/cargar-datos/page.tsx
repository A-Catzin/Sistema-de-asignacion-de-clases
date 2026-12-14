import Link from "next/link";
import { redirect } from "next/navigation";
import { GuidedImportCenter, type GuidedStepInfo } from "@/features/data-import/guided-import-center";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import { getCurrentActorScope } from "@/lib/auth/server-scope";
import { getCurrentServerSession } from "@/lib/auth/server-session";
import { isAdminRole } from "@/lib/auth/session-policy";

export const dynamic = "force-dynamic";

export default async function CargarDatosPage() {
  const session = await getCurrentServerSession();
  if (!session.ok) {
    if (session.reason === "missing-session") {
      redirect("/login");
    }
    redirect("/api/auth/clear");
  }

  const scope = await getCurrentActorScope();
  if (!scope.ok) {
    redirect("/api/auth/clear");
  }

  const admin = isAdminRole(session.user.role);
  const blocked = new Set(scope.actor.blockedModules ?? []);
  const db = getAdminFirestore();

  const [careersSnap, subjectsSnap, teachersSnap, classroomsSnap, cyclesSnap, groupsSnap] =
    await Promise.all([
      db.collection("careers").where("active", "==", true).get(),
      db.collection("subjects").where("active", "==", true).get(),
      db.collection("teachers").where("active", "==", true).get(),
      db.collection("classrooms").where("active", "==", true).get(),
      db.collection("academicCycles").where("status", "==", "active").limit(1).get(),
      db.collection("groups").get()
    ]);

  const activeCycleDoc = cyclesSnap.docs[0];
  const activeCycleId = activeCycleDoc?.id ?? null;
  const activeCycleLabel = activeCycleDoc
    ? `${String(activeCycleDoc.data().name ?? activeCycleDoc.data().code ?? activeCycleDoc.id)}`
    : null;

  const allowedCareers = new Set(scope.actor.careerIds);
  const subjectsCount = admin
    ? subjectsSnap.size
    : subjectsSnap.docs.filter((d) => allowedCareers.has(String(d.data().careerId ?? ""))).length;
  const groupsCount = groupsSnap.docs.filter((d) => {
    const data = d.data();
    if (activeCycleId && data.cycleId !== activeCycleId) return false;
    return admin || allowedCareers.has(String(data.careerId ?? ""));
  }).length;

  const allSteps: GuidedStepInfo[] = [];

  if (admin && !blocked.has("carreras")) {
    allSteps.push({
      kind: "careers",
      shortLabel: "Carreras",
      label: "Carreras institucionales",
      description:
        "Empieza por registrar las carreras activas. Todas las materias y grupos dependen de que su clave de carrera exista primero.",
      columnsHint: "Columnas: Clave, Nombre (ejemplo: ISC, Ingeniería en Sistemas).",
      manualHref: "/carreras",
      manualLabel: "Ir a Oferta académica",
      count: careersSnap.size
    });
  }

  if (!blocked.has("carreras")) {
    allSteps.push({
      kind: "subjects",
      shortLabel: "Materias",
      label: "Materias por carrera",
      description:
        "Carga el plan de materias con su clave única por carrera, cuatrimestre, horas semanales y perfiles docentes compatibles.",
      columnsHint: "Columnas: Carrera, Clave, Materia, Cuatrimestre, HorasSemanales, PerfilesRequeridos.",
      manualHref: "/carreras",
      manualLabel: "Ir a Oferta académica",
      count: subjectsCount
    });
  }

  if (!blocked.has("docentes")) {
    allSteps.push({
      kind: "teachers",
      shortLabel: "Docentes",
      label: "Padrón de docentes",
      description:
        "Sube a los docentes con su tope máximo de horas semanales y especialidades para que el sistema evite choques y sobrecargas.",
      columnsHint: "Columnas: Nombre, Correo, HorasMaximas, Especialidades, Notas.",
      manualHref: "/docentes",
      manualLabel: "Ir a Docentes y carga",
      count: teachersSnap.size
    });
  }

  if (admin && !blocked.has("aulas")) {
    allSteps.push({
      kind: "classrooms",
      shortLabel: "Aulas",
      label: "Aulas y espacios físicos",
      description:
        "Registra los salones y laboratorios disponibles para asignarlos a los grupos presenciales sin empalmes.",
      columnsHint: "Columnas: Aula, Tipo, Capacidad.",
      manualHref: "/aulas",
      manualLabel: "Ir a Aulas y bloques",
      count: classroomsSnap.size
    });
  }

  if (!blocked.has("grupos")) {
    allSteps.push({
      kind: "groups",
      shortLabel: "Grupos",
      label: "Grupos del ciclo activo",
      description:
        "Por último, crea los grupos del ciclo vigente indicando modalidad, turno, aula y las materias que cursarán.",
      columnsHint: "Columnas: Carrera, Grupo, Cuatrimestre, Modalidad, Turno, Aula, Ciclo, Materias.",
      manualHref: "/grupos",
      manualLabel: "Ir a Planificación de grupos",
      count: groupsCount
    });
  }

  return (
    <main id="main-content" tabIndex={-1} className="app-workspace">
      <header className="workspace-heading">
        <div>
          <h1 className="font-bold text-ink">Centro de carga de datos</h1>
          <p className="mt-1 text-sm text-muted">
            Carga tu información en orden paso a paso desde CSV, o salta directo al catálogo que necesites ajustar.
          </p>
        </div>
        <Link
          href="/dashboard"
          className="focus-ring inline-flex min-h-[44px] items-center rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-[#1e3a5f] shadow-subtle transition-colors hover:border-[#d1dbeb] hover:bg-[#e8edf5] dark:border-line dark:bg-secondary dark:text-brand"
        >
          Volver al panel
        </Link>
      </header>

      <GuidedImportCenter
        steps={allSteps}
        isAdmin={admin}
        activeCycleLabel={activeCycleLabel}
      />
    </main>
  );
}
