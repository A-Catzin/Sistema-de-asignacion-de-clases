import { z } from "zod";
import type { ParsedCsvRow } from "@/domain/reports/csv";

export const WORKBOOK_SHEETS = {
  offer: { title: "Oferta académica", headers: ["Tipo", "Código", "Nombre", "Carrera", "Clave", "Materia", "Cuatrimestre", "HorasSemanales", "PerfilesRequeridos"] },
  resources: { title: "Recursos", headers: ["Tipo", "Nombre", "Correo", "HorasMaximas", "Especialidades", "Notas", "Aula", "TipoAula", "Capacidad"] },
  groups: { title: "Grupos", headers: ["Carrera", "Grupo", "Cuatrimestre", "Modalidad", "Turno", "Aula", "Ciclo", "Materias"] }
} as const;

export const WORKBOOK_ORDER = ["careers", "classrooms", "teachers", "subjects", "groups"] as const;
export type WorkbookKind = typeof WORKBOOK_ORDER[number];
export type WorkbookSheet = keyof typeof WORKBOOK_SHEETS;
export const MAX_WORKBOOK_ROWS = 500;
export const MAX_WORKBOOK_BYTES = 1_000_000;
export const MAX_WORKBOOK_CELL_LENGTH = 500;
// 500 × 9 × 500 UTF-16 units at up to 3 UTF-8 bytes, plus the browser JSON structure.
export const MAX_WORKBOOK_REQUEST_BYTES = 7_000_000;

const rowSchema = z.object({
  sheet: z.enum(["offer", "resources", "groups"]),
  line: z.number().int().min(2).max(10_000),
  cells: z.array(z.string().trim().max(MAX_WORKBOOK_CELL_LENGTH)).max(9)
}).strict();
export const workbookRequestSchema = z.object({
  mode: z.enum(["preview", "commit"]),
  rows: z.array(rowSchema).min(1).max(MAX_WORKBOOK_ROWS),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/).optional()
}).strict();

export type WorkbookRow = z.infer<typeof rowSchema>;
export type WorkbookIssue = { sheet: WorkbookSheet; line: number; message: string };
export type WorkbookPreview = { kind: WorkbookKind; ready: number; skipped: number; errors: WorkbookIssue[] };

const variants: Record<"offer" | "resources", Record<string, { kind: WorkbookKind; keys: string[] }>> = {
  offer: {
    carrera: { kind: "careers", keys: ["codigo", "nombre", "", "", "", "", "", ""] },
    materia: { kind: "subjects", keys: ["", "", "carrera", "clave", "materia", "cuatrimestre", "horassemanales", "perfilesrequeridos"] }
  },
  resources: {
    docente: { kind: "teachers", keys: ["nombre", "correo", "horasmaximas", "especialidades", "notas", "", "", ""] },
    aula: { kind: "classrooms", keys: ["", "", "", "", "", "aula", "tipo", "capacidad"] }
  }
};

export function workbookCatalogRows(rows: readonly WorkbookRow[]) {
  const catalogs = new Map<WorkbookKind, ParsedCsvRow[]>();
  const errors: WorkbookIssue[] = [];
  const seen = new Set<string>();
  for (const { sheet, line, cells } of rows) {
    const issue = (message: string) => errors.push({ sheet, line, message });
    const location = `${sheet}:${line}`;
    if (seen.has(location) || cells.length !== WORKBOOK_SHEETS[sheet].headers.length || !cells.some(Boolean)) {
      issue("Fila repetida, vacía o con columnas incorrectas.");
      continue;
    }
    seen.add(location);
    const type = cells[0].toLowerCase();
    const variant = sheet === "groups"
      ? { kind: "groups" as const, keys: ["carrera", "grupo", "cuatrimestre", "modalidad", "turno", "aula", "ciclo", "materias"] }
      : Object.hasOwn(variants[sheet], type) ? variants[sheet][type] : undefined;
    if (!variant) {
      issue(sheet === "offer" ? "Tipo debe ser Carrera o Materia." : "Tipo debe ser Docente o Aula.");
      continue;
    }
    const values = sheet === "groups" ? cells : cells.slice(1);
    if (values.some((value, i) => value && !variant.keys[i])) {
      issue("Hay datos en columnas que no aplican al tipo de fila.");
      continue;
    }
    const list = catalogs.get(variant.kind) ?? [];
    list.push({ lineNumber: line, values: Object.fromEntries(variant.keys.flatMap((key, i) => key ? [[key, values[i]]] : [])) });
    catalogs.set(variant.kind, list);
  }
  return { catalogs, errors };
}
