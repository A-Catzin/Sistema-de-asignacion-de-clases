// Dedicated loopback demo only. This flow creates synthetic users, catalogs and a cycle.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { test } from "node:test";
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = "http://127.0.0.1:3100";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
const app = initializeApp({ projectId: "demo-sistema-asignacion" });
const db = getFirestore(app);

async function login(context, role, careerId) {
  const id = randomUUID(), email = id + "@planning.test", password = randomUUID() + "Aa1!";
  const { uid } = await getAuth(app).createUser({ email, password });
  await db.collection("userProfiles").doc(uid).set({ role, email, displayName: role, active: true, privilegesUpdatedAtMs: 0 });
  if (role === "coordinator") {
    await db.collection("coordinators").doc(uid).set({ active: true });
    await db.collection("coordinatorCareers").doc(uid + "__" + careerId).set({ coordinatorId: uid, careerId });
  }
  const auth = await context.request.post("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-local-api-key",
    { data: { email, password, returnSecureToken: true } });
  const session = await context.request.post(base + "/api/auth/session", { headers: { Origin: base, "X-Requested-With": "XMLHttpRequest" },
    data: { idToken: (await auth.json()).idToken } });
  assert.equal(session.status(), 200);
}

test("desktop and mobile planning: prepare a group, enforce scope, and retain its history", async t => {
  const browser = await chromium.launch({ ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
  t.after(() => browser.close());
  const desktop = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const page = await desktop.newPage(), coord = await mobile.newPage();
  page.setDefaultTimeout(15000); coord.setDefaultTimeout(15000);
  const id = randomUUID(), groupName = "Grupo de prueba " + id.slice(0,8);
  const foreignName = "Carrera ajena " + id.slice(0,8);
  const foreignGroup = "Grupo ajeno " + id.slice(0,8);
  const subjectName = "Bases de datos " + id.slice(0,8);
  await Promise.all([
    db.collection("careers").doc(id).set({ id, code: "SIS", name: "Carrera de prueba", active: true }),
    db.collection("careers").doc("foreign-" + id).set({ id: "foreign-" + id, code: "OTRA", name: foreignName, active: true }),
    db.collection("groups").doc("other-" + id).set({ id: "other-" + id, name: foreignGroup, careerId: "foreign-" + id,
      cycleId: "fixture", quarter: 1, modality: "escolarizado", shift: "matutino", classroomId: null, status: "draft" }),
    db.collection("subjects").doc(id).set({ id, code: "ISC08", name: subjectName, active: true, careerId: id, quarter: 1, defaultHoursHundredths: 225 })
  ]);
  await Promise.all([login(desktop, "admin", id), login(mobile, "coordinator", id)]);
  await page.goto(base + "/dashboard");
  await page.getByRole("link", { name: "Planificación de grupos" }).click();
  await page.getByRole("heading", { name: "Planificación de grupos" }).waitFor();
  await page.getByLabel("Carrera", { exact: true }).selectOption(id);
  await page.getByRole("button", { name: "Filtrar grupos" }).click();
  await page.waitForURL(url => url.searchParams.get("career") === id);
  const active = await db.collection("academicCycles").where("status","==","active").limit(1).get();
  if (active.empty) {
    await page.getByText(/Ciclos escolares \(/).click();
    const cycle = page.getByRole("form", { name: "Crear ciclo" });
    await cycle.getByLabel("Clave del ciclo").fill("DEMO-" + id.slice(0,8));
    await cycle.getByLabel("Nombre del ciclo").fill("Ciclo de prueba");
    await cycle.getByLabel("Estado inicial").selectOption("active");
    await cycle.getByLabel("Fechas del módulo 1").fill("2027-02-06");
    await cycle.getByRole("button", { name: "Crear ciclo" }).click();
  }
  const create = page.getByRole("form", { name: "Crear grupo" });
  await create.getByLabel("Nombre del grupo").fill(groupName);
  await create.getByRole("button", { name: "Crear grupo" }).click();
  await page.getByRole("heading", { name: groupName }).waitFor();
  const add = page.getByRole("form", { name: "Agregar materia" });
  await add.getByLabel("Materia de la carrera").selectOption(id);
  await add.getByLabel("Horas planeadas").fill("2.25");
  await add.getByRole("button").click();
  await page.getByText("ISC08 · " + subjectName, { exact: true }).waitFor();
  const groupUrl = page.url();
  await coord.goto(base + "/grupos?career=foreign-" + id + "&group=other-" + id);
  await coord.getByText("El grupo no está disponible en esta carrera.").waitFor();
  assert.equal(await coord.getByText(foreignGroup, { exact: true }).count(), 0);
  await coord.goto(groupUrl);
  await coord.getByRole("heading", { name: groupName }).waitFor();
  assert.equal(await coord.getByRole("option", { name: foreignName }).count(), 0);
  await coord.getByText("Gestionar materia ISC08").click();
  assert.equal(await coord.getByRole("button", { name: "Retirar materia" }).count(), 0);
  const hours = coord.getByRole("form", { name: "Guardar horas" });
  await hours.getByLabel("Horas planeadas").fill("1.5");
  await hours.getByRole("button").click();
  await coord.getByText(/1.5 h planeadas/).waitFor();
  assert.ok(await coord.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "mobile layout overflows");
  await coord.getByRole("button", { name: "Enviar a revisión" }).click();
  await coord.getByRole("button", { name: "Volver a borrador" }).waitFor();
  if (process.env.PLANNING_SCREENSHOTS) {
    await coord.screenshot({ path: process.env.PLANNING_SCREENSHOTS + "/mobile.png", fullPage: true });
    await page.screenshot({ path: process.env.PLANNING_SCREENSHOTS + "/desktop.png", fullPage: true });
  }
  await page.reload();
  await page.getByText(/1.5 h planeadas/).waitFor();
  await page.getByText("Gestionar materia ISC08").click();
  page.on("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Retirar materia" }).click();
  await page.getByText("Todavía no hay materias en este grupo.").waitFor();
  await page.getByRole("button", { name: "Eliminar grupo" }).click();
  await page.getByRole("heading", { name: "Historial de " + groupName }).waitFor();
});
