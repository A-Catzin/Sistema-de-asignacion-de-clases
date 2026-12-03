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

export function serializeCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>,
  options?: Readonly<{ includeBom?: boolean }>
): string {
  const headerLine = headers.map(escapeCsvCell).join(",");
  const dataLines = rows.map((row) => row.map(escapeCsvCell).join(","));
  const body = [headerLine, ...dataLines].join("\n");
  return options?.includeBom === false ? body : `\uFEFF${body}`;
}

export function normalizeCsvHeaderKey(raw: string): string {
  return raw
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

export type ParsedCsvRow = Readonly<{
  lineNumber: number;
  values: Readonly<Record<string, string>>;
}>;

export type ParseCsvResult =
  | Readonly<{ ok: true; headers: readonly string[]; rows: readonly ParsedCsvRow[] }>
  | Readonly<{ ok: false; error: string }>;

function detectCsvDelimiter(firstLine: string): "," | ";" {
  let inQuotes = false;
  let commas = 0;
  let semicolons = 0;
  for (let i = 0; i < firstLine.length; i += 1) {
    const ch = firstLine[i];
    if (ch === '"') {
      if (inQuotes && firstLine[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ",") commas += 1;
      else if (ch === ";") semicolons += 1;
    }
  }
  return semicolons > commas ? ";" : ",";
}

export function parseCsvRecords(rawCsv: string, maxRows = 500): ParseCsvResult {
  const cleaned = rawCsv.replace(/^\uFEFF/, "");
  if (!cleaned.trim()) {
    return { ok: false, error: "El archivo CSV está vacío." };
  }

  const firstNewline = cleaned.search(/\r?\n/);
  const firstLine = firstNewline === -1 ? cleaned : cleaned.slice(0, firstNewline);
  const delimiter = detectCsvDelimiter(firstLine);

  const records: Array<{ lineNumber: number; fields: string[] }> = [];
  let fields: string[] = [];
  let current = "";
  let inQuotes = false;
  let lineNumber = 1;
  let recordStartLine = 1;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        if (ch === "\n") lineNumber += 1;
        current += ch;
      }
      continue;
    }

    if (ch === '"' && current.length === 0) {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(current);
      current = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && cleaned[i + 1] === "\n") {
        i += 1;
      }
      fields.push(current);
      if (fields.some((cell) => cell.trim() !== "")) {
        records.push({ lineNumber: recordStartLine, fields });
      }
      fields = [];
      current = "";
      lineNumber += 1;
      recordStartLine = lineNumber;
    } else {
      current += ch;
    }
  }

  if (inQuotes) {
    return { ok: false, error: `Comilla sin cerrar cerca de la línea ${recordStartLine}.` };
  }

  if (current.length > 0 || fields.length > 0) {
    fields.push(current);
    if (fields.some((cell) => cell.trim() !== "")) {
      records.push({ lineNumber: recordStartLine, fields });
    }
  }

  if (records.length === 0) {
    return { ok: false, error: "El archivo CSV no contiene encabezados ni datos." };
  }

  const headerKeys = records[0].fields.map(normalizeCsvHeaderKey);
  if (headerKeys.every((key) => !key)) {
    return { ok: false, error: "Los encabezados del archivo CSV no son válidos." };
  }

  const dataRecords = records.slice(1);
  if (dataRecords.length === 0) {
    return { ok: false, error: "El archivo CSV no contiene filas de datos debajo del encabezado." };
  }
  if (dataRecords.length > maxRows) {
    return {
      ok: false,
      error: `El archivo supera el máximo permitido de ${maxRows} filas por carga.`
    };
  }

  const rows: ParsedCsvRow[] = dataRecords.map((record) => {
    const values: Record<string, string> = {};
    for (let col = 0; col < headerKeys.length; col += 1) {
      const key = headerKeys[col];
      if (!key) continue;
      values[key] = (record.fields[col] ?? "").trim();
    }
    return { lineNumber: record.lineNumber, values };
  });

  return { ok: true, headers: headerKeys, rows };
}
