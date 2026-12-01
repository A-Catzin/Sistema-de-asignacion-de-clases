# T25 — Consolidación de suites y calidad automatizada
Rama: feat/t25-calidad-automatizada · Base: 9f4ccb5 · Desarrollo local; no publicar.
Verificación: Vitest, tipos, lint, build, 12 pasos HTTP en emuladores, 2 suites E2E en Chromium y revisión independiente (Risk: item 5).

## Specs

- S1 — «Unitarias, integración, permisos, concurrencia y E2E adaptadas; lint, tipos, build; CI con fixtures seguros y sin producción» (`docs/TASKS.md`, T25).
- S2 — «Desarrollo y pruebas con emuladores/fixtures sintéticos; no importar información ni cuentas del sistema anterior» y «El nuevo proyecto debe declarar sus runners propios y documentarlos antes de usarlos» (`docs/RULES.md`, §2.3–2.4).

## Tasks

- A1 · S1–S2 · inline · Completado y verificado: guardas fail-closed de entorno sintético y manifiesto de suites (`src/domain/quality/ci-guardrails.ts`, `tests/unit/ci-guardrails.test.ts` 5/5 RED -> GREEN).
- A2 · S1–S2 · inline · Completado y verificado: orquestador unificado con reinicio aislado de emuladores (`scripts/run-quality-suite.mjs`), scripts npm (`test:planning:emulator`, `test:integration:emulator`, `test:e2e:emulator`, `test:quality:emulator`), smoke E2E de reportes/superadmin (`tests/browser/reports-and-superadmin.smoke.mjs`), compatibilidad CSS minificado en `tests/browser/planning.smoke.mjs` y manejo limpio `409` por contención en `src/application/assignments/assignment-service.ts`.
- A3 · S1–S2 · inline · Completado y verificado: flujo CI sin secretos (`.github/workflows/ci.yml`), verificación completa en vivo (14/14 pasos en emuladores y Chromium), revisión independiente (`Risk: item 5`, `VERDICT: PASS`) y actualización de `docs/TASKS.md`, `docs/LOCAL_DEV.md` y `docs/RULES.md`.

## Log

- L1 — «Continua entonces».
- L2 — Verificación final en vivo aprobada: `typecheck`, `lint`, `vitest` (14/14 archivos, 65/65 pruebas), `next build`, `npm run test:quality:emulator` (14/14 pasos aislados: 12 HTTP T07–T24 + `superadmin` y 2 suites Chromium E2E `e2e-planning` 4/4 + `e2e-reports-superadmin` 1/1), cero procesos `next-server` residuales y revisión independiente de CI/seguridad con `VERDICT: PASS` sin bloqueadores.
