# Plan de desarrollo y transición

![Estado: desarrollo local](https://img.shields.io/badge/estado-desarrollo_local-blue)

| Métrica | Valor al 2026-12-09 |
|---|---|
| Versión documental | 1.6.0 |
| Total de tareas | 30 |
| Completed | 28 |
| In Progress | 1 |
| Not Started | 1 |
| Avance por conteo del plan completo | 28/30 = 93,3% (1 en progreso pendiente de firma UAT institucional; 1 sin iniciar: T29) |
| Implementación de aplicación destino | Fases 0–6 + T25 + T27 + T28 completas; T26 validada técnicamente (pendiente firma UAT humana); siguiente: firma UAT y T29 |

Los entregables terminados son **Fases 0–6 completas (T00–T24) y T25 (calidad automatizada y CI)**. El porcentaje no representa esfuerzo ni funcionalidades migradas a la app Web final. Las funciones de referencia no cuentan como tareas Firebase terminadas. Se trabaja hasta terminar el proyecto completo; las fases no son entregas MVP. Se inicia con datos nuevos y reglas anteriores. Presupuesto objetivo: $0; Blaze permitido sin autorización de cargos.

**Estados permitidos:** `Completed`, `In Progress`, `Not Started`. Cambiar un estado requiere evidencia; estar bloqueada no significa estar en progreso. Registrar el bloqueo en Notas. Prioridades Alta/Media/Baja son propuestas y deben validarse institucionalmente.

Fuentes: [PRD](PRD.md), [arquitectura](ARCHITECTURE.md), [plan de origen](../Migracion/04_PLAN_TRANSICION.md). Cada tarea incluye su dependencia en notas. Los criterios de aceptación de fases son controles de salida, no capacidades ya implementadas.

Para revisar avances ejecutables, consultar el [plan de MVP interno y demostraciones](MVP.md). Agrupa estas tareas sin reemplazar sus estados ni convertir los hitos en lanzamientos a producción.

## Fase 0 — Base documental y definición

| ID | Tarea | Prioridad | Estado | Notas / Entregable |
|---|---|---|---|---|
| T00 | Analizar referencia y crear suite modular | Alta | Completed | Seis documentos en `docs/`; distinción observado/propuesto/pendiente, enlaces y consistencia estructural revisados. Sin pruebas de runtime |
| T01 | Validar casos de aceptación del alcance completo | Alta | Completed | Dep. T00. [Matriz de 40 casos](ACCEPTANCE.md) y matriz confirmada por operación y rol, incluida la consulta general de solo lectura de horarios definidos (`final`/`archived`) para todo usuario autenticado, incorporando `Clave` en materias (sin `Créditos`). La ejecución en la aplicación destino queda en T06–T26 y UAT en T26/T29. |
| T02 | Acordar restricciones y responsables | Alta | Completed | Dep. T01. Presupuesto $0, zona horaria de Cancún, ~30 usuarios totales (6 habituales simultáneos, picos 10–20) y 1 000–1 300 grupos activos por ciclo en ventanas pico de ~1 semana (noviembre, febrero/marzo y agosto/septiembre). Navegadores: Chrome/Edge actuales en computadora (prioritario) y Chrome/Safari en celular. Respaldo compatible con $0: exportación diaria en semanas pico y semanal el resto del ciclo (RPO ≤ 24 h; recuperación mismo día hábil, a ensayar en T28). Sin fechas fijas; el solicitante validará el MVP interno y designará la aprobación formal de producción antes de T29. |
| T03 | Especificar reglas preservadas y revisar privacidad del paquete | Alta | Completed | Dep. T01. Reglas y excepciones confirmadas (AC04, AC22, AC26, AC31) más consulta general de solo lectura de horarios `final`/`archived` para usuarios autenticados (aislamiento estricto en `draft`/`review`). Contratos limpios por iniciar con datos nuevos: estados de grupo `draft|review|final|archived` (sin `active` heredado), módulos `0|1|2` con fechas específicas por ciclo más opción para casos especiales (PD-06), y materias con `Clave` única por carrera (sin `Créditos`). Paquete `/Migracion` y su hoja de cálculo permanecen excluidos de Git, sin importación ni publicación. |

**Salida:** alcance completo confirmado, detalles operativos cuantificables y excepciones documentadas. No publicar contenidos de `/Migracion` para conseguir esta aprobación.

## Fase 1 — Arquitectura, Setup & Environment

| ID | Tarea | Prioridad | Estado | Notas / Entregable |
|---|---|---|---|---|
| T04 | Seleccionar persistencia dentro de Firebase | Alta | Completed | El usuario aceptó Firestore tras confirmar presupuesto $0. SQL Connect descartado por costo recurrente de Cloud SQL; ADR-003 actualizado. Esquema y pruebas siguen en T05 |
| T05 | Probar vertical crítica de integridad | Alta | Completed | Dep. T01–T04 cerradas. [Prototipo local](../prototypes/assignment-integrity/README.md) con 12 pruebas puras (8 de dominio + 4 de autorización) y 26 del emulador aprobadas (20 de integridad con 3 guardas de proyección mínima + 2 de permisos/auditoría atómica + 4 de activación de ciclos e idempotencia ante reintentos, concurrencia y fallo parcial, cubriendo D0/AC21/AC30). Medido con `measure-t05.ts`: 4 lecturas / 5 escrituras por alta con aula y auditoría; 6 y 20 escrituras disjuntas sin abortos y 6 en conflicto sobre la misma aula con 1 ganadora; ~16 900 escrituras/día proyectadas para 1 300 grupos × 13 bloques en 5 días (<20 000 gratuitas); proyección mínima de aula en 81 B/entrada (~32,0 KB por 390 bloques, ~32,78 ciclos hasta 1 MiB). |
| T06 | Crear aplicación y entorno reproducible | Alta | Completed | Dep. T05 aprobado. `package.json`/`package-lock.json` raíz, Next.js 16/TypeScript strict, Tailwind con tokens `muted-foreground` y `line-subtle` (K07), SDK Web/Admin separados (`server-only`), `firebase.json` + `firestore.rules` (`allow read, write: if false;`), variables locales de emulador sin secretos documentadas en [LOCAL_DEV](LOCAL_DEV.md). Verificado: `typecheck`, `lint`, `vitest` (5/5), `next build` y arranque vivo D1 conectado a emuladores Auth (`127.0.0.1:9099`) y Firestore (`127.0.0.1:8080`) con `/api/health` y `/` en HTTP 200. |

**Salida:** diseño probado, instalación y entorno local documentados. Ningún recurso remoto se crea sin autorización de destino, operación y sesión.

## Fase 2 — Auth, permisos y auditoría

| ID | Tarea | Prioridad | Estado | Notas / Entregable |
|---|---|---|---|---|
| T07 | Implementar autenticación Firebase | Alta | Completed | Dep. T06. Inicio/cierre de sesión en `/login` y `/dashboard` (`src/features/auth/`); SDK Web en memoria (`src/infrastructure/firebase/client.ts`) separado del SDK Admin (`server-only`); verificación de `idToken` fresco y perfil activo en `userProfiles/{uid}` sin autoaprovisionamiento. Verificado con `typecheck`, `lint`, `vitest` (11/11) y prueba viva contra Auth Emulator (`npm run test:auth:emulator`). |
| T08 | Implementar sesión segura de servidor | Alta | Completed | Dep. T07. Cookie `__session` (`HttpOnly`, `SameSite=Lax`, `Secure` fuera de loopback, persistente 5 días) en `/api/auth/session`, política CSRF (`X-Requested-With`, `Sec-Fetch-Site`, `Origin`/`Host`), limpieza segura de cookies vencidas vía `/api/auth/clear` (sin logout-CSRF) con aviso informativo en `/login`, comprobación `checkRevoked: true`, revocación al salir e invalidación inmediata por cuenta inactiva o `privilegesUpdatedAtMs`. Verificadas 6 pruebas unitarias (`tests/unit/auth-session.test.ts`) y batería viva en emulador (`tests/integration/auth-session.integration.ts`: sin sesión, cookie vencida/forjada con limpieza en `/api/auth/clear`, protección contra logout-CSRF, CSRF en POST/DELETE, sin perfil/inactivo, sesión válida, desactivación y cambio de privilegios en curso, y rechazo tras revocación). |
| T09 | Implementar aprovisionamiento administrativo | Alta | Completed | Dep. T08. Servicio de aprovisionamiento (`src/application/users/provisioning.ts`), rutas protegidas `/api/admin/users`, `/api/admin/users/[uid]`, `/api/admin/coordinators/[uid]/scope` y panel `/admin`. Solo administrador activo crea/actualiza cuentas, reemplaza ámbito `coordinatorCareers`/`coordinatorTeachers`, revoca tokens al cambiar privilegios, evita autobloqueo de administrador y bloquea bootstrap duplicado (`systemBootstrap/initialAdmin`); cuenta nueva sin aprovisionamiento queda denegada. Verificado con `typecheck`, `lint`, `vitest` (18/18), `next build` y prueba viva `npm run test:provisioning:emulator`. |
| T10 | Implementar política por rol y ámbito | Alta | Completed | Dep. T08–T09. Política pura completa de la matriz T01/T03 (`src/domain/auth/authorization-policy.ts`) + cargador de ámbito en servidor (`src/lib/auth/server-scope.ts`) y denegación directa por `requireActiveAdmin` y `/admin`: cubre `admin` vs `coordinator`, carreras/docentes vinculados, bloques personalizados propios, modalidad/turno, grupos `draft`/`review` aislados vs consulta general de solo lectura en `final`/`archived`, excepciones AC22/AC26 y cierre total de mutaciones en grupos finalizados/archivados. Verificadas 7 pruebas unitarias (`tests/unit/authorization-policy.test.ts`) y denegaciones reales en `tests/integration/provisioning-and-scope.integration.ts`. |
| T11 | Implementar auditoría duradera | Alta | Completed | Dep. T10. Catálogo tipado (`src/domain/audit/audit-catalog.ts`) con sanitización recursiva de secretos/contraseñas/tokens, repositorio inmutable `batch.create`/`tx.create` (`src/infrastructure/audit/audit-store.ts`), atomicidad integrada en mutaciones de aprovisionamiento (`user.provision`, `user.update`, `user.bootstrap`, `coordinator.scope.replace`) con reversión ante fallo y endpoint `GET /api/admin/audit` restringido a `admin` activo. Verificado con `typecheck`, `lint`, `vitest` (21/21, incl. `tests/unit/audit-catalog.test.ts`), `next build` y `npm run test:provisioning:emulator` (correlación, actor humano, transiciones before/after, cero secretos y cero eventos fantasma ante rechazos). |

**Salida:** pruebas positivas/negativas para admin/coordinator y accesos sin sesión/inactivos/ajenos. No considerar Rules suficientes para operaciones Admin.

## Fase 3 — Catálogos y planeación base

| ID | Tarea | Prioridad | Estado | Notas / Entregable |
|---|---|---|---|---|
| T12 | Migrar oferta académica y requisitos | Alta | Completed | Dep. T10–T11. Dominio puro de oferta, `Clave` de materia normalizada y compatibilidad AC05/AC06 (`src/domain/academic/academic-offer.ts`), servicio transaccional con llaves únicas (`careerCodes`, `subjectCodes` por carrera, `subjectKeys`) y auditoría atómica (`src/application/academic/offer-service.ts`), rutas `/api/academic/{profiles,careers,subjects,subjects/[id]}` y vista `/carreras` con `Clave` (sin `Créditos`). Validación relacional de carreras/perfiles, filtros por ámbito para coordinador y ajuste de horas base permitido en su carrera. Verificado con `typecheck`, `lint`, `vitest` (25/25, incl. `tests/unit/academic-offer.test.ts`), `next build` y `npm run test:academic:emulator`. |
| T13 | Migrar docentes y control de carga | Alta | Completed | Dep. T12. Dominio puro de docentes, tope `maxHours` ≥ horas activas y desglose por coordinador sin filtrar grupos ajenos AC18/RN-04/AC31 (`src/domain/teachers/teacher-catalog.ts`), servicio transaccional con `teacherNames`, `teacherAvailableProfiles`, `coordinatorTeachers` y auditoría atómica (`src/application/teachers/teacher-service.ts`), rutas `/api/teachers` y `/api/teachers/[id]` y vista `/docentes` sin campo de expedientes. Verificado con `typecheck`, `lint`, `vitest` (29/29, incl. `tests/unit/teachers.test.ts`), `next build` y `npm run test:teachers:emulator`. |
| T14 | Migrar aulas, plantillas y bloques | Alta | Completed | Dep. T12. Dominio puro de intervalos, módulos `0|1|2`, coexistencia RN-02 y resolución de fechas de módulo con sobrescritura para casos especiales PD-06 (`src/domain/schedules/schedule-catalog.ts`), servicio transaccional con preservación histórica de inactivos RN-05 y aislamiento de bloques personalizados por creador AC09 (`src/application/schedules/schedule-service.ts`), rutas `/api/schedules/{classrooms,classrooms/[id],templates,blocks,blocks/[id]}` y vista `/aulas`. Verificado con `typecheck`, `lint`, `vitest` (34/34, incl. `tests/unit/schedules.test.ts`), `next build` y `npm run test:schedules:emulator`. |
| T15 | Migrar ciclos, grupos y materias del grupo | Alta | Completed | Dep. T12–T14. Alta de ciclos, grupos y materias, consulta por ámbito y transiciones persistidas con auditoría en `/api/planning`; AC25 valida las horas activas antes de cerrar. Edición general y cambio a ciclo activo por administración; ajuste de horas por ámbito (AC22) y perfil opcional solo por administración. AC26: baja administrativa con auditoría e historial de solo lectura por carrera, sin carga activa. Altas/bajas de materias y pantalla `/grupos` implementadas y probadas con ambos roles. Revisión del cambio de permisos aprobada tras corregir la conservación del perfil al reactivar materias. Verificación: 39 pruebas unitarias, 5 HTTP, un recorrido en navegador de escritorio y móvil, tipos, lint y compilación. Bitácora: [incremento T15](../odd/tasks/t15-planning-persistence.md). Fechas específicas predeterminadas de módulos 1 y 2 en el ciclo más opción de fecha especial; estados `draft|review|final|archived` (sin `active` heredado); preservar `Clave` en materias del grupo y excepciones T03 |

**Salida:** entidades consultables/editables por usuarios autorizados y relaciones consistentes. Este bloque no incluye todavía avance automático de cohortes.

## Fase 4 — Asignaciones, concurrencia y cohortes

| ID | Tarea | Prioridad | Estado | Notas / Entregable |
|---|---|---|---|---|
| T16 | Implementar alta, edición y cancelación de asignaciones | Alta | Completed | Dep. T15. API transaccional con auditoría y controles de carga, aula efectiva, estado, perfil y ámbito (`ce2cf9c`). El cruce por fecha compartida entre módulos avisa sin bloquear (`ae1e487`, AC15). Formulario e historial en `/grupos`, verificados con Chromium en escritorio y móvil, 2/2 HTTP T16, 39/39 unitarias, tipos, lint y build. La revisión adicional del backend no emitió aprobación; ver [bitácora](../odd/tasks/t16-asignaciones.md). |
| T17 | Probar y endurecer exclusión concurrente | Alta | Completed | Dep. T16. [Verificación local](../odd/tasks/t17-concurrencia.md) de docente, grupo, aula, unicidad, carga, edición y cancelación simultáneas y aviso entre módulos; 6 solicitudes a una misma aula dejan una activa con un evento y 20 disjuntas se guardan con sus 20 eventos. 13/13 pruebas T16–T17 y 39/39 unitarias, tipos y lint. Sin cambios de lógica ni validación de capacidad o costo de producción. |
| T18 | Migrar cohortes e historial | Alta | Completed | Dep. T15. API y pantalla `/cohortes`, historial manual por carrera, estados reservados a administración y grupo inicial explícito (`7cc5a48`, `48462ac`). 20/20 HTTP en emuladores limpios, 2/2 Chromium, 39/39 unitarias, tipos, lint y build. [Bitácora](../odd/tasks/t18-cohortes.md). |
| T19 | Implementar activación y avance idempotente | Alta | Completed | Dep. T17–T18. Activación atómica, avance por cohorte con recuperación, auditoría y controles exclusivos de administración en `/grupos`. Verificado: 2/2 HTTP T19 y 20/20 regresiones de planificación en emuladores aislados, 3/3 Chromium, 39/39 unitarias, tipos, lint y build. [Bitácora](../odd/tasks/t19-activacion-ciclos.md). |

**Salida:** paridad de las reglas enumeradas en [PRD §5](PRD.md#5-core-features--alcance-completo-y-ampliaciones-no-comprometidas) con evidencia de servidor/persistencia, no solo validación de formulario.

## Fase 5 — Interfaz, horarios y reportes

| ID | Tarea | Prioridad | Estado | Notas / Entregable |
|---|---|---|---|---|
| T20 | Adaptar navegación, paneles y horarios | Media | Completed | Dep. T16, T18–T19. `/horarios` separa consulta general de grupos definidos y consulta de trabajo por carrera y recurso. Agenda por día, clave, módulo y fechas; temas, carga, error y vacío. Verificación en emuladores: 2/2 HTTP T20, 1/1 AC31, 4/4 Chromium, 39/39 unitarias, tipos, lint y build. [Bitácora](../odd/tasks/t20-horarios.md). |
| T21 | Migrar reportes, CSV y datos incompletos | Alta | Completed | Dep. T20. Dominio puro de CSV en 10 columnas exactas con neutralización de fórmulas AC34 (`src/domain/reports/csv.ts`) e indicadores de datos incompletos AC36 (`src/domain/reports/incomplete-data.ts`), servicios de servidor estrictos por ámbito (`src/application/reports/{report-service,incomplete-data-service}.ts`), endpoints `/api/reportes`, `/api/reportes/csv` (denegación 401/403 sin revelar encabezados AC35) y `/api/datos-incompletos`, más vistas `/reportes` y `/datos-incompletos`. Verificado con `typecheck`, `lint`, `vitest` (50/50, incl. `tests/unit/reports-and-csv.test.ts`), `next build` y `npm run test:reports:emulator`. Bitácora: [T21](../odd/tasks/t21-reportes.md). |

**Salida:** aceptación de recorridos reales y exportaciones consistentes; UI no presenta acceso indebido ni confirma cambios rechazados.

## Fase 6 — Inicialización de datos y cuentas nuevos

| ID | Tarea | Prioridad | Estado | Notas / Entregable |
|---|---|---|---|---|
| T22 | Definir datos iniciales nuevos | Alta | Completed | Dep. T01–T03. Especificación de inicio limpio en [INITIAL_DATA](INITIAL_DATA.md) (orden de 9 pasos, responsables `admin`/`coordinator`, volúmenes T02, prohibición de importar origen o secretos) y validador determinista de paquetes de catálogos (`src/domain/initialization/initial-data-plan.ts`). Verificado con `typecheck`, `lint`, `vitest` (53/53, incl. `tests/unit/initial-data-plan.test.ts`) y `next build`. |
| T23 | Preparar cuentas nuevas y administrador inicial | Alta | Completed | Dep. T09, T22. Política fail-closed de token de bootstrap con comparación constante (`src/domain/initialization/bootstrap-policy.ts`), endurecimiento contra instancias con admin previo en `bootstrapInitialAdmin` (`src/application/users/provisioning.ts`), endpoint controlado `POST /api/admin/bootstrap` y procedimiento en [INITIAL_DATA](INITIAL_DATA.md). Verificado con `typecheck`, `lint`, `vitest` (55/55, incl. `tests/unit/bootstrap-policy.test.ts`), `next build` y `npm run test:bootstrap:emulator` (carrera concurrente 201/409, no repetición, auditoría sin secretos y alta de coordinador). |
| T24 | Ensayar inicialización limpia y captura de datos | Alta | Completed | Dep. T19, T21–T23. Fixtures sintéticos validados contra T22 (`src/domain/initialization/synthetic-seed.ts`) con guarda estricta solo-loopback/`demo-*`, comando idempotente `npm run seed:emulator` (`scripts/seed-emulator.ts`, con `--reset` aislado) y prueba de reintento sin duplicados (`npm run test:init:emulator`). Verificado con `typecheck`, `lint`, `vitest` (57/57, incl. `tests/unit/synthetic-seed.test.ts`), `next build` y `test:init:emulator`. |

**Salida:** cuentas nuevas y catálogos iniciales coherentes con captura segura. No se requiere exportación, conciliación origen-destino, traslado de contraseñas ni convivencia con el sistema anterior.

## Fase 7 — Testing, Deployment y corte

| ID | Tarea | Prioridad | Estado | Notas / Entregable |
|---|---|---|---|---|
| T25 | Consolidar suites y calidad automatizada | Alta | Completed | Dep. T06; cierre tras T24. Guardas fail-closed de entorno sintético (`src/domain/quality/ci-guardrails.ts`), orquestador unificado con reinicio aislado de emuladores (`scripts/run-quality-suite.mjs`, `npm run test:quality:emulator`), smoke E2E extendido a T21–T24 y `superadmin` (`tests/browser/reports-and-superadmin.smoke.mjs`), manejo limpio `409` por contención en asignaciones y flujo CI sin credenciales de producción (`.github/workflows/ci.yml`). Verificado en vivo: `typecheck`, `lint`, `vitest` (65/65 en 14 archivos), `next build`, 12/12 pasos HTTP en emuladores (T07–T24 y `superadmin`), 2/2 suites E2E en Chromium escritorio/móvil y revisión independiente de CI/seguridad (`VERDICT: PASS`). Bitácora: [T25](../odd/tasks/t25-calidad-automatizada.md). |
| T26 | Validar carga, costo y aceptación institucional | Alta | In Progress | Dep. T24–T25. Evidencia técnica completada en [LOAD_AND_COST_VALIDATION](LOAD_AND_COST_VALIDATION.md) y guía UAT en [UAT_CHECKLIST](UAT_CHECKLIST.md): optimización de lecturas acotadas para coordinadores (`~10×–100×` menos lecturas en `teacher-service`, `report-service` e `incomplete-data-service`, revisión independiente `VERDICT: PASS`), manejo limpio `409` por contención transaccional, benchmark sintético `npm run test:load:emulator` (`1 100` grupos / `5 500` asignaciones / `30` usuarios, `0` HTTP 500 en 6 y 15 concurrentes), modelo multi-servicio `$0` sin declaración de gratuidad garantizada (`quota-calculator.ts`), auditoría Chromium WCAG 2.2 AA/móvil en 11 rutas (`test:a11y:emulator`) y `15/15` pasos en `test:quality:emulator`. **Pendiente para `Completed`:** ejecución y firma UAT humana por los responsables institucionales (`T27` y `T28` quedan desbloqueadas). Bitácora: [T26](../odd/tasks/t26-carga-costo-uat.md). |
| T27 | Preparar despliegue y observabilidad | Alta | Completed | Dep. T04, T06, T10, T25. [Diagnóstico de despliegue](DEPLOYMENT_PREPARATION.md), [guía institucional](DEPLOY_GUIDE.md) y [bitácora](../odd/tasks/t27-despliegue-observabilidad.md). Demo en Firebase App Hosting (`test-e42bd`) con Google Auth, aprobación de solicitudes, `BOOTSTRAP_ADMIN_TOKEN` retirado, reportes/datos incompletos acotados al ciclo activo, índices compuestos de `auditEvents` desplegados (`READY`), `/api/health/ready` en `200`, registro estructurado JSON de errores y monitoreo en consola (uptime check cada 5 min, alertas de `request-error` y 5xx, y presupuesto de Billing verificados el 2026-12-08). |
| T28 | Ensayar restauración y reversión | Alta | Completed | Dep. T24, T27. [Runbook de recuperación](RECOVERY_RUNBOOK.md), dominio de respaldo con SHA-256 y guardas fail-closed (`src/domain/recovery/backup-bundle.ts`), CLI `$0` (`scripts/backup-restore.ts`: `export`/`verify`/`restore`), pruebas unitarias (`tests/unit/backup-bundle.test.ts`, 3/3) y ensayo aislado en emulador (`npm run test:recovery:emulator`, 2026-12-09: `T28_PASS`, 319 documentos en 28 colecciones restaurados en 583 ms con integridad referencial y roles verificados). Sin usar backups/PITR nativos pagos. Bitácora: [T28](../odd/tasks/t28-restauracion-reversion.md). |
| T29 | Ejecutar puesta en marcha y estabilización autorizadas | Alta | Not Started | Dep. T26–T28. Aprobación explícita, datos/cuentas nuevos, recuperación probada, controles de consumo y monitoreo. No hay corte ni retiro de origen dentro de este alcance |

**Salida:** todas las puertas de aceptación del proyecto completo aprobadas con evidencia y responsable. La publicación ni los cargos están autorizados por la creación de estos documentos.

## Ruta crítica y trabajo inmediato

`T01–T03 + T04 confirmado → T05 → T06 → T07–T11 → dominios → integridad/cohortes → inicialización nueva → aceptación/recuperación → T29`.

T22 puede adelantarse con responsables de captura y no requiere esperar toda la UI; no implica acceso al origen. T25 debe crecer con cada módulo, no empezar al final; el estado global seguirá pendiente hasta configurar el entorno. T27 puede prepararse antes de UAT, pero no habilita el corte por sí sola.

**Siguiente acción recomendada:** cerrar **T26** a `Completed` con la ejecución y firma humana de [UAT_CHECKLIST](UAT_CHECKLIST.md) y aprobar privacidad ([PRIVACY_DRAFTS](PRIVACY_DRAFTS.md)) para habilitar **T29** en el proyecto Firebase institucional siguiendo [DEPLOY_GUIDE](DEPLOY_GUIDE.md) y [RECOVERY_RUNBOOK](RECOVERY_RUNBOOK.md).

## Criterio de actualización

**Dimensionamiento de T02:** el ejemplo de horario entre semana contiene 5 materias y 13 bloques semanales. En sabatino se reportaron grupos con 2 o 3 materias, con variación. Los módulos 1 y 2 usan las mismas fechas específicas predeterminadas a nivel del ciclo escolar, con una opción para registrar fechas personalizadas en casos especiales; véase [SRS](SRS.md), PD-06.

- Una tarea solo pasa a Completed cuando tiene entregable y checks observados; registrar referencia de cambio y resultado en notas.
- Actualizar los cuatro conteos y los porcentajes cuando cambie un estado.
- Si cambia alcance, editar PRD y dependencias antes de estimar fechas.
- Conservar una única fuente de progreso aquí; MEMORY resume y enlaza, no mantiene un segundo backlog contradictorio.
- Este plan no asigna horas, fechas ni compromete funciones futuras sin validación de T01/T02.
