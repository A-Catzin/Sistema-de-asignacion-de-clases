// Dedicated loopback demo only. Verifies T21-T24 & RF-04b in real desktop + mobile Chromium.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { test } from "node:test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");

const loopback = /^127\.0\.0\.1:[1-9]\d{0,4}$/;
const appHost = process.env.PLANNING_APP_HOST ?? "127.0.0.1:3100";
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
const demoPassword = process.env.LOCAL_DEMO_PASSWORD ?? "DemoLocal123!";

if (![appHost, authHost, firestoreHost].every((host) => loopback.test(host))) {
  throw new Error("Loopback app and emulators are required.");
}

const base = `http://${appHost}`;

async function signInViaForm(page, email, password) {
  await page.goto(`${base}/login`);
  await page.getByLabel("Correo institucional").fill(email);
  await page.getByLabel("Contraseña").fill(password);
  await page.getByRole("button", { name: "Entrar al sistema" }).click();
  await page.waitForURL((url) => url.pathname === "/dashboard");
}

test("T21-T24 & RF-04b desktop/mobile: real login, reports/CSV, incomplete data, and superadmin module overrides", async (t) => {
  execFileSync("node", ["scripts/seed-emulator.ts", "--reset"], {
    env: {
      ...process.env,
      FIREBASE_PROJECT_ID: "demo-sistema-asignacion",
      FIREBASE_AUTH_EMULATOR_HOST: authHost,
      FIRESTORE_EMULATOR_HOST: firestoreHost
    },
    stdio: "pipe"
  });

  const browser = await chromium.launch(
    process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}
  );
  t.after(() => browser.close());

  const desktop = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true
  });
  const superPage = await desktop.newPage();
  const coordPage = await mobile.newPage();
  superPage.setDefaultTimeout(15000);
  coordPage.setDefaultTimeout(15000);

  // 1. Real login form as seeded superadmin -> /dashboard -> /reportes -> /api/reportes/csv -> /datos-incompletos.
  await signInViaForm(superPage, "superadmin@demo.local", demoPassword);

  const superImports = superPage.getByRole("region", { name: "Importar CSV", exact: true });
  await superImports.waitFor({ timeout: 5000 });
  assert.deepEqual(await superImports.getByRole("link").allTextContents(), [
    "Importar carreras", "Importar materias", "Importar docentes", "Importar aulas", "Importar grupos"
  ]);
  const workbook = superImports.locator("details").filter({ hasText: "Importar paquete académico (Excel)" });
  await workbook.locator("summary").click();
  const [template] = await Promise.all([
    superPage.waitForEvent("download"),
    workbook.getByRole("button", { name: "Descargar plantilla Excel" }).click()
  ]);
  const entries = unzipSync(await readFile(await template.path()));
  const firstSheet = "xl/worksheets/sheet1.xml";
  const row = '<row r="2"><c r="A2" t="inlineStr"><is><t>Carrera</t></is></c>' +
    '<c r="B2" t="inlineStr"><is><t>WB-BROWSER</t></is></c>' +
    '<c r="C2" t="inlineStr"><is><t>Carrera Excel</t></is></c></row>';
  entries[firstSheet] = strToU8(strFromU8(entries[firstSheet]).replace("</sheetData>", `${row}</sheetData>`));
  const resourcesSheet = "xl/worksheets/sheet2.xml";
  const teacher = '<row r="2"><c r="A2" t="inlineStr"><is><t>Docente</t></is></c>' +
    '<c r="B2" t="inlineStr"><is><t>Docente Excel</t></is></c>' +
    `<c r="F2" t="inlineStr"><is><t>${"N".repeat(450)}</t></is></c></row>`;
  entries[resourcesSheet] = strToU8(strFromU8(entries[resourcesSheet]).replace("</sheetData>", `${teacher}</sheetData>`));
  await workbook.getByLabel("Archivo del paquete académico").setInputFiles({
    name: "paquete.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: Buffer.from(zipSync(entries))
  });
  await workbook.getByRole("button", { name: "Revisar paquete" }).click();
  await workbook.getByText("Carreras: 1 por crear, 0 existentes, 0 con error.").waitFor();
  await workbook.getByText("Docentes: 1 por crear, 0 existentes, 0 con error.").waitFor();
  await workbook.getByRole("button", { name: "Confirmar importación" }).click();
  await workbook.getByText("Importación completada.", { exact: true }).waitFor();
  await superImports.getByRole("link", { name: "Importar carreras" }).click();
  await superPage.waitForURL((url) => url.pathname === "/carreras" && url.hash === "#importar-careers");
  await superPage.locator("#importar-careers").getByRole("link", { name: "Descargar plantilla CSV" }).waitFor();
  await superPage.goto(`${base}/dashboard`);
  await superImports.getByRole("link", { name: "Importar materias" }).click();
  await superPage.waitForURL((url) => url.pathname === "/carreras" && url.hash === "#importar-subjects");
  await superPage.getByRole("link", { name: "Descargar plantilla CSV" }).waitFor();

  await superPage.goto(`${base}/reportes`);
  await superPage.getByRole("heading", { name: "Reportes de asignaciones activas" }).waitFor();
  const reportRowsCount = await superPage.locator("tbody tr").count();
  assert.ok(reportRowsCount >= 1, "expected seeded active assignment rows in /reportes");

  const csvRes = await desktop.request.get(`${base}/api/reportes/csv`);
  assert.equal(csvRes.status(), 200);
  const csvBody = await csvRes.text();
  const firstLine = csvBody.replace(/^\uFEFF/, "").split(/\r?\n/)[0];
  assert.equal(firstLine, "Ciclo,Carrera,Grupo,Modalidad,Turno,Materia,Docente,Dia,Hora,Aula");

  await superPage.locator("main").getByRole("link", { name: "Datos incompletos" }).click();
  await superPage.waitForURL((url) => url.pathname === "/datos-incompletos");
  assert.ok(
    await superPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "unexpected horizontal overflow on /datos-incompletos desktop"
  );

  // 2. Superadmin opens /admin and blocks "Reportes y CSV" globally for Coordinator role.
  await superPage.goto(`${base}/admin`);
  await superPage
    .getByRole("heading", { name: "Control general de módulos por rol (solo Superadministrador)" })
    .waitFor();

  const reportesRow = superPage.locator("tr", { hasText: "Reportes y CSV" });
  const coordToggleButton = reportesRow.getByRole("button").nth(1);
  await coordToggleButton.click();
  await reportesRow.getByRole("button", { name: "Bloqueado · Activar" }).waitFor();

  // 3. Coordinator logs in on mobile -> /reportes redirects to /dashboard?notice=module-blocked.
  await signInViaForm(coordPage, "coord.isc@demo.local", demoPassword);
  assert.ok(
    await coordPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "unexpected horizontal overflow on /dashboard mobile"
  );

  const coordImports = coordPage.getByRole("region", { name: "Importar CSV", exact: true });
  assert.deepEqual(await coordImports.getByRole("link").allTextContents(), [
    "Importar materias", "Importar docentes", "Importar grupos"
  ]);
  assert.equal(await coordImports.getByText("Importar paquete académico (Excel)", { exact: true }).count(), 0);

  await coordPage.goto(`${base}/reportes`);
  await coordPage.waitForURL(
    (url) => url.pathname === "/dashboard" && url.searchParams.get("notice") === "module-blocked"
  );

  // 4. Superadmin grants per-user "allow" override for Coordinación Sistemas (Demo) -> wins over role block!
  const userSelect = superPage.getByLabel("Seleccionar usuario para excepciones de módulos");
  await userSelect.selectOption({ label: "Coordinación Sistemas (Demo) (Coord)" });

  const overrideSelect = superPage.getByLabel(
    "Regla de Reportes y CSV para Coordinación Sistemas (Demo)"
  );
  await overrideSelect.selectOption("allow");
  await superPage.getByRole("status").waitFor();

  // 5. Coordinator on mobile can now access /reportes (per-user allow beats role block).
  await coordPage.goto(`${base}/reportes`);
  await coordPage.getByRole("heading", { name: "Reportes de asignaciones activas" }).waitFor();
  assert.ok(
    await coordPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "unexpected horizontal overflow on /reportes mobile"
  );

  // 6. Coordinator uploads a teachers CSV on /docentes, cannot create/import classrooms on /aulas, and exports teacher schedule CSV.
  await coordPage.goto(`${base}/docentes`);
  await coordPage.getByText("Importar docentes desde CSV").click();
  await coordPage
    .getByLabel("Seleccionar archivo CSV para Importar docentes desde CSV")
    .setInputFiles({
      name: "docentes.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("Nombre,Correo,Especialidades\nMtro. CSV E2E,csv.e2e@demo.local,ING_SIS\n")
    });
  await coordPage.getByRole("button", { name: "Importar CSV" }).click();
  await coordPage.getByText("1 creado", { exact: false }).waitFor();
  await coordPage.getByText("Mtro. CSV E2E", { exact: false }).waitFor();

  await coordPage.goto(`${base}/aulas`);
  await coordPage.getByRole("link", { name: "Descargar aulas CSV" }).waitFor();
  assert.equal(await coordPage.getByText("Importar aulas desde CSV").count(), 0);
  assert.equal(await coordPage.getByRole("heading", { name: "Nueva aula" }).count(), 0);

  const teacherCsvRes = await mobile.request.get(
    `${base}/api/csv/export?kind=teacher-schedule&teacherId=seed-teacher-5`
  );
  assert.equal(teacherCsvRes.status(), 200);
  assert.match(teacherCsvRes.headers()["content-type"] ?? "", /text\/csv/i);
  const teacherCsvBody = await teacherCsvRes.text();
  assert.ok(teacherCsvBody.includes("Otra coordinación"));
});
