# T26 — Validación de carga, costo y aceptación institucional
Rama: feat/t26-carga-costo-uat · Base: 094b42f · Desarrollo local; sin despliegue ni firma UAT humana simulada.
Verificación: Vitest, tipos, lint, build, benchmark sintético 1 100 grupos (6/15 usuarios concurrentes), auditoría Chromium WCAG/móvil en 11 rutas, suite completa de 15 pasos y revisión independiente de ámbito (`Risk: item 2`).

## Specs

- S1 — «Medir p95 y operaciones; comprobar objetivo $0 y margen de cuotas de todos los servicios; no declarar costo cero garantizado; UAT por responsables; auditoría de accesibilidad pertinente» (`docs/TASKS.md`, T26).
- S2 — «Medir carga de consultas y mutaciones de recorridos representativos, p95 y operaciones de cada servicio con datos sintéticos del orden de volumen estimado y una ventana de trabajo concentrado de aproximadamente una semana por período de mayor actividad, validando en Chrome/Edge de escritorio (prioritario) y Chrome/Safari móvil. No convertir las estimaciones en lecturas mensuales ni afirmar costo $0 sin medición y cuotas verificadas.» (`docs/ACCEPTANCE.md`, AC40).
- S3 — Mantener aislamiento estricto de ámbito AC04/AC31/AC33/AC36 al optimizar lecturas de coordinador en Firestore y registrar honestamente el estado `In Progress` hasta contar con la firma UAT institucional (`docs/RULES.md`, §1.5).

## Tasks

- A1 · S1–S2 · inline · Completado y verificado: modelo puro de cuotas `$0` y contraste WCAG (`src/domain/operations/quota-calculator.ts`, `tests/unit/quota-calculator.test.ts` 5/5 RED -> GREEN).
- A2 · S1–S3 · inline · Completado y verificado: utilidades de consulta acotada y manejo de contención (`src/infrastructure/firebase/query-utils.ts`), optimización de lecturas de coordinador en `teacher-service.ts`, `report-service.ts` e `incomplete-data-service.ts`, y endurecimiento ante `Transaction is invalid or closed` / contención en `assignment-service.ts`, `planning-service.ts`, `cycle-activation.ts` y `cycle-advancement.ts` (revisión independiente `Risk: item 2` -> `VERDICT: PASS`).
- A3 · S1–S2 · inline · Completado y verificado: auditoría automatizada Chromium WCAG 2.2 AA, teclado, `K10` y móvil en las 11 rutas (`tests/browser/accessibility-and-responsive.smoke.mjs`, integrada como paso 15 en `test:quality:emulator`).
- A4 · S1–S3 · inline · Completado técnicamente (T26 en `In Progress` en `TASKS.md` pendiente únicamente de firma UAT humana): benchmark sintético `AC40` (`scripts/benchmark-t26.mjs`), reporte [LOAD_AND_COST_VALIDATION.md](../../docs/LOAD_AND_COST_VALIDATION.md) y guía [UAT_CHECKLIST.md](../../docs/UAT_CHECKLIST.md).

## Log

- L1 — «Si me parece bien».
- L2 — Verificación final aprobada: `typecheck`, `lint`, `vitest` (15/15 archivos, 70/70 pruebas), `next build`, `npm run test:load:emulator` (12 759 docs / 1 100 grupos / 5 500 asignaciones / 30 usuarios; `0` HTTP 500 en 6 habitual y 15 pico; `15/15` altas disjuntas `201` y `1×201 + 5×409` en contención), `npm run test:quality:emulator` (15/15 pasos aislados: 12 HTTP + 3 suites Chromium E2E incluyendo 11 rutas WCAG/móvil), 0 procesos `next-server` residuales y revisión independiente de ámbito con `VERDICT: PASS`. `T26` queda honestamente en `In Progress` esperando únicamente la ejecución/firma UAT institucional.
