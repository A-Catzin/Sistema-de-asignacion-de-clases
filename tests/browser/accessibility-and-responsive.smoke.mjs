// Dedicated loopback demo only. Automated WCAG 2.2 AA & responsive audit across all 11 routes (T26 / K10).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { test } from "node:test";
import { computeContrastRatio } from "../../src/domain/operations/quota-calculator.ts";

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

const AUTHENTICATED_ROUTES = [
  "/dashboard",
  "/carreras",
  "/docentes",
  "/aulas",
  "/grupos",
  "/asignaciones",
  "/horarios",
  "/cohortes",
  "/reportes",
  "/datos-incompletos",
  "/admin"
];

async function auditRouteSemantics(page, routeLabel, isMobile) {
  const logo = page.getByRole("img", { name: "Tecnológico Universitario Playacar" });
  assert.equal(await logo.count(), 1, `${routeLabel}: expected one institutional logo`);
  await logo.evaluate((image) => image.decode());

  const report = await page.evaluate(() => {
    const lang = document.documentElement.lang;
    const mainCount = document.querySelectorAll("main").length;
    const h1Text = document.querySelector("h1")?.textContent?.trim() ?? "";
    const scrollWidth = document.documentElement.scrollWidth;
    const innerWidth = window.innerWidth;

    const unlabeled = [];
    const controls = document.querySelectorAll(
      'input:not([type="hidden"]), select, textarea, button, a[href]'
    );

    for (const el of controls) {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        rect.width === 0 ||
        rect.height === 0
      ) {
        continue;
      }

      const ariaLabel = el.getAttribute("aria-label")?.trim() ?? "";
      const labelledBy = el.getAttribute("aria-labelledby")?.trim() ?? "";
      const labelledByText = labelledBy
        ? labelledBy
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
            .join(" ")
            .trim()
        : "";
      const closestLabel = el.closest("label")?.textContent?.trim() ?? "";
      const id = el.getAttribute("id");
      const explicitLabel = id
        ? (document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent?.trim() ?? "")
        : "";
      const text = el.textContent?.trim() ?? "";
      const title = el.getAttribute("title")?.trim() ?? "";
      const imageAlt = el.querySelector("img[alt]")?.getAttribute("alt")?.trim() ?? "";

      const accessibleName =
        ariaLabel || labelledByText || explicitLabel || closestLabel || text || imageAlt || title;

      if (!accessibleName) {
        unlabeled.push(`${el.tagName.toLowerCase()}[name="${el.getAttribute("name") ?? ""}"]`);
      }
    }

    return { lang, mainCount, h1Text, scrollWidth, innerWidth, unlabeled };
  });

  assert.equal(report.lang, "es", `${routeLabel}: expected <html lang="es">`);
  assert.equal(report.mainCount, 1, `${routeLabel}: expected exactly 1 <main> landmark`);
  assert.ok(report.h1Text.length > 0, `${routeLabel}: expected non-empty <h1>`);
  assert.deepEqual(
    report.unlabeled,
    [],
    `${routeLabel}: found unlabeled interactive controls: ${report.unlabeled.join(", ")}`
  );

  if (isMobile) {
    assert.ok(
      report.scrollWidth <= report.innerWidth,
      `${routeLabel} (mobile): horizontal overflow ${report.scrollWidth}px > ${report.innerWidth}px`
    );
  }
}

test("T26/K10 accessibility, WCAG 2.2 AA contrast, keyboard focus, font fallback & mobile responsiveness across all 11 routes", async (t) => {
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

  const externalFontRequests = [];
  const attachFontMonitor = (page) => {
    page.on("request", (req) => {
      const url = req.url();
      if (/fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(url)) {
        externalFontRequests.push(url);
      }
    });
  };

  // 1. Audit unauthenticated /login (desktop + mobile + keyboard Tab navigation + WCAG tokens).
  const loginDesktopCtx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const loginMobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true
  });
  const loginDesktop = await loginDesktopCtx.newPage();
  const loginMobile = await loginMobileCtx.newPage();
  attachFontMonitor(loginDesktop);
  attachFontMonitor(loginMobile);

  await loginDesktop.goto(`${base}/login`);
  await auditRouteSemantics(loginDesktop, "/login (desktop)", false);

  await loginDesktop.keyboard.press("Tab");
  assert.equal(await loginDesktop.locator(":focus").getAttribute("href"), "#main-content");
  await loginDesktop.keyboard.press("Enter");
  assert.equal(await loginDesktop.locator(":focus").getAttribute("id"), "main-content");
  await loginDesktop.keyboard.press("Tab");
  const focusedTag = await loginDesktop.evaluate(() => document.activeElement?.tagName ?? "");
  assert.ok(
    ["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(focusedTag),
    `Expected keyboard Tab to focus an interactive control on /login, got "${focusedTag}"`
  );

  const lightTokens = await loginDesktop.evaluate(() => {
    const s = getComputedStyle(document.documentElement);
    return {
      ink: s.getPropertyValue("--ink").trim(),
      muted: s.getPropertyValue("--muted").trim(),
      mutedForeground: s.getPropertyValue("--muted-foreground").trim(),
      brand: s.getPropertyValue("--brand").trim(),
      card: s.getPropertyValue("--card").trim(),
      background: s.getPropertyValue("--background").trim(),
      fontMono: s.getPropertyValue("--font-mono").trim()
    };
  });
  assert.ok(computeContrastRatio(lightTokens.ink, lightTokens.card) >= 4.5);
  assert.ok(computeContrastRatio(lightTokens.muted, lightTokens.card) >= 4.5);
  assert.ok(computeContrastRatio(lightTokens.mutedForeground, lightTokens.card) >= 4.5);
  assert.ok(computeContrastRatio(lightTokens.brand, lightTokens.background) >= 4.5);
  assert.ok(/monospace/i.test(lightTokens.fontMono), "Expected explicit monospace fallback (K10)");

  await loginMobile.goto(`${base}/login`);
  await auditRouteSemantics(loginMobile, "/login (mobile)", true);
  await Promise.all([loginDesktopCtx.close(), loginMobileCtx.close()]);

  // 2. Sign in as superadmin on desktop + mobile and audit all 10 authenticated routes.
  const desktopCtx = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true
  });
  const desktopPage = await desktopCtx.newPage();
  const mobilePage = await mobileCtx.newPage();
  desktopPage.setDefaultTimeout(15000);
  mobilePage.setDefaultTimeout(15000);
  attachFontMonitor(desktopPage);
  attachFontMonitor(mobilePage);

  for (const page of [desktopPage, mobilePage]) {
    await page.goto(`${base}/login`);
    await page.getByLabel("Correo institucional").fill("superadmin@demo.local");
    await page.getByLabel("Contraseña").fill(demoPassword);
    await page.getByRole("button", { name: "Entrar al sistema" }).click();
    await page.waitForURL((url) => url.pathname === "/dashboard");
  }

  for (const route of AUTHENTICATED_ROUTES) {
    await desktopPage.goto(`${base}${route}`);
    await auditRouteSemantics(desktopPage, `${route} (desktop)`, false);

    await mobilePage.goto(`${base}${route}`);
    await auditRouteSemantics(mobilePage, `${route} (mobile)`, true);
  }

  // 3. The global theme survives navigation and reload, and applies to schedules.
  await desktopPage.goto(`${base}/dashboard`);
  const themeToggle = desktopPage.getByRole("button", { name: "Modo oscuro", exact: true });
  assert.equal(await themeToggle.getAttribute("aria-pressed"), "false");
  await themeToggle.click();
  await desktopPage.waitForFunction(() => document.documentElement.classList.contains("dark"));
  await desktopPage.locator("main").getByRole("link", { name: "Horarios", exact: true }).click();
  await desktopPage.waitForURL(`${base}/horarios`);
  await desktopPage.reload();
  assert.equal(await themeToggle.getAttribute("aria-pressed"), "true");
  assert.ok(await desktopPage.locator("html").evaluate(el => el.classList.contains("dark")));

  const darkTokens = await desktopPage.locator(".schedule-theme").evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      ink: s.getPropertyValue("--ink").trim(),
      mutedForeground: s.getPropertyValue("--muted-foreground").trim(),
      brand: s.getPropertyValue("--brand").trim(),
      card: s.getPropertyValue("--card").trim(),
      background: s.getPropertyValue("--background").trim()
    };
  });
  assert.ok(computeContrastRatio(darkTokens.ink, darkTokens.card) >= 4.5);
  assert.ok(computeContrastRatio(darkTokens.mutedForeground, darkTokens.card) >= 4.5);
  assert.ok(computeContrastRatio(darkTokens.brand, darkTokens.background) >= 4.5);

  await desktopPage.keyboard.press("Tab");
  const horariosFocusTag = await desktopPage.evaluate(() => document.activeElement?.tagName ?? "");
  assert.ok(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(horariosFocusTag));

  await themeToggle.click();
  await desktopPage.waitForFunction(() => !document.documentElement.classList.contains("dark"));
  await desktopPage.reload();
  assert.equal(await themeToggle.getAttribute("aria-pressed"), "false");
  assert.ok(await desktopPage.locator("html").evaluate(el => !el.classList.contains("dark")));

  // Verify zero broken/unexpected external Google Font requests (K10).
  assert.deepEqual(externalFontRequests, []);
});
