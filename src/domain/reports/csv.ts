export type ReportRow = Readonly<{
  ciclo: string;
  carrera: string;
  grupo: string;
  modalidad: string;
  turno: string;
  materia: string;
  docente: string;
  dia: string;
  hora: string;
  aula: string;
}>;

export const REPORT_CSV_HEADERS = [
  "Ciclo",
  "Carrera",
  "Grupo",
  "Modalidad",
  "Turno",
  "Materia",
  "Docente",
  "Dia",
  "Hora",
  "Aula"
] as const;

export function escapeCsvCell(cell: unknown): string {
  const value = cell === null || cell === undefined ? "" : String(cell);
  const safeValue =
    /^\s*[=+\-@]/.test(value) || /^[\t\r]/.test(value) ? `'${value}` : value;
  return `"${safeValue.replace(/"/g, '""')}"`;
}

export function rowsToCsv(rows: readonly ReportRow[]): string {
  const lines = rows.map((row) =>
    [
      row.ciclo,
      row.carrera,
      row.grupo,
      row.modalidad,
      row.turno,
      row.materia,
      row.docente,
      row.dia,
      row.hora,
      row.aula
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  return [REPORT_CSV_HEADERS.join(","), ...lines].join("\n");
}
