# Definición de datos iniciales nuevos (T22)

Este documento fija el plan de captura limpia para arrancar la aplicación en Firebase/Firestore desde una instancia vacía (`AC38`, `RF-33`).

## Reglas de alcance y privacidad

- **Inicio limpio obligatorio:** no consultar producción anterior, no importar hojas de cálculo ni archivos de `/Migracion`, y no trasladar cuentas, contraseñas ni hashes del sistema anterior.
- **Sin secretos en plantillas ni fixtures:** los paquetes de captura definen catálogos y correos de referencia; las contraseñas temporales de cuentas nuevas se generan o capturan únicamente durante el aprovisionamiento controlado (`T23`), nunca en Git.
- **Presupuesto objetivo $0:** la carga inicial y el trabajo concentrado en ventanas pico (~1 semana por período) respetan las proyecciones validadas en `T02` y `T05`.

## Orden obligatorio de captura y responsables

El orden está fijado en [initial-data-plan.ts](../src/domain/initialization/initial-data-plan.ts) (`INITIAL_CAPTURE_ORDER`) para garantizar integridad referencial desde el primer registro:

| Orden | Entidad / colección Firestore | Responsable | Reglas y llaves de unicidad |
|---|---|---|---|
| 1 | Administrador inicial (`systemBootstrap/initialAdmin`, `userProfiles`) | Administrador inicial autorizado | Bootstrap de un solo uso (`T23`); no repetible para escalar privilegios (`AC03`, `AC38`). |
| 2 | Perfiles docentes (`teacherProfiles`) | `admin` | Código normalizado único (`[A-Z0-9_]+`), p. ej. `ING_SIS`, `MAT`. |
| 3 | Carreras (`careers`, `careerCodes`) | `admin` | Código único (`2–24` caracteres, p. ej. `ISC`). |
| 4 | Coordinadores y ámbitos (`userProfiles`, `coordinators`, `coordinatorCareers`) | `admin` | Cuenta activa con rol `coordinator`. **Una carrera pertenece como máximo a un coordinador** (`AC04`). |
| 5 | Materias y requisitos (`subjects`, `subjectCodes`, `subjectKeys`, `subjectRequirements`) | `admin` | Incluye **`Clave` única por carrera** (p. ej. `ISC06`), sin `Créditos`; cuatrimestre `1–12`; horas base `> 0` y `≤ 99`; perfiles existentes. |
| 6 | Docentes y vínculos (`teachers`, `teacherNames`, `teacherAvailableProfiles`, `coordinatorTeachers`) | `admin` (alta) · `coordinator` (ajuste operativo posterior) | Nombre normalizado único, `maxHours` `0–99` (default `20`), coordinador responsable activo y perfiles válidos. Un docente sí puede vincularse a varios coordinadores (`AC04`, `AC31`). Sin carga de expedientes. |
| 7 | Aulas (`classrooms`, `classroomNames`) | `admin` | Nombre normalizado único, tipo opcional y capacidad entera `0–5000`. |
| 8 | Plantillas y bloques base (`scheduleTemplates`, `scheduleBlocks`) | `admin` | Combinación única `(modality, shift)` válida (`virtual_modular` solo `matutino`, `maestrias` solo `vespertino`). Módulos explícitos `0 \| 1 \| 2`: `sabatino`/`virtual_modular` usan `1 \| 2`, demás `0` (`AC10`). |
| 9 | Ciclo escolar activo inicial (`academicCycles`, `systemLocks/activeAcademicCycle`) | `admin` | Código único, `status: "active"` y fechas específicas predeterminadas `module1Dates` / `module2Dates` sin traslape entre sí (`PD-06`). |

Tras completar estos 9 pasos, cada `coordinator` (dentro de su carrera) o `admin` crea los grupos iniciales en estado `draft` con sus materias (`groupSubjects`) y asignaciones.

## Volúmenes estimados de operación (base T02)

- **Usuarios:** ~30 cuentas totales (6 simultáneas habituales, picos de 10–20).
- **Grupos por ciclo:** 1 000–1 300 grupos activos concentrados en ventanas de ~1 semana (noviembre, febrero/marzo, agosto/septiembre).
- **Materias por grupo:** ~5 materias / 13 bloques semanales en escolarizado; 2–3 materias variables en sabatino.

## Bootstrap controlado del administrador inicial (T23)

1. Habilitar temporalmente la variable de entorno de servidor `BOOTSTRAP_ADMIN_TOKEN` (mínimo 16 caracteres aleatorios, nunca guardada en Git). Si falta o es demasiado corta, `POST /api/admin/bootstrap` falla cerrado con HTTP `403` (`bootstrap-disabled`).
2. Ejecutar una sola solicitud `POST /api/admin/bootstrap` con cabeceras `X-Requested-With: XMLHttpRequest`, `Origin` válido y `X-Bootstrap-Token`. El servicio crea atómicamente el candado `systemBootstrap/initialAdmin`, la cuenta activa con rol `admin` y el evento inmutable `user.bootstrap` sin contraseñas en auditoría.
3. Cualquier repetición o solicitud concurrente posterior devuelve HTTP `409` (`bootstrap-already-completed`) sin crear cuentas ni escalar privilegios (`AC03`, `AC38`).
4. Retirar `BOOTSTRAP_ADMIN_TOKEN` del entorno inmediatamente después de crear el administrador inicial y aprovisionar al resto de coordinadores exclusivamente desde `/admin` (`POST /api/admin/users`).

## Validaciones previas a la captura (idempotencia)

Antes de ejecutar una inicialización limpia (`T24`), el paquete de catálogos debe aprobar `validateInitialCatalogBundle` en [initial-data-plan.ts](../src/domain/initialization/initial-data-plan.ts), que verifica:

1. Cero referencias inexistentes (`careerCode`, `profileCode`, `coordinatorEmail`, `templateCode`).
2. Cero duplicados en claves de carreras, `Clave` de materias por carrera, nombres normalizados de materias/docentes/aulas y plantillas.
3. Exclusividad de carrera por coordinador (`AC04`).
4. Validez de combinaciones modalidad/turno, rangos `HH:MM`, módulos `0 | 1 | 2` por modalidad (`AC10`) y bloques base sin traslape (`RN-01`, `RN-02`).
5. Fechas ISO válidas y disjuntas entre Módulo 1 y Módulo 2 en el ciclo inicial (`PD-06`).
