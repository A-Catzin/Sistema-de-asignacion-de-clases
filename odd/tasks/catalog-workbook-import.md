# Catalog workbook import
Objective: one additive XLSX import for catalog setup on `feat/catalog-workbook-xlsx`.
Delivery: one feature branch, no merge or deployment; Vitest and isolated emulator/Chromium.

## Specs

- S1. “no tener tantos archivos para la importacion si no que tratar de recortar las cargas que debo de hacer.” Accept one workbook, preview before writes and explicitly confirm. Apply in dependency order and report real results for each catalog.
- S2. “mejorar los 5 para reducirlo a 3-2 no se que tanto se pueda pero sin perder lo especifico”. Use **Oferta académica** (careers and subjects), **Recursos** (teachers and rooms) and **Grupos**. Preserve their specific fields.
- S3. “Si que se queden la individual”. Retain the five existing standalone CSV flows and authorization rules. Combined workbook is an administrative workflow; locally verify without Firebase Test writes.

## Tasks

- [ ] T1 · S1–S3 · inline coupled workbook/parser/preview/import/UI unit; delegated read-only map completed; verify the new administrative write boundary independently before delivery.

## Log

- L1. “Si que se queden la individual”
- L2. Baseline 72fe0a2. Preserve unrelated workspace edits. Workbook limit 500 rows; explain partial writes and do not claim a multi-catalog atomic transaction.
- L3. “Bueno trabajamos en las correciones necesarias”. Reproduced 23 TypeScript diagnostics; corrected the preview document shape and CSV correlation ID type. In a loopback scratch copy, TypeScript, production build, all 103 unit tests, `academic-offer` integration, and `e2e-reports-superadmin` Chromium passed. The API test checks read-only preview, confirmation, per-catalog counts, payload mismatch, and role denial. Chromium uploads a filled copy of the downloaded Excel template and checks that the individual CSV links remain available. No live database or remote changes.
- L4. Independent verification reproduced a group subject lookup mismatch that allowed predictable partial writes, and found mismatches in preview deduplication and the note length limit. The corrected preview matches CSV group subject tokens, excludes deleted groups, detects existing teacher emails, and accepts notes up to 500 characters. The regression checks invalid preview, HTTP 409, no persisted career, and preserved notes. Final typecheck, focused ESLint, 103 unit tests, production build, emulator integration and Chromium completed successfully; the independent recheck closed the reported items. Pending: isolate the workbook changes from unrelated local edits, reconcile with `main` and review that exact candidate before committing or publishing. No remote operations performed.

- L5. “Puedes hacer el commit y el push?” Isolated the workbook from unrelated local changes in a separate worktree based on main 62489ab. Kept the API, UI, and regression tests together so the change can be reverted without removing the five individual CSV importers.

- L6. The exact workbook changes atop main 62489ab passed production build (including TypeScript), 103 unit tests, the academic-offer integration, and Chromium upload/preview/commit. The feature is one coherent local commit candidate; review and push are separate.

- L7. Native review finding R3-001: a 500-row workbook whose decoded JSON exceeded 1 MB returned 413 (RED). Kept the 1 MB XLSX cap and applied a separately bounded 7 MB cap to the authenticated JSON endpoint. GREEN: large preview without writes, oversized request still 413, production build, 103 unit tests, integration and Chromium.
