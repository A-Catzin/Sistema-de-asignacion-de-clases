# T28 — Ensayar restauración y reversión
Rama de trabajo: `main` · Base: `4874b64` · Entrega: `ask-on-risk`.
Verificación: pruebas unitarias de integridad + ensayo real en emulador aislado (nunca en producción).

## Specs

- **S1 (AC39).** «Ensayar restauración/reversión en estado aislado y comprobar recuperación de relaciones y acceso conforme a la línea base $0: respaldo exportado diario en semanas pico y semanal el resto del ciclo (RPO objetivo ≤ 24 h; recuperación manual objetivo el mismo día hábil). No usar producción como ensayo.»
- **S2 (T28).** «Runbook para nuevos datos con responsables, RPO/RTO y criterios; recuperación ensayada compatible con objetivo $0. No asumir gratuitos backup/PITR/restauración nativos de Firestore.»
- **S3 (RF-34 / RNF-10).** «Disponer de un procedimiento de restauración/reversión probado en estado aislado, con recuperación de relaciones y acceso.»

## Tasks

- **T28.1** · S1, S2, S3 · Inline · Módulo de respaldo lógico portátil con checksum SHA-256, tipos Firestore y guardas fail-closed (`src/domain/recovery/backup-bundle.ts` + `tests/unit/backup-bundle.test.ts`) · Completada (3/3 pruebas unitarias).
- **T28.2** · S1, S2, S3 · Inline · CLI operativa `scripts/backup-restore.ts` (`export`, `verify`, `restore`) compatible con objetivo `$0` (sin backup/PITR nativo pago) · Completada.
- **T28.3** · S1, S3 · Inline · Ensayo automatizado de destrucción y restauración en emulador aislado (`tests/integration/recovery-rehearsal.integration.ts`, comprobando relaciones, integridad y acceso) · Completada (`T28_PASS`, 319 documentos / 28 colecciones restaurados en 583 ms).
- **T28.4** · S2 · Inline · Runbook institucional (`docs/RECOVERY_RUNBOOK.md`), enlace desde `docs/DEPLOY_GUIDE.md` y cierre de T27/T28 en `docs/TASKS.md` · Completada.

## Log

- **L1.** 2026-12-09: «Pues hacemos el mergue, luego con lo que debemos avanzar es El t28 que es lo que podemos hacer ahora». `docs/deploy-guide` (`4874b64`) mergeado en fast-forward a `main`.
- **L2.** 2026-12-09: Implementado `src/domain/recovery/backup-bundle.ts`, `scripts/backup-restore.ts`, `tests/unit/backup-bundle.test.ts`, `tests/integration/recovery-rehearsal.integration.ts` y `docs/RECOVERY_RUNBOOK.md`. Verificación: `npm run typecheck`, `npm run lint`, `npm test` (`20/20` archivos, `103/103` pruebas) y ensayo aislado en emulador (`T28_PASS`, 319 documentos en 28 colecciones restaurados en 583 ms, SHA-256 verificado, documento espurio eliminado, integridad referencial y roles verificados). T27 y T28 marcados `Completed` en `docs/TASKS.md`.
