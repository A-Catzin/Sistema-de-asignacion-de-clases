# Validación de carga, margen de cuotas `$0` y accesibilidad (T26 / AC40)

| Campo | Valor |
|---|---|
| Fecha de medición | 2026-12-01 |
| Rama / entorno | `feat/t26-carga-costo-uat` · Emuladores locales Firebase Auth + Cloud Firestore (`demo-sistema-asignacion`) + `next start` en loopback (`127.0.0.1:3100`) |
| Script reproducible | `npm run test:load:emulator` (`scripts/benchmark-t26.mjs`) y `npm run test:a11y:emulator` (`tests/browser/accessibility-and-responsive.smoke.mjs`) |
| Alcance | Evidencia técnica local de carga, optimización de lecturas, margen de cuotas por servicio y accesibilidad WCAG 2.2 AA; **no sustituye UAT institucional ni garantiza costo $0 en producción** |

---

## 1. Escenario sintético medido (`AC40` / `T02`)

Se sembró en emuladores limpios un conjunto 100% sintético del orden de volumen institucional acordado en `T02` y `AC40` (**12 759 documentos** en **1 153 ms**):

- **Usuarios:** `30` cuentas activas (`1` `superadmin`, `2` `admin`, `10` coordinadores de carrera y `17` cuentas auxiliares).
- **Catálogos:** `10` carreras, `120` docentes (`12` por carrera), `50` aulas (`5` por carrera), `200` materias (`20` por carrera), `1` ciclo activo y `13` bloques semanales.
- **Volumen operativo:** **`1 100` grupos activos** (`900` `final` + `200` `draft`, dentro del rango objetivo `1 000–1 300`), **`5 500` materias de grupo** (`groupSubjects`) y **`5 500` asignaciones activas**.

---

## 2. Latencias observadas (`p50`, `p95`, `max`) y estabilidad HTTP

> **Nota metodológica obligatoria:** los milisegundos siguientes se midieron sobre loopback local y el emulador Java de Firestore (que utiliza bloqueo pesimista de transacciones). Reflejan costo de serialización, consultas y contención de la aplicación, **no** latencia de red WAN ni tiempos de arranque en frío de producción.

### 2.1 Concurrencia habitual (`6` usuarios simultáneos — línea base `AC40`)

| Recorrido / Endpoint | Solicitudes | `p50` (ms) | `p95` (ms) | `max` (ms) | Códigos HTTP |
|---|---:|---:|---:|---:|---|
| `GET /api/schedules/defined` (lista paginada 25/pág.) | 30 | 70 | 130 | 136 | `30 × 200` |
| `GET /api/schedules/defined?groupId=…` (detalle definido) | 30 | 100 | 121 | 125 | `30 × 200` |
| `GET /api/schedules/work?careerId=…&kind=group` | 30 | 91 | 108 | 111 | `30 × 200` |
| `GET /api/reportes?groupId=…` (reporte de grupo acotado) | 18 | 92 | 115 | 116 | `18 × 200` |
| `GET /api/reportes` (coordinador, 1 carrera / 110 grupos) | 12 | 207 | 238 | 260 | `12 × 200` |
| `GET /api/teachers` (coordinador, docentes vinculados) | 18 | 698 | 1 320 | 1 545 | `18 × 200` |
| `GET /api/datos-incompletos` (coordinador, 1 carrera) | 12 | 3 354 | 3 584 | 3 838 | `12 × 200` |
| `GET /api/reportes` (admin global, 1 100 grupos / 5 500 filas) | 2 | 222 | 222 | 232 | `2 × 200` |

### 2.2 Concurrencia pico (`15` usuarios simultáneos — ventana `10–20` de `AC40`)

| Recorrido / Escenario | Concurrencia | `p50` (ms) | `p95` (ms) | `max` (ms) | Códigos HTTP |
|---|---:|---:|---:|---:|---|
| Lecturas mixtas de coordinadores (`30` req.) | 15 | 229 | 1 153 | 1 629 | `30 × 200` (`0 × 500`) |
| Altas disjuntas `POST /api/assignments` (`15` req.) | 15 | 11 579 | 19 156 | 19 279 | `15 × 201` (`0 × 500`) |
| Contención misma aula/bloque `POST /api/assignments` (`6` req.) | 6 | 6 619 | 7 529 | 7 890 | `1 × 201`, `5 × 409` (`0 × 500`) |

---

## 3. Optimización de lecturas Firestore aplicada en T26

Antes de T26, `listTeachers`, `getReportData` y `getIncompleteData` leían colecciones completas (`groups`, `assignments`, `groupSubjects`) y filtraban en memoria. A escala de `1 300` grupos × `13` bloques (`16 900` asignaciones activas), eso habría agotado la cuota gratuita de `50 000` lecturas/día en pocas recargas.

Con `src/infrastructure/firebase/query-utils.ts` (`getDocsById` + `queryWhereIn` en lotes de `≤ 30`):

| Servicio (vista de coordinador) | Lecturas estimadas antes (`1 300` grupos) | Lecturas estimadas después (`1 300` grupos) | Reducción |
|---|---:|---:|---|
| `GET /api/teachers` (`listTeachers`) | ~19 500 docs | ~150–300 docs (solo docentes vinculados y sus grupos referenciados) | ~65×–100× |
| `GET /api/reportes?groupId=…` | ~1 800–2 500 docs | ~130–200 docs | ~10× |
| `GET /api/reportes` (carrera del coordinador) | ~19 000 docs | ~1 200–1 800 docs | ~12× |
| `GET /api/datos-incompletos` (carrera) | ~25 500 docs | ~1 800–2 500 docs | ~10× |

**Reportes por ciclo (T27, 2026-12-08):** `/reportes`, `/api/reportes` y `/api/reportes/csv` leen un solo ciclo por consulta: el activo por defecto (`systemLocks/activeAcademicCycle`) o el elegido con `cycleId`. Grupos y asignaciones se consultan por `cycleId`; carreras, materias, bloques y aulas solo por los ID referenciados. El costo de un reporte ya no crece con el historial de ciclos anteriores. Para administradores se sigue leyendo el catálogo de docentes completo, que alimenta el filtro por docente.

**Datos incompletos por ciclo activo (T27, 2026-12-08):** `/datos-incompletos` revisa grupos, materias de grupo y asignaciones solo del ciclo activo. La carga docente que usa también cuenta solo ese ciclo, igual que el catálogo de docentes. Los catálogos (docentes, perfiles, materias, carreras, bloques y coordinaciones) se siguen leyendo completos en la vista de administrador porque no crecen con cada ciclo. Sin ciclo activo, solo se revisan los catálogos.

**Auditoría filtrada (T27, 2026-12-08):** `/api/admin/audit` ordena y limita en Firestore también cuando se filtra, así que lee como máximo el límite pedido (50 por defecto, 200 como máximo), con los índices de `firestore.indexes.json`.

---

## 4. Margen frente a cuotas gratuitas (`$0`) por servicio

Modelado reproducible en `src/domain/operations/quota-calculator.ts` (`tests/unit/quota-calculator.test.ts`), considerando `5` escrituras por mutación (asignación + 3 guardas + auditoría atómica) y `25%` de retrabajo (ediciones/cancelaciones):

| Servicio / Recurso | Cuota gratuita de referencia | Escenario A: `1 000` grupos × `13` bloques en `5` días pico | Escenario B: `1 300` grupos × `13` bloques en `5` días pico | Escenario C: `1 300` grupos × `13` bloques en `7` días pico |
|---|---|---|---|---|
| **Firestore — Escrituras/día** | `20 000` / día | `16 250` / día (`81,25%`, margen `18,75%`) — **Dentro** | `21 125` / día (`105,63%`) — **Excede en 5 días** | `15 090` / día (`75,45%`, margen `24,55%`) — **Dentro** |
| **Firestore — Lecturas/día** (modelo acotado, `0` reportes admin globales en día pico) | `50 000` / día | `48 640` / día (`97,28%`, margen `2,72%`) — **Ajustado** | `58 450` / día (`116,90%`) — **Excede** | `47 194` / día (`94,39%`, margen `5,61%`) — **Ajustado** |
| **Firestore — Almacenamiento** | `1 GiB` (`1 073 MiB`) | ~`19 MiB` (`< 2%`) — **Amplio margen** | ~`24 MiB` (`< 3%`) — **Amplio margen** | ~`24 MiB` (`< 3%`) — **Amplio margen** |
| **Firebase Auth — MAU** | `50 000` MAU / mes | `30` usuarios (`0,06%`) — **Amplio margen** | `30` usuarios (`0,06%`) — **Amplio margen** | `30` usuarios (`0,06%`) — **Amplio margen** |
| **Firestore PITR / Backups / TTL nativos** | **Sin cuota gratuita** | Deshabilitados (`$0`); respaldo manual por exportación en T28 | Deshabilitados (`$0`) | Deshabilitados (`$0`) |
| **Hosting SSR Next.js, Cloud Build, Artifact Registry y Cloud Logging** | Dependiente del host/región | **Pendiente de cierre en T27** (evaluar capa gratuita de Cloud Run / Firebase App Hosting / Vercel Hobby no comercial vs restricciones institucionales) | **Pendiente de cierre en T27** | **Pendiente de cierre en T27** |

### Advertencias obligatorias (`RULES.md` §2.3)

1. **No se declara costo `$0` garantizado:** en el plan Firebase Blaze no existe un tope duro de gasto (*hard spend cap*) para Cloud Firestore; las alertas de presupuesto únicamente envían notificaciones.
2. **Sensibilidad en lectura/escritura durante picos de `1 300` grupos:** concentrar `1 300` grupos con `25%` de retrabajo en solo `5` días supera la cuota gratuita diaria (`20 000` escrituras y `50 000` lecturas). Operar en ventana de `7` días y evitar recargas repetidas de reportes globales de administrador mantiene el consumo dentro de la franja gratuita, pero con margen estrecho en lecturas (`~5,6%`); un excedente puntual en Blaze se facturaría por uso (`$0.06` / 100k lecturas y `$0.18` / 100k escrituras), por lo que requiere disciplina operativa y monitoreo de cuotas en `T27`.
3. **Zona horaria de cuotas:** las cuotas diarias de Firestore se reinician a medianoche hora del Pacífico (`PT`), no en hora local de Cancún.

---

## 5. Auditoría automatizada de accesibilidad y responsividad (`K10` / `DESIGN.md`)

Verificado en vivo con `npm run test:a11y:emulator` (`tests/browser/accessibility-and-responsive.smoke.mjs`) en Chromium escritorio (`1366×900`) y móvil (`390×844`) sobre las **11 rutas** de la aplicación (`/login`, `/dashboard`, `/carreras`, `/docentes`, `/aulas`, `/grupos`, `/horarios` claro/oscuro, `/cohortes`, `/reportes`, `/datos-incompletos`, `/admin`):

- **Idioma y landmarks:** `<html lang="es">`, exactamente un `<main>` y al menos un `<h1>` no vacío en las 11 rutas.
- **Controles accesibles:** `0` controles interactivos visibles sin nombre accesible (`label`, `aria-label`, `aria-labelledby`, texto o `title`).
- **Teclado:** navegación `Tab` comprobada en `/login` y `/horarios` con foco visible.
- **Contraste WCAG 2.2 AA (`≥ 4,5:1`):** verificado tanto por prueba unitaria como desde `getComputedStyle` en navegador en modo claro (`--ink`, `--muted`, `--muted-foreground`, `--brand` sobre `--card`/`--background`) y modo oscuro (`/horarios`, `--ink` y `--muted-foreground` sobre `#1e293b` y `--brand` sobre `#0f172a`).
- **Tipografía y fallback (`K10`):** `--font-mono` incluye fallback explícito `monospace` y se verificaron **`0` peticiones externas fallidas** a Google Fonts.
- **Responsividad móvil (`390×844`):** `scrollWidth <= innerWidth` en las 11 rutas sin desbordamiento horizontal.

> La auditoría automatizada complementa —pero no sustituye— la revisión manual con teclado/lector de pantalla y la aceptación visual de los responsables institucionales en **Chrome/Edge de escritorio** y **Chrome/Safari móvil** ([UAT_CHECKLIST.md](UAT_CHECKLIST.md)).
