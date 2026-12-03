# Feature: CSV Import/Export & Coordinator Catalog Creation
- Branch: `feat/tup-ui`
- Risk: `item 2 (coordinator catalog creation, CSV bulk import scope guards, and CSV formula-injection neutralization)`

## Specs
- **S1**: "Oye tengo varias cosas a considerar/mejorar como por ejemplo para subir/crear docentes, materias,grupos,aulas y poder subirlas desde algun cvs para tener todo bien y considerar lo que suben los coordinadores, tambien una forma rapida de descargar informacion en cvs ya sea del docente, grupos,etc."
- **S2**: "Directamente pero admin creo que se encargara de las aulas, y los coordinadores de lo dems"
- **S3**: Classrooms (`aulas`) manual creation and CSV import are strictly Admin/Superadmin only (`403` for Coordinator); both roles may export classrooms CSV.
- **S4**: Teachers (`docentes`) manual creation and CSV import are allowed for Admin/Superadmin and Coordinator; Coordinator creations use default `20 h` (`2000` hundredths) and deduplicate existing teachers by normalized name or lowercase email (auto-linking `coordinatorTeachers` and add-only merging `availableProfileCodes` without overwriting general fields or `maxHours`).
- **S5**: Subjects (`materias`) and Groups (`grupos`) manual creation and CSV import are allowed for Admin/Superadmin and Coordinator strictly within `actor.careerIds` (`403` / row error on foreign careers).
- **S6**: Quick CSV downloads (`GET /api/csv/export` with UTF-8 BOM and formula neutralization via `escapeCsvCell`, plus `?teacherId=` on `/reportes`) cover templates (`?template=1`), catalogs (`teachers`, `subjects`, `groups`, `classrooms`), and schedules (`teacher-schedule` with foreign IDs redacted, `group-schedule`).

## Tasks
- [x] **T1** (`S1, S2, S3, S4, S5`) — Domain CSV parser/serializer, `canCreateTeacher`/`canCreateSubject`, coordinator teacher deduplication/auto-link & subject creation + unit/integration tests · Route: `direct inline` · Commit: `f337716`
- [x] **T2** (`S1, S2, S3, S4, S5, S6`) — `csv-transfer-service.ts`, `GET /api/csv/export`, `POST /api/csv/import`, `teacherId` filter in `/api/reportes/csv` + integration tests · Route: `direct inline` · Commit: `13ac6d0`
- [x] **T3** (`S1, S2, S3, S4, S5, S6`) — Reusable `CsvImportPanel`, UI forms & quick CSV download links across `/docentes`, `/carreras`, `/grupos`, `/aulas`, `/asignaciones`, `/horarios`, `/reportes`, E2E + a11y + Independent Security Verifier (`VERDICT: PASS`) · Route: `direct inline` · Commit: `closing slice on feat/tup-ui`

## Log
- **L1 (user)**: "Oye tengo varias cosas a considerar/mejorar como por ejemplo para subir/crear docentes, materias,grupos,aulas y poder subirlas desde algun cvs para tener todo bien y considerar lo que suben los coordinadores, tambien una forma rapida de descargar informacion en cvs ya sea del docente, grupos,etc."
- **L2 (user)**: "Directamente pero admin creo que se encargara de las aulas, y los coordinadores de lo dems"
- **L3 (user)**: "Ok me parece bien para comenzar con el plan de implementacion de eso"
