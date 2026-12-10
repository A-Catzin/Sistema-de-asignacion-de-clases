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
const loopback = /^127\.0\.0\.1:[1-9]\d{0,4}$/;
const appHost = process.env.PLANNING_APP_HOST ?? "127.0.0.1:3100";
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? "127.0.0.1:9099";
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
if (![appHost, authHost, firestoreHost].every(host => loopback.test(host))) {
  throw new Error("Loopback app and emulators are required.");
}
const base = "http://" + appHost;
process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
process.env.FIRESTORE_EMULATOR_HOST = firestoreHost;
const app = initializeApp({ projectId: "demo-sistema-asignacion" });
const db = getFirestore(app);

async function login(context, role, careerId) {
  const id = randomUUID(), email = id + "@planning.test", password = randomUUID() + "Aa1!";
  const { uid } = await getAuth(app).createUser({ email, password });
  await db.collection("userProfiles").doc(uid).set({ role, email, displayName: role, active: true, privilegesUpdatedAtMs: 0 });
  if (role === "coordinator") {
    await db.collection("coordinators").doc(uid).set({ active: true });
    await db.collection("coordinatorCareers").doc(uid + "__" + careerId).set({ coordinatorId: uid, careerId });
    await db.collection("coordinatorTeachers").doc(uid + "__" + careerId).set({ coordinatorId: uid, teacherId: careerId });
  }
  const auth = await context.request.post(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-local-api-key`,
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
  const teacherName = "Docente de prueba " + id.slice(0,8);
  const template = { active: true, modality: "sabatino", shift: "matutino" };
  await Promise.all([
    db.collection("teachers").doc(id).set({ id, name: teacherName, active: true, maxHoursHundredths: 600 }),
    db.collection("scheduleTemplates").doc(id).set({ id, ...template }),
    ...[1, 2].map(module => db.collection("scheduleBlocks").doc(id + "-" + module).set({
      id: id + "-" + module, templateId: id, ...template, dayOfWeek: 6, module, startMinute: 540, endMinute: 600, isCustom: false
    })),
    db.collection("careers").doc(id).set({ id, code: "SIS", name: "Carrera de prueba", active: true }),
    db.collection("careers").doc("foreign-" + id).set({ id: "foreign-" + id, code: "OTRA", name: foreignName, active: true }),
    db.collection("groups").doc("other-" + id).set({ id: "other-" + id, name: foreignGroup, careerId: "foreign-" + id,
      cycleId: "fixture", quarter: 1, modality: "escolarizado", shift: "matutino", classroomId: null, status: "draft" }),
    db.collection("subjects").doc(id).set({ id, code: "ISC08", name: subjectName, active: true, careerId: id, quarter: 1, defaultHoursHundredths: 225 })
  ]);
  await Promise.all([login(desktop, "admin", id), login(mobile, "coordinator", id)]);
  await page.goto(base + "/dashboard");
  await page.locator("main").getByRole("link", { name: "Planificación de grupos" }).click();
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
  await create.getByLabel("Modalidad").selectOption("sabatino");
  await create.getByRole("button", { name: "Crear grupo" }).click();
  await page.getByRole("heading", { name: groupName }).waitFor();
  const add = page.getByRole("form", { name: "Agregar materia" });
  await add.getByLabel("Materia de la carrera").selectOption(id);
  await add.getByLabel("Horas planeadas").fill("2.25");
  await add.getByRole("button").click();
  await page.getByRole("strong").filter({ hasText: "ISC08 · " + subjectName }).waitFor();
  const groupUrl = page.url();
  await coord.goto(base + "/grupos?career=foreign-" + id + "&group=other-" + id);
  await coord.getByText("El grupo no está disponible en esta carrera.").waitFor();
  assert.equal(await coord.getByText(foreignGroup, { exact: true }).count(), 0);
  await coord.goto(groupUrl);
  await coord.getByRole("heading", { name: groupName }).waitFor();
  assert.equal(await coord.getByRole("option", { name: foreignName }).count(), 0);
  const assignments = coord.getByRole("region", { name: "Asignaciones" });
  await assignments.getByText("Nueva asignación", { exact: true }).click();
  const assign = assignments.getByRole("form", { name: "Crear asignación" });
  await assign.getByLabel("Materia").selectOption(id);
  await assign.getByLabel("Docente").selectOption(id);
  await assign.getByLabel("Bloque").selectOption(id + "-1");
  await assign.getByLabel("Horas asignadas").fill("2");
  await assign.getByLabel("Fechas especiales").fill("2027-02-06");
  await assign.getByRole("button").click();
  await assignments.getByRole("paragraph").filter({ hasText: teacherName }).waitFor();
  await assign.getByLabel("Materia").selectOption(id);
  await assign.getByLabel("Docente").selectOption(id);
  await assign.getByLabel("Bloque").selectOption(id + "-2");
  await assign.getByLabel("Horas asignadas").fill("2");
  await assign.getByLabel("Fechas especiales").fill("2027-02-06");
  await assign.getByRole("button").click();
  await assign.getByRole("status").filter({ hasText: /cruce.*módulos/i }).waitFor();
  await assignments.getByText("Editar asignación", { exact: true }).last().click();
  const edit = assignments.getByRole("form", { name: "Guardar asignación" }).filter({ visible: true });
  await edit.getByLabel("Horas asignadas").fill("2.25");
  await edit.getByRole("button").click();
  await edit.getByRole("status").filter({ hasText: /cruce.*módulos/i }).waitFor();
  if (process.env.PLANNING_SCREENSHOTS) {
    await coord.screenshot({ path: process.env.PLANNING_SCREENSHOTS + "/assignment-warning.png", fullPage: true });
  }
  coord.on("dialog", dialog => dialog.accept());
  const cancels = assignments.getByRole("button", { name: "Cancelar asignación" });
  await cancels.last().click();
  await assignments.getByText("Cancelada", { exact: true }).first().waitFor();
  await cancels.last().click();
  await assignments.getByText("Cancelada", { exact: true }).nth(1).waitFor();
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

test("T18 cohort workspace: correct manual history and create the initial group", async t => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const id = randomUUID(), name = "Cohorte " + id.slice(0, 8);
  await db.collection("careers").doc(id).set({ id, code: id, name, active: true });
  await db.collection("subjects").doc(id).set({ id, code: "ANT01", name: "Materia previa", careerId: id, quarter: 1, active: true });
  const active = await db.collection("academicCycles").where("status", "==", "active").limit(1).get();
  assert.equal(active.size, 1, "run with the planning smoke fixture's active cycle");
  await login(context, "coordinator", id);
  await page.goto(base + "/dashboard");
  await page.locator("main").getByRole("link", { name: "Cohortes e historial" }).click();
  const create = page.getByRole("form", { name: "Crear cohorte" });
  await create.getByLabel("Nombre de la cohorte").fill(name);
  await create.getByLabel("Cuatrimestre actual").fill("2");
  await create.getByRole("button").click();
  await page.getByRole("heading", { name, exact: true }).waitFor();
  await page.getByText("Todavía no tiene un grupo inicial.").waitFor();
  const outsider = await browser.newContext();
  const foreignCareer = randomUUID();
  await db.collection("careers").doc(foreignCareer).set({ id: foreignCareer, code: foreignCareer, name: "Otra carrera T18", active: true });
  await login(outsider, "coordinator", foreignCareer);
  const otherPage = await outsider.newPage();
  await otherPage.goto(page.url());
  await otherPage.getByText("La cohorte no está disponible en esta carrera.").waitFor();
  assert.equal(await otherPage.getByRole("heading", { name, exact: true }).count(), 0);
  assert.ok(!(await otherPage.content()).includes(name), "foreign cohort leaked in rendered page");
  const cohortId = new URL(page.url()).searchParams.get("cohort");
  assert.equal((await outsider.request.get(base + "/api/cohorts?cohortId=" + cohortId)).status(), 403);
  await outsider.close();
  assert.equal(await page.getByRole("button", { name: "Completar cohorte" }).count(), 0);
  await page.getByRole("checkbox", { name: /Materia previa/ }).check();
  await page.getByRole("button", { name: "Guardar historial" }).click();
  await page.getByRole("list", { name: "Materias cursadas" }).getByText(/Materia previa/).waitFor();
  await page.getByRole("checkbox", { name: /Materia previa/ }).uncheck();
  await page.getByRole("button", { name: "Guardar historial" }).click();
  await page.getByText("No hay materias cursadas registradas.").waitFor();
  assert.equal((await db.collection("cohortSubjectHistory").where("cohortGroupId", "==", cohortId).get()).size, 0);
  await page.getByRole("checkbox", { name: /Materia previa/ }).check();
  await page.getByRole("button", { name: "Guardar historial" }).click();
  await page.getByRole("list", { name: "Materias cursadas" }).getByText(/Materia previa/).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (process.env.PLANNING_SCREENSHOTS) {
    await page.screenshot({ path: process.env.PLANNING_SCREENSHOTS + "/cohorts-mobile.png", fullPage: true });
  }
  const group = page.getByRole("form", { name: "Crear grupo inicial" });
  await group.getByLabel("Nombre del grupo").fill("Grupo inicial " + name);
  await group.getByRole("button").click();
  await page.waitForURL(url => url.pathname === "/grupos" && url.searchParams.has("group"));
  await page.getByRole("heading", { name: "Grupo inicial " + name }).waitFor();
  assert.equal(await page.getByRole("option", { name: /Materia previa/ }).count(), 0);
  const groupUrl = page.url();
  const foreignContext = await browser.newContext();
  await login(foreignContext, "coordinator", foreignCareer);
  const foreignPage = await foreignContext.newPage();
  await foreignPage.goto(groupUrl);
  assert.ok(!(await foreignPage.content()).includes(name), "foreign initial group or history leaked");
  await foreignContext.close();
  await page.goto(base + "/cohortes?career=" + id + "&cohort=" + cohortId);
  const admin = await browser.newContext();
  await login(admin, "admin", id);
  const adminPage = await admin.newPage();
  adminPage.on("dialog", dialog => dialog.accept());
  await adminPage.goto(base + "/cohortes?career=" + id + "&cohort=" + cohortId);
  await adminPage.getByRole("button", { name: "Completar cohorte" }).click();
  await adminPage.getByText("Completada · Cuatrimestre 2").waitFor();
  await page.reload();
  assert.equal(await page.getByRole("button", { name: "Guardar historial" }).count(), 0);
  assert.equal(await page.getByRole("button", { name: "Archivar cohorte" }).count(), 0);
  await page.getByRole("list", { name: "Materias cursadas" }).getByText(/Materia previa/).waitFor();
  assert.equal(await adminPage.getByRole("button", { name: "Guardar historial" }).count(), 1);
  await adminPage.getByRole("button", { name: "Archivar cohorte" }).click();
  await adminPage.getByText("Archivada · Cuatrimestre 2").waitFor();
  assert.equal((await db.collection("cohorts").doc(cohortId).get()).get("status"), "archived");
  await admin.close();
});

test("T19 cycle controls: activate, reload, and resume a persisted cycle job", async t => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  t.after(() => browser.close());
  const desktop = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const id = randomUUID(), code = "SIG-" + id.slice(0, 8).toUpperCase(), name = "Ciclo siguiente " + id.slice(0, 8);
  await Promise.all([login(desktop, "admin", id), login(mobile, "coordinator", id)]);
  const page = await desktop.newPage(), viewer = await mobile.newPage();
  page.on("dialog", dialog => dialog.accept());
  page.setDefaultTimeout(15000); viewer.setDefaultTimeout(15000);
  await page.goto(base + "/grupos");
  await page.getByText(/Ciclos escolares \(/).click();
  const create = page.getByRole("form", { name: "Crear ciclo" });
  await create.getByLabel("Clave del ciclo").fill(code);
  await create.getByLabel("Nombre del ciclo").fill(name);
  await create.getByRole("button", { name: "Crear ciclo" }).click();
  const row = page.getByRole("listitem").filter({ hasText: code + " · " + name });
  await row.getByRole("button", { name: "Activar ciclo" }).click();
  await row.getByText("Avance pendiente", { exact: true }).waitFor();
  const draft = (await db.collection("academicCycles").where("code", "==", code).get()).docs[0];
  await viewer.goto(base + "/grupos");
  await viewer.getByText(/Ciclos escolares \(/).click();
  assert.equal(await viewer.getByRole("button", { name: /Activar ciclo|Reanudar avance/ }).count(), 0);
  assert.equal(await viewer.getByText("Avance pendiente", { exact: true }).count(), 0);
  await page.reload();
  await page.getByText(/Ciclos escolares \(/).click();
  await row.getByText("Avance pendiente", { exact: true }).waitFor();
  await row.getByRole("button", { name: "Reanudar avance" }).click();
  await row.getByText("Avance completado", { exact: true }).waitFor();
  await page.reload();
  await page.getByText(/Ciclos escolares \(/).click();
  await row.getByText("Avance completado", { exact: true }).waitFor();
  assert.equal((await db.collection("cycleActivationJobs").doc(draft.id).get()).get("status"), "completed");
  if (process.env.PLANNING_SCREENSHOTS) {
    await page.screenshot({ path: process.env.PLANNING_SCREENSHOTS + "/cycles-desktop.png", fullPage: true });
  }
});

test("T20 schedules separate university and work views on mobile", async t => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  t.after(() => browser.close());
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const id = randomUUID(), careerId = id + "-own", foreignId = id + "-foreign";
  const roomId = id + "-room", teacherId = careerId;
  const definedName = "Horario externo " + id.slice(0,8), ownName = "Horario de trabajo " + id.slice(0,8);
  const hiddenName = "Borrador privado " + id.slice(0,8);
  const fixture = db.batch();
  const put = (c, key, data) => fixture.create(db.collection(c).doc(key), { id: key, ...data });
  put("careers", careerId, { name: "Carrera propia T20", code: "OWN", active: true });
  put("classrooms", roomId, { name: "Aula T20", active: true });
  put("teachers", teacherId, { name: "Docente T20", active: true, maxHoursHundredths: 500 });
  for (const [suffix, name, status, career, day] of [
    ["external", definedName, "final", foreignId, 6],
    ["owned", ownName, "draft", careerId, 1],
    ["hidden", hiddenName, "review", foreignId, 1],
  ]) {
    const groupId = id + "-" + suffix;
    put("groups", groupId, { name, status, careerId: career, cycleId: id, quarter: 2 });
    put("subjects", groupId, { name: "Materia " + suffix, code: suffix.toUpperCase(), careerId: career });
    put("assignments", groupId, {
      groupId, careerId: career, teacherId, teacherName: "Docente T20", classroomId: roomId, subjectId: groupId,
      subjectCode: suffix.toUpperCase(), status: "active", dayOfWeek: day, startMinute: 540, endMinute: 600,
      module: day === 6 ? 1 : 0, moduleDates: day === 6 ? ["2027-02-06"] : [],
    });
  }
  await fixture.commit();
  await login(context, "coordinator", careerId);
  await page.goto(base + "/dashboard");
  await page.locator("main").getByRole("link", { name: "Horarios", exact: true }).click();
  await page.getByRole("heading", { name: "Horarios", exact: true }).waitFor();
  await page.goto(base + "/horarios?group=" + id + "-external&day=6");
  await page.getByRole("heading", { name: definedName }).waitFor();
  await page.getByRole("heading", { name: "MÓDULO 1" }).waitFor();
  assert.equal(await page.getByText("2027-02-06", { exact: false }).count(), 0);
  await page.getByRole("button", { name: "Modo oscuro" }).click();
  const dark = await page.locator(".schedule-theme").evaluate(el => getComputedStyle(el).getPropertyValue("--card").trim());
  assert.equal(dark, "#1e293b");
  assert.equal(await page.locator("article").first().evaluate(el => getComputedStyle(el).borderColor), "rgb(30, 41, 59)");
  assert.equal(await page.locator("article").first().getByText(/Docente T20/).evaluate(el => getComputedStyle(el).color), "rgb(148, 163, 184)");
  assert.ok(await page.locator("html").evaluate(el => el.classList.contains("dark")));
  if (process.env.PLANNING_SCREENSHOTS) {
    await page.screenshot({ path: process.env.PLANNING_SCREENSHOTS + "/schedules-mobile.png", fullPage: true });
  }
  await page.reload();
  assert.equal(await page.getByRole("button", { name: "Modo oscuro" }).getAttribute("aria-pressed"), "true");
  await page.getByLabel("Día", { exact: true }).selectOption("1");
  await page.getByRole("button", { name: "Filtrar por día" }).click();
  await page.getByText("No hay clases para esta consulta.").waitFor();
  await page.goto(base + "/horarios?group=" + id + "-hidden");
  await page.getByText("No hay un horario definido para ese grupo.").waitFor();
  assert.equal(await page.getByText(hiddenName, { exact: true }).count(), 0);
  await page.getByRole("link", { name: "Horarios de trabajo" }).click();
  await page.getByLabel("Consultar por").selectOption("teacher");
  await page.getByRole("button", { name: "Cambiar filtro" }).click();
  await page.getByLabel("Docente").selectOption(teacherId);
  await page.getByRole("button", { name: "Consultar horario" }).click();
  await page.getByText(ownName, { exact: false }).waitFor();
  assert.equal(await page.getByText(hiddenName, { exact: false }).count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const desktop = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  await login(desktop, "coordinator", careerId);
  const wide = await desktop.newPage();
  await wide.goto(base + "/horarios?group=" + id + "-external");
  await wide.getByRole("heading", { name: definedName }).waitFor();
  assert.equal(await wide.getByRole("button", { name: "Modo oscuro" }).getAttribute("aria-pressed"), "false");
  assert.match(await wide.locator(".schedule-theme").evaluate(el => getComputedStyle(el).getPropertyValue("--card").trim()), /^#fff(?:fff)?$/i);
  if (process.env.PLANNING_SCREENSHOTS) {
    await wide.screenshot({ path: process.env.PLANNING_SCREENSHOTS + "/schedules-desktop.png", fullPage: true });
  }
});

test("dedicated /asignaciones workspace edits blank and occupied Cuadro cells for groups and teachers", async t => {
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  t.after(() => browser.close());
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const id = randomUUID();
  const groupName = "Grupo Cuadro " + id.slice(0, 8);
  const subjectName = "Ingeniería Web " + id.slice(0, 8);
  const teacherName = "Docente Cuadro " + id.slice(0, 8);
  const foreignGroupName = "DER-2X " + id.slice(0, 8);
  const foreignSubjectName = "Derecho Fiscal " + id.slice(0, 8);
  const cycleId = id + "-cycle";
  await Promise.all([
    db.collection("careers").doc(id).set({ id, code: "ASG", name: "Carrera Asignación", active: true }),
    db.collection("careers").doc(id + "-for").set({ id: id + "-for", code: "DER", name: "Derecho Externo", active: true }),
    db.collection("academicCycles").doc(cycleId).set({ id: cycleId, code: "C-" + id.slice(0, 6), name: "Ciclo Asignación", status: "active", active: true, module1Dates: [], module2Dates: [] }),
    db.collection("subjects").doc(id).set({ id, code: "WEB01", name: subjectName, active: true, careerId: id, quarter: 3, defaultHoursHundredths: 150 }),
    db.collection("subjects").doc(id + "-fsub").set({ id: id + "-fsub", code: "DER99", name: foreignSubjectName, active: true, careerId: id + "-for", quarter: 2, defaultHoursHundredths: 150 }),
    db.collection("teachers").doc(id).set({ id, name: teacherName, active: true, maxHoursHundredths: 600 }),
    db.collection("scheduleTemplates").doc(id).set({ id, active: true, modality: "escolarizado", shift: "matutino" }),
    db.collection("scheduleBlocks").doc(id + "-b1").set({ id: id + "-b1", templateId: id, active: true, modality: "escolarizado", shift: "matutino", dayOfWeek: 1, module: 0, startMinute: 480, endMinute: 570, isCustom: false }),
    db.collection("groups").doc(id + "-grp").set({ id: id + "-grp", name: groupName, careerId: id, cycleId, quarter: 3, modality: "escolarizado", shift: "matutino", classroomId: null, status: "draft" }),
    db.collection("groups").doc(id + "-fgrp").set({ id: id + "-fgrp", name: foreignGroupName, careerId: id + "-for", cycleId, quarter: 2, modality: "escolarizado", shift: "matutino", classroomId: null, status: "draft" }),
    db.collection("assignments").doc(id + "-fasg").set({ id: id + "-fasg", groupId: id + "-fgrp", careerId: id + "-for", cycleId, groupSubjectId: id + "-fgrp__" + id + "-fsub", subjectId: id + "-fsub", subjectCode: "DER99", teacherId: id, teacherName, scheduleBlockId: id + "-fb1", classroomId: null, dayOfWeek: 2, startMinute: 480, endMinute: 570, module: 0, moduleDates: [], assignedHoursHundredths: 150, status: "active" }),
    db.collection("scheduleTemplates").doc(id + "-tv").set({ id: id + "-tv", active: true, modality: "escolarizado", shift: "vespertino" }),
    db.collection("scheduleBlocks").doc(id + "-bv1").set({ id: id + "-bv1", templateId: id + "-tv", active: true, modality: "escolarizado", shift: "vespertino", dayOfWeek: 1, module: 0, startMinute: 900, endMinute: 990, isCustom: false }),
    db.collection("groups").doc(id + "-grpv").set({ id: id + "-grpv", name: "Grupo Vesp " + id.slice(0, 8), careerId: id, cycleId, quarter: 3, modality: "escolarizado", shift: "vespertino", classroomId: null, status: "draft" }),
  ]);
  await login(ctx, "coordinator", id);
  await page.goto(base + "/dashboard");
  await page.locator("main").getByRole("link", { name: "Asignación de docentes", exact: true }).click();
  await page.getByRole("heading", { name: "Asignación de docentes", exact: true }).waitFor();

  // 0. Foreign career groups must stay isolated from Grupos mode and internal foreign IDs must never serialize.
  assert.equal(await page.getByText(foreignGroupName, { exact: false }).count(), 0);
  const initialHtml = await page.content();
  assert.equal(initialHtml.includes(id + "-fgrp"), false);
  assert.equal(initialHtml.includes(id + "-fasg"), false);

  // 1. Click the group button to reveal its visual Cuadro.
  await page.getByRole("button", { name: new RegExp(groupName) }).click();
  await page.getByRole("heading", { name: groupName }).waitFor();

  // 2. Click a blank block cell (Lunes 08:00–09:30) and assign a career subject + teacher directly.
  await page.getByRole("button", { name: "Asignar en Lunes 08:00–09:30" }).click();
  const slotForm = page.getByRole("form", { name: "Guardar bloque horario" });
  await slotForm.getByLabel("Materia").selectOption(id);
  await slotForm.getByLabel("Docente").selectOption(id);
  await slotForm.getByRole("button", { name: "Guardar en este bloque" }).click();
  const occupiedCell = page.getByRole("button", { name: new RegExp(`Editar WEB01 .* Lunes 08:00–09:30`) });
  await occupiedCell.waitFor();
  if (process.env.PLANNING_SCREENSHOTS) {
    await page.screenshot({ path: process.env.PLANNING_SCREENSHOTS + "/asignaciones-grupos-desktop.png", fullPage: true });
  }

  // 3. Click the occupied cell to edit its hours in place.
  await occupiedCell.click();
  await slotForm.getByLabel("Horas asignadas").fill("2");
  await slotForm.getByRole("button", { name: "Guardar cambios" }).click();
  await occupiedCell.filter({ hasText: "2 h" }).waitFor();

  // 4. Switch to Docentes mode: verify cross-career occupied class appears read-only AND Turno Vespertino is editable.
  await page.getByRole("button", { name: /^Docentes \(/ }).click();
  await page.getByRole("button", { name: new RegExp(teacherName) }).click();
  await page.getByRole("heading", { name: teacherName }).waitFor();
  await page.getByRole("button", { name: new RegExp(`Editar WEB01 .* Lunes 08:00–09:30`) }).waitFor();
  const foreignBusyCell = page.getByRole("button", { name: new RegExp(`Ver DER99 .* Martes 08:00–09:30`) });
  await foreignBusyCell.filter({ hasText: "Otra carrera · Solo lectura" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Asignar en Martes 08:00–09:30" }).count(), 0);
  await foreignBusyCell.click();
  await page.getByText("registrada por otra coordinación", { exact: false }).waitFor();
  await page.getByRole("button", { name: "Asignar en Lunes 15:00–16:30" }).click();
  await slotForm.getByLabel("Materia").selectOption(id);
  await slotForm.getByRole("button", { name: "Guardar en este bloque" }).click();
  await page.getByRole("button", { name: new RegExp(`Editar WEB01 .* Lunes 15:00–16:30`) }).waitFor();
  if (process.env.PLANNING_SCREENSHOTS) {
    await page.screenshot({ path: process.env.PLANNING_SCREENSHOTS + "/asignaciones-docentes-desktop.png", fullPage: true });
  }
});
