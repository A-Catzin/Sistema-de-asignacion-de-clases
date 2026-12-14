import { strToU8, Unzip, UnzipInflate, zipSync } from "fflate";
import { MAX_WORKBOOK_BYTES, MAX_WORKBOOK_CELL_LENGTH, MAX_WORKBOOK_ROWS, WORKBOOK_SHEETS, type WorkbookRow, type WorkbookSheet } from "@/domain/academic/catalog-workbook";

const spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageNs = "http://schemas.openxmlformats.org/package/2006";
const contentTypes = "http://schemas.openxmlformats.org/package/2006/content-types";
const workbookMime = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAX_XML_BYTES = 5_000_000;
const MAX_ZIP_ENTRIES = 128;

const escapeXml = (value: string) => value.replace(/[<>&"']/g, token =>
  ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[token] ?? token);

export function createCatalogWorkbook(rows: readonly WorkbookRow[] = []) {
  const sheets = Object.entries(WORKBOOK_SHEETS) as [WorkbookSheet, typeof WORKBOOK_SHEETS[WorkbookSheet]][];
  const parts: Record<string, string> = {
    "[Content_Types].xml": `${xml}<Types xmlns="${contentTypes}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${workbookMime}.sheet.main+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${workbookMime}.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `${xml}<Relationships xmlns="${packageNs}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${xml}<workbook xmlns="${spreadsheet}" xmlns:r="${rel}"><sheets>${sheets.map(([, sheet], i) => `<sheet name="${sheet.title}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${xml}<Relationships xmlns="${packageNs}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>`
  };
  for (const [i, [sheet, spec]] of sheets.entries()) {
    const entries = [{ line: 1, cells: spec.headers }, ...rows.filter(r => r.sheet === sheet)];
    const grid = entries.map(({ line, cells }) => `<row r="${line}">${cells.map((cell, j) =>
      `<c r="${String.fromCharCode(65 + j)}${line}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(cell)}</t></is></c>`).join("")}</row>`).join("");
    parts[`xl/worksheets/sheet${i + 1}.xml`] = `${xml}<worksheet xmlns="${spreadsheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="${spec.headers.length}" width="23" customWidth="1"/></cols><sheetData>${grid}</sheetData></worksheet>`;
  }
  return zipSync(Object.fromEntries(Object.entries(parts).map(([path, content]) => [path, strToU8(content)])));
}

function readXmlParts(source: Uint8Array) {
  if (source.length > MAX_WORKBOOK_BYTES || source.length < 4 || source[0] !== 0x50 || source[1] !== 0x4b) {
    throw new Error("Selecciona un archivo XLSX de hasta 1 MB.");
  }
  const parts = new Map<string, string>();
  const seen = new Set<string>();
  let expanded = 0;
  let count = 0;
  const archive = new Unzip(file => {
    if (++count > MAX_ZIP_ENTRIES) throw new Error("El archivo contiene demasiadas entradas.");
    if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/sheet[1-9]\d*\.xml)$/.test(file.name)) return;
    if (seen.has(file.name)) throw new Error("El archivo XLSX contiene entradas repetidas.");
    seen.add(file.name);
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let text = "";
    file.ondata = (failure, bytes, final) => {
      if (failure) throw new Error("El archivo XLSX está dañado.");
      expanded += bytes.length;
      if (expanded > MAX_XML_BYTES) throw new Error("El contenido del libro es demasiado grande.");
      text += decoder.decode(bytes, { stream: !final });
      if (final) parts.set(file.name, text);
    };
    file.start();
  });
  archive.register(UnzipInflate);
  for (let i = 0; i < source.length; i += 4096) archive.push(source.subarray(i, i + 4096), i + 4096 >= source.length);
  return parts;
}

const elements = (document: Document | Element, name: string) => Array.from(document.getElementsByTagNameNS("*", name));
const textNodes = (element: Element) => elements(element, "t").map(t => t.textContent).join("");
const labels = (value: string) => value.trim().normalize("NFC").toLowerCase();

export function readCatalogWorkbook(input: Uint8Array): WorkbookRow[] {
  const parts = readXmlParts(input);
  const parse = (name: string) => {
    const documentText = parts.get(name);
    if (!documentText || /<!DOCTYPE|<!ENTITY/i.test(documentText)) throw new Error("No se pudo leer la estructura del XLSX.");
    const document = new DOMParser().parseFromString(documentText, "application/xml");
    if (elements(document, "parsererror").length) throw new Error("No se pudo leer la estructura del XLSX.");
    return document;
  };
  const relationships = new Map(elements(parse("xl/_rels/workbook.xml.rels"), "Relationship")
    .filter(el => el.getAttribute("Type") === `${rel}/worksheet` && el.getAttribute("TargetMode") !== "External")
    .map(el => [el.getAttribute("Id"), el.getAttribute("Target") ?? ""]));
  const shared = parts.has("xl/sharedStrings.xml")
    ? elements(parse("xl/sharedStrings.xml"), "si").map(textNodes) : [];
  const rows: WorkbookRow[] = [];
  const seen = new Set<WorkbookSheet>();
  for (const tab of elements(parse("xl/workbook.xml"), "sheet")) {
    const sheet = (Object.keys(WORKBOOK_SHEETS) as WorkbookSheet[]).find(key =>
      labels(WORKBOOK_SHEETS[key].title) === labels(tab.getAttribute("name") ?? ""));
    if (!sheet || seen.has(sheet)) throw new Error("El libro contiene pestañas desconocidas o repetidas. Usa la plantilla.");
    seen.add(sheet);
    const target = relationships.get(tab.getAttributeNS(rel, "id") ?? tab.getAttribute("r:id"));
    const path = target?.startsWith("/xl/") ? target.slice(1) : `xl/${target ?? ""}`;
    const doc = parse(path);
    if (elements(doc, "f").length) throw new Error("El archivo contiene fórmulas. Sustitúyelas por valores antes de cargarlo.");
    const spec = WORKBOOK_SHEETS[sheet];
    const visited = new Set<number>();
    const grid = elements(doc, "row");
    for (const row of grid) {
      const line = Number(row.getAttribute("r"));
      if (!Number.isInteger(line) || line < 1 || line > 10_000 || visited.has(line)) throw new Error("Número de fila inválido o repetido.");
      visited.add(line);
      const cells = Array<string>(spec.headers.length).fill("");
      const columns = new Set<number>();
      for (const cell of elements(row, "c")) {
        const ref = /^([A-Z]+)([1-9]\d*)$/.exec(cell.getAttribute("r") ?? "");
        if (!ref || Number(ref[2]) !== line) throw new Error("Una celda no coincide con su número de fila.");
        const col = [...ref[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
        let value = elements(cell, "v")[0]?.textContent ?? "";
        const type = cell.getAttribute("t");
        if (type === "s") {
          if (!/^\d+$/.test(value) || shared[Number(value)] === undefined) throw new Error("Referencia de texto inválida.");
          value = shared[Number(value)];
        } else if (type === "inlineStr") value = textNodes(cell);
        else if (type === "e" || type === "b" || type === "d") throw new Error("Usa texto o números en las celdas de la plantilla.");
        if (!value.trim()) continue;
        if (col >= cells.length || value.trim().length > MAX_WORKBOOK_CELL_LENGTH || columns.has(col)) throw new Error("Hay datos fuera de las columnas o celdas demasiado largas.");
        columns.add(col);
        cells[col] = value.trim();
      }
      if (line === 1) {
        if (spec.headers.some((header, i) => labels(header) !== labels(cells[i]))) throw new Error(`Revisa los encabezados de «${spec.title}».`);
      } else if (cells.some(Boolean)) {
        if (rows.length >= MAX_WORKBOOK_ROWS) throw new Error("El libro supera el límite de 500 filas.");
        rows.push({ sheet, line, cells });
      }
    }
    if (!visited.has(1)) throw new Error(`Faltan los encabezados de «${spec.title}».`);
  }
  if (!rows.length) throw new Error("Agrega datos en al menos una pestaña.");
  return rows;
}
