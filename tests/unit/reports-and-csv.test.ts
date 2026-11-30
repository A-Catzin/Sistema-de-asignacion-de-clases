import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { escapeCsvCell, REPORT_CSV_HEADERS, rowsToCsv } from "../../src/domain/reports/csv";
import { evaluateIncompleteData } from "../../src/domain/reports/incomplete-data";

const rootDir = path.resolve(__dirname, "../..");

describe("T21 CSV serialization, formula neutralization, and incomplete-data indicators", () => {
  it.each([
    "=2+2",
    "+cmd",
    "-10+20",
    "@SUM(A1:A2)",
    '  =HYPERLINK("https://example.test")',
    "\t=1+1",
    "\r=1+1"
  ])("AC34: neutralizes formula-like CSV cell: %s", (formula) => {
    expect(escapeCsvCell(formula)).toBe(`"'${formula.replace(/"/g, '""')}"`);
  });

  it("AC34: escapes double quotes, commas, and newlines while keeping normal text intact", () => {
    expect(escapeCsvCell('Ana "Coordinación"')).toBe('"Ana ""Coordinación"""');
    expect(escapeCsvCell("Grupo A, Lab 1\nTurno M")).toBe('"Grupo A, Lab 1\nTurno M"');
    expect(escapeCsvCell(null)).toBe('""');
  });

  it("AC33 + PD-10: exports exact 10 reference columns in reference order", () => {
    expect(REPORT_CSV_HEADERS).toEqual([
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
    ]);

    const csv = rowsToCsv([
      {
        ciclo: "2026-3",
        carrera: "ISC",
        grupo: "ISC-3A",
        modalidad: "escolarizado",
        turno: "matutino",
        materia: "Bases de Datos",
        docente: "Dra. Ana",
        dia: "LUN",
        hora: "08:00-09:30",
        aula: "A-101"
      }
    ]);

    const lines = csv.split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe("Ciclo,Carrera,Grupo,Modalidad,Turno,Materia,Docente,Dia,Hora,Aula");
    expect(lines[1]).toBe(
      '"2026-3","ISC","ISC-3A","escolarizado","matutino","Bases de Datos","Dra. Ana","LUN","08:00-09:30","A-101"'
    );
  });

  it("AC36 + PD-10: detects incomplete indicators across teachers, subjects, groups, and assignments", () => {
    const result = evaluateIncompleteData({
      teachers: [
        {
          id: "t-1",
          name: "Docente Incompleto",
          email: null,
          maxHoursHundredths: 0,
          activeAssignedHoursHundredths: 200,
          active: true,
          responsibleCoordinatorId: null,
          availableProfileCodes: []
        }
      ],
      subjects: [
        {
          id: "s-1",
          careerId: "c-1",
          careerLabel: "ISC",
          quarter: 1,
          name: "Materia Sin Perfil",
          normalizedName: "MATERIA SIN PERFIL",
          defaultHoursHundredths: 400,
          active: true,
          requiredProfileCodes: []
        }
      ],
      groups: [
        {
          id: "g-1",
          careerId: "c-1",
          careerLabel: "ISC",
          name: "ISC-1A",
          quarter: 1,
          modality: "escolarizado",
          shift: "matutino",
          status: "draft",
          classroomId: null,
          groupSubjects: []
        }
      ],
      assignments: [
        {
          id: "a-1",
          groupId: "g-1",
          groupName: "ISC-1A",
          careerId: "c-1",
          careerLabel: "ISC",
          quarter: 1,
          teacherId: "t-1",
          teacherName: "Docente Incompleto",
          teacherActive: true,
          teacherMaxHoursHundredths: 0,
          teacherActiveAssignedHoursHundredths: 200,
          teacherProfileCodes: [],
          subjectName: "Materia Sin Perfil",
          requiredProfileCodes: ["ING_SIS"],
          scheduleBlockId: "b-1",
          dayOfWeek: 1,
          startMinute: 480,
          endMinute: 570,
          module: 0,
          effectiveClassroomId: null
        }
      ],
      careerCoordinatorByCareerId: new Map([
        ["c-1", { id: "coord-1", name: "Coord ISC" }]
      ])
    });

    const types = new Set(result.issues.map((issue) => issue.type));
    expect(types.has("docente_sin_perfiles")).toBe(true);
    expect(types.has("docente_sin_correo")).toBe(true);
    expect(types.has("docente_horas_invalidas")).toBe(true);
    expect(types.has("docente_sin_coordinador")).toBe(true);
    expect(types.has("materia_sin_perfil")).toBe(true);
    expect(types.has("grupo_sin_materias")).toBe(true);
    expect(types.has("grupo_sin_aula")).toBe(true);
    expect(types.has("asignacion_sin_aula")).toBe(true);
    expect(types.has("asignacion_docente_sin_perfil")).toBe(true);
    expect(types.has("asignacion_excede_horas")).toBe(true);

    expect(result.summary.docentes).toBe(4);
    expect(result.summary.materias).toBe(1);
    expect(result.summary.grupos).toBe(2);
    expect(result.summary.asignaciones).toBe(3);
  });

  it("guards report-service.ts and incomplete-data-service.ts with server-only", () => {
    for (const relPath of [
      "src/application/reports/report-service.ts",
      "src/application/reports/incomplete-data-service.ts"
    ]) {
      const source = readFileSync(path.join(rootDir, relPath), "utf8");
      expect(source.trimStart().startsWith('import "server-only";')).toBe(true);
    }
  });
});
