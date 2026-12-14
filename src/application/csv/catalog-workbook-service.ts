import "server-only";

import { createHash } from "node:crypto";
import { z } from "zod";
import { isValidCareerCode, isValidSubjectCode, normalizeCareerCode, normalizeSubjectCode } from "@/domain/academic/academic-offer";
import {
  WORKBOOK_ORDER, workbookCatalogRows, workbookRequestSchema,
  type WorkbookKind, type WorkbookPreview
} from "@/domain/academic/catalog-workbook";
import { canManageUsersAndAdminCatalogs, type ActorScope } from "@/domain/auth/authorization-policy";
import { getAdminFirestore } from "@/infrastructure/firebase/admin";
import {
  importCatalogRows, normalizeLookup, resolveModalityAndShift, splitTokens,
  validateCatalogImportAccess, type CsvImportSummary
} from "./csv-transfer-service";

type CatalogDocument = { id: string } & Partial<Record<
  "active" | "careerId" | "code" | "cycleId" | "deleted" | "email" | "name" | "quarter" | "status", unknown
>>;

const error = (status: number, message: string) => ({ status, body: { ok: false, error: message } });
const key = (...parts: unknown[]) => JSON.stringify(parts);
const int = (value: string, low: number, high: number) => Number.isInteger(Number(value)) && Number(value) >= low && Number(value) <= high;
const hours = (value: string, low: number) => {
  const n = Number(value.replace(",", "."));
  return Number.isFinite(n) && n >= low && n <= 99;
};

export async function processCatalogWorkbook(actor: NonNullable<ActorScope>, raw: unknown) {
  if (!canManageUsersAndAdminCatalogs(actor).ok) return error(403, "Solo Administración puede importar un paquete.");
  const input = workbookRequestSchema.safeParse(raw);
  if (!input.success) return error(400, "El paquete no es válido. Usa la plantilla y no excedas 500 filas.");

  const { catalogs, errors } = workbookCatalogRows(input.data.rows);
  for (const kind of catalogs.keys()) {
    const blocked = validateCatalogImportAccess(actor, kind);
    if (blocked) return error(blocked.status, blocked.error);
  }
  const db = getAdminFirestore();
  const needed = new Set<string>();
  if (["careers", "subjects", "groups"].some(k => catalogs.has(k as WorkbookKind))) needed.add("careers");
  if (catalogs.has("classrooms") || catalogs.has("groups")) needed.add("classrooms");
  if (catalogs.has("teachers")) needed.add("teachers");
  if (catalogs.has("teachers") || catalogs.has("subjects")) needed.add("teacherProfiles");
  if (catalogs.has("subjects") || catalogs.has("groups")) needed.add("subjects");
  if (catalogs.has("groups")) { needed.add("academicCycles"); needed.add("groups"); }

  const snapshots = await Promise.all([...needed].map(async name => [name, await db.collection(name).get()] as const));
  const data = new Map<string, CatalogDocument[]>(snapshots.map(([name, snapshot]) => [
    name, snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id }))
  ]));
  const careers = new Map((data.get("careers") ?? []).map(d => [normalizeCareerCode(String(d.code ?? "")), d]));
  const rooms = new Map((data.get("classrooms") ?? []).map(d => [normalizeLookup(String(d.name ?? "")), d.active === true]));
  const teacherDocuments = data.get("teachers") ?? [];
  const teachers = new Set(teacherDocuments.map(d => normalizeLookup(String(d.name ?? ""))));
  const teacherEmails = new Set(teacherDocuments.map(d => String(d.email ?? "").trim().toLowerCase()).filter(Boolean));
  const profiles = new Set((data.get("teacherProfiles") ?? []).filter(d => d.active === true)
    .flatMap(d => [d.code, d.name].map(value => normalizeLookup(String(value ?? "")))));
  const subjects = new Map((data.get("subjects") ?? []).map(d => [key(d.careerId, String(d.code ?? "").toUpperCase()), d.active === true]));
  const subjectNames = new Set((data.get("subjects") ?? []).map(d => key(d.careerId, d.quarter, normalizeLookup(String(d.name ?? "")))));
  const cycles = (data.get("academicCycles") ?? []).filter(d => d.active === true && d.status === "active");
  const groups = new Set((data.get("groups") ?? []).filter(d => d.deleted !== true)
    .map(d => key(d.cycleId, d.careerId, normalizeLookup(String(d.name ?? "")))));

  const preview: WorkbookPreview[] = [];
  for (const kind of WORKBOOK_ORDER) {
    const rows = catalogs.get(kind);
    if (!rows) continue;
    const result: WorkbookPreview = { kind, ready: 0, skipped: 0, errors: [] };
    const sheet = kind === "careers" || kind === "subjects" ? "offer" : kind === "groups" ? "groups" : "resources";
    for (const { lineNumber, values: v } of rows) {
      const report = (message: string) => result.errors.push({ sheet, line: lineNumber, message });
      const skip = () => { result.skipped += 1; };
      if (kind === "careers") {
        const code = normalizeCareerCode(v.codigo);
        if (!isValidCareerCode(code) || v.nombre.length < 2 || v.nombre.length > 160) { report("Código o nombre de carrera inválido."); continue; }
        const existing = careers.get(code);
        if (existing) {
          if (existing.active === true) skip(); else report("La carrera ya existe, pero está inactiva.");
          continue;
        }
        careers.set(code, { id: `new:${code}`, active: true, code, name: v.nombre });
      }
      if (kind === "classrooms") {
        const name = normalizeLookup(v.aula);
        if (name.length < 2 || v.aula.length > 120 || v.tipo.length > 60 || (v.capacidad && !int(v.capacidad, 0, 5000))) { report("Nombre, tipo o capacidad de aula inválidos."); continue; }
        if (rooms.has(name)) { if (rooms.get(name)) skip(); else report("El aula ya existe, pero está inactiva."); continue; }
        rooms.set(name, true);
      }
      if (kind === "teachers") {
        const name = normalizeLookup(v.nombre);
        const email = v.correo.toLowerCase();
        if (name.length < 2 || v.nombre.length > 160 || (v.correo && !z.email().safeParse(v.correo).success) ||
            (v.horasmaximas && !hours(v.horasmaximas, 0))) { report("Nombre, correo o tope de horas del docente inválidos."); continue; }
        if (splitTokens(v.especialidades).some(p => !profiles.has(normalizeLookup(p)))) { report("Hay especialidades docentes no registradas o inactivas."); continue; }
        if (teachers.has(name) || (email && teacherEmails.has(email))) { skip(); continue; }
        teachers.add(name);
        if (email) teacherEmails.add(email);
      }
      if (kind === "subjects" || kind === "groups") {
        const career = careers.get(normalizeCareerCode(v.carrera));
        if (!career || career.active !== true) { report(`Carrera no encontrada o inactiva: "${v.carrera}".`); continue; }
        const quarter = Number(v.cuatrimestre || "1");
        if (!int(String(quarter), 1, 12)) { report("El cuatrimestre debe estar entre 1 y 12."); continue; }
        if (kind === "subjects") {
          const code = normalizeSubjectCode(v.clave);
          if (!isValidSubjectCode(code) || v.materia.length < 2 || v.materia.length > 160 || !hours(v.horassemanales || "3", 0.01)) {
            report("Clave, nombre u horas semanales de materia inválidos."); continue;
          }
          if (splitTokens(v.perfilesrequeridos).some(p => !profiles.has(normalizeLookup(p)))) { report("Hay perfiles requeridos no registrados o inactivos."); continue; }
          const identifier = key(career.id, code);
          const subjectName = key(career.id, quarter, normalizeLookup(v.materia));
          if (subjects.has(identifier) || subjectNames.has(subjectName)) { skip(); continue; }
          subjects.set(identifier, true);
          subjectNames.add(subjectName);
        } else {
          const cycle = cycles.length === 1 ? cycles[0] : undefined;
          if (!cycle || (v.ciclo && normalizeCareerCode(v.ciclo) !== cycle.code)) { report("Indica la clave del único ciclo activo."); continue; }
          if (v.grupo.length < 2 || v.grupo.length > 120 || !resolveModalityAndShift(v.modalidad, v.turno)) { report("Nombre, modalidad o turno de grupo inválidos."); continue; }
          if (v.aula && normalizeLookup(v.aula) !== "VIRTUAL" && !rooms.get(normalizeLookup(v.aula))) { report(`Aula no encontrada o inactiva: "${v.aula}".`); continue; }
          const missing = splitTokens(v.materias).find(code => !subjects.get(key(career.id, code.toUpperCase())));
          if (missing) { report(`Materia "${missing}" no encontrada o inactiva para la carrera.`); continue; }
          const groupKey = key(cycle.id, career.id, normalizeLookup(v.grupo));
          if (groups.has(groupKey)) { skip(); continue; }
          groups.add(groupKey);
        }
      }
      result.ready += 1;
    }
    preview.push(result);
  }

  const revisions = snapshots.flatMap(([name, snapshot]) => snapshot.docs.map(doc => [name, doc.id, doc.updateTime?.seconds, doc.updateTime?.nanoseconds]));
  const fingerprint = createHash("sha256").update(JSON.stringify([actor.uid, input.data.rows, preview, revisions])).digest("hex");
  const hasErrors = errors.length > 0 || preview.some(p => p.errors.length > 0);
  if (input.data.mode === "preview") return { status: 200, body: { ok: true, preview, errors, fingerprint, hasErrors } };
  if (input.data.fingerprint !== fingerprint || hasErrors) return error(409, "El paquete tiene errores o cambió desde la revisión. Vuelve a revisar antes de importar.");

  const results: CsvImportSummary[] = [];
  for (const kind of WORKBOOK_ORDER) {
    const rows = catalogs.get(kind);
    if (!rows) continue;
    try {
      const result = await importCatalogRows(actor, kind, rows);
      if (!result.ok) return { status: 200, body: { ok: true, complete: false, results, stoppedAt: kind, error: result.error } };
      results.push(result.summary);
      if (result.summary.errorCount) return { status: 200, body: { ok: true, complete: false, results, stoppedAt: kind } };
    } catch {
      return { status: 200, body: { ok: true, complete: false, results, stoppedAt: kind,
        error: "No se pudo verificar el resultado de esta sección. Revisa los registros guardados antes de reintentar." } };
    }
  }
  return { status: 200, body: { ok: true, complete: true, results } };
}
