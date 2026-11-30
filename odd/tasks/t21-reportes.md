# T21 — Reportes, exportación CSV y datos incompletos
Rama: feat/t21-reportes · Base: 87a472d · Desarrollo local; no publicar.
Verificación: Vitest, tipos, lint, compilación y emuladores Auth/Firestore.

## Specs

- S1 — «Reporte y CSV incluyen asignaciones activas, respetan filtro de grupo, ámbito y orden de referencia; conciliar filas y conteos con la vista. Mantener las diez columnas de referencia al adaptar T21» (`AC33`, `RF-29`, `PD-10`).
- S2 — «Exportar comillas, separadores y saltos de línea sin romper celdas; neutralizar fórmulas y prefijos peligrosos según el escape de referencia» (`AC34`, `RF-30`).
- S3 — «Petición directa al endpoint CSV protegido debe denegarse sin revelar datos» (`AC35`, `RF-03`).
- S4 — «Consulta de datos incompletos respeta ámbito y concilia sus indicadores con el estado académico» (`AC36`, `RF-31`, `PD-10`).

## Tasks

- A1 · S1–S4 · inline · Implementado y verificado: dominio CSV (10 columnas + escape), catálogo de indicadores de datos incompletos, servicios `/api/reportes{,/csv}` y `/api/datos-incompletos`, vistas `/reportes` y `/datos-incompletos`, pruebas unitarias y en emulador.

## Log

- L1 — «Ok entonces sigue con el T21».
- L2 — RED: `tests/unit/reports-and-csv.test.ts` falló por módulo ausente. GREEN: 11/11 en `reports-and-csv.test.ts` y 50/50 en Vitest, `typecheck`, `lint` y `next build` aprobados.
- L3 — Emuladores Auth/Firestore: `npm run test:reports:emulator` (1/1) y `npm run test:auth:emulator` (1/1) aprobados sin procesos residuales (`NO_LEFTOVER_NEXT`). T21 cerrada en `docs/TASKS.md` (22/30 = 73,3%).
