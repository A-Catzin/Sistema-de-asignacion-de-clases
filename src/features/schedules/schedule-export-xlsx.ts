import { strToU8, zipSync } from "fflate";
import { escapeScheduleMarkup, sheetStyles, type ScheduleSheet } from "./schedule-export-layout";

const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const spreadsheetNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const relationshipNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageNs = "http://schemas.openxmlformats.org/package/2006";

function columnName(number: number): string {
  let name = "";
  for (let n = number; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

const solid = (rgb: string) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
const font = (bold: boolean, color: string) =>
  `<font>${bold ? "<b/>" : ""}<sz val="11"/><color rgb="FF${color}"/><name val="Calibri"/></font>`;
const format = (fontId: number, fillId: number, horizontal = "center") =>
  `<xf numFmtId="0" fontId="${fontId}" fillId="${fillId}" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${horizontal}" vertical="center" wrapText="1"/></xf>`;
const edge = (name: string) => `<${name} style="thin"><color rgb="FF52637A"/></${name}>`;

const styles = `${xml}<styleSheet xmlns="${spreadsheetNs}">
<fonts count="3">${font(false, "0F172A")}${font(true, "FFFFFF")}${font(true, "1E3A5F")}</fonts>
<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${solid("1E3A5F")}${solid("E2E8F0")}${solid("475569")}</fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${["left","right","top","bottom"].map(edge).join("")}<diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6">${format(0, 0)}${format(1, 2, "left")}${format(2, 3)}${format(1, 2)}${format(1, 4)}${format(2, 0)}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

export function createScheduleXlsx(sheet: ScheduleSheet): Uint8Array {
  const merges: string[] = [];
  const rows = sheet.rows.map((row, index) => {
    const rowNumber = index + 1;
    let column = 1;
    let lines = 1;
    const cells = row.map(({ text, span, style }) => {
      const from = `${columnName(column)}${rowNumber}`;
      const styleId = sheetStyles.indexOf(style);
      lines = Math.max(lines, text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / (24 * span))), 0));
      if (span > 1) merges.push(`${from}:${columnName(column + span - 1)}${rowNumber}`);
      column += span;
      return `<c r="${from}" s="${styleId}" t="inlineStr"><is><t xml:space="preserve">${escapeScheduleMarkup(text)}</t></is></c>`;
    }).join("");
    return `<row r="${rowNumber}" ht="${Math.min(400, Math.max(22, lines * 15 + 6))}" customHeight="1">${cells}</row>`;
  }).join("");
  const parts = {
    "[Content_Types].xml": `${xml}<Types xmlns="${packageNs}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    "_rels/.rels": `${xml}<Relationships xmlns="${packageNs}/relationships"><Relationship Id="rId1" Type="${relationshipNs}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `${xml}<workbook xmlns="${spreadsheetNs}" xmlns:r="${relationshipNs}"><sheets><sheet name="Horario" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `${xml}<Relationships xmlns="${packageNs}/relationships"><Relationship Id="rId1" Type="${relationshipNs}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${relationshipNs}/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": styles,
    "xl/worksheets/sheet1.xml": `${xml}<worksheet xmlns="${spreadsheetNs}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><cols><col min="1" max="${sheet.columns}" width="30" customWidth="1"/></cols><sheetData>${rows}</sheetData>
${merges.length ? `<mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>` : ""}
<pageMargins left="0.3" right="0.3" top="0.3" bottom="0.3" header="0" footer="0"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`
  };
  return zipSync(Object.fromEntries(Object.entries(parts).map(([name, content]) => [name, strToU8(content)])));
}
