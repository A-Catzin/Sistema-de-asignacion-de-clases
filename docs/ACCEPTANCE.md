# Matriz de aceptación del sistema completo

Fecha: 2026-11-23. Definición de T01/T03 confirmada por operación y rol; la ejecución integral en la aplicación destino queda pendiente de T06–T26 (la vertical técnica T05 ya probó en emulador local las invariantes críticas de AC11–AC21, AC27–AC28, AC30 y AC37).
Objetivo: conservar las reglas del origen y convertir los requisitos F01–F12 del [PRD](PRD.md) en comprobaciones observables para el destino Firestore.

## Cómo utilizarla

- **Paridad:** regla observada estáticamente en SQL o acciones de referencia; falta demostrarla en el destino.
- **Destino:** requisito ya documentado en el PRD, no necesariamente demostrado por el origen.
- **Pendiente:** decisión o comprobación aún no resuelta; no constituye autorización para cambiar reglas.
- La matriz y las reglas por operación/rol de T01/T03 quedaron validadas para iniciar T06; la aceptación operativa completa de la aplicación destino se ejecutará y aprobará en T26/T29 (UAT).

Las pruebas futuras deben entrar por el caso de uso o endpoint público, con fixtures sintéticos y estado aislado. Comprobar respuesta y estado persistido, incluido historial/auditoría cuando corresponda. Una mutación rechazada no debe dejar asignaciones, reservas o carga parcialmente modificadas. No usar datos ni cuentas anteriores.

## 1. Identidad, permisos y catálogos

| Caso | Función / actor | Escenario y resultado esperado | Base |
|---|---|---|---|
| AC01 | F01 / admin, coordinator | Cuenta activa con identidad válida inicia sesión; cierre, expiración y revocación impiden reutilizar la sesión según la política de sesión que se implemente. | Destino: PRD F01, T07–T08 |
| AC02 | F01–F02 / sin sesión o cuenta inactiva | Solicitar directamente una lectura o mutación protegida se deniega; ocultar botones no cuenta como control. No persistir cambios rechazados. | Destino: PRD F01–F02 |
| AC03 | F01 / cuenta nueva | Enviar metadatos de rol `admin` no concede privilegios. Solo la operación administrativa autorizada puede habilitar y asignar rol; el bootstrap inicial se comprueba aparte. | Paridad: [S03]; destino: T09 |
| AC04 | F02 / coordinator | Permitir acceso a la carrera autorizada y a docentes vinculados en grupos de trabajo (`draft`/`review`). Una carrera no se comparte entre coordinadores. Con un docente vinculado a dos coordinadores de carreras distintas, cada uno puede consultar el docente sin obtener acceso al detalle de grupos en `draft`/`review` ni edición de otra carrera; en grupos `final`/`archived`, todo usuario autenticado puede consultar su horario definido en solo lectura. Denegar vínculos ajenos e inactivos. | Ámbitos y vista general de horarios definidos confirmados por el usuario; paridad: [S02], [S03] |
| AC04b | F02 / superadmin, admin, coordinator | Solo `superadmin` puede habilitar o bloquear módulos globalmente por rol (`admin`/`coordinator`) y definir excepciones por usuario (`allow`/`block`/`inherit`) con auditoría atómica. La excepción por usuario siempre prevalece sobre el rol (tanto para permitir un módulo bloqueado al rol como para bloquear un módulo permitido); volver a `inherit` elimina la excepción persistida. Un `admin` regular no puede editar, degradar ni desactivar a un `superadmin`, ni evitar bloqueos de módulo en lecturas o mutaciones. | Destino: RF-04b; verificado en emulador local (`test:modules:emulator`) |
| AC05 | F03 / actor autorizado | Con varios perfiles requeridos basta una coincidencia del docente; sin requisitos no rechazar por perfil. Sin coincidencias rechazar la asignación. | Paridad: [S01], líneas 70–87 |
| AC06 | F03 / actor autorizado | Un perfil requerido específico de la materia del grupo sustituye los requisitos generales para validar esa asignación. No exigir simultáneamente ambos conjuntos. | Paridad: [S01], líneas 70–87 |
| AC07 | F03 / admin, coordinator | Consultar y mantener carreras, materias (con `Clave` única por carrera, ej. `ISC06`, y sin `Créditos`), perfiles y relaciones dentro del permiso de cada operación; rechazar referencias inexistentes, claves duplicadas o accesos ajenos. | Destino: PRD F02–F03; T12 |
| AC08 | F04 / actor autorizado | No asignar docente inactivo ni materia del grupo inactiva; un rechazo no altera carga ni asignación anterior. | Paridad: [S01], líneas 30–38 y 62–67 |
| AC09 | F05 / admin, coordinator | Bloque y plantilla activos y compatibles con modalidad/turno; coordinador no usa bloque personalizado de otro usuario. Preservar referencias históricas a catálogos inactivos. | Paridad: [S01], líneas 41–59; destino: PRD F05 |
| AC10 | F05 / actor autorizado | Contrato destino confirmado: módulo como entero explícito `0 | 1 | 2` (`0` sin módulo; sabatino/`virtual_modular` usan `1` o `2`, demás modalidades `0`), sin convertir `0` a `null`. Los módulos `1` y `2` comparten fechas específicas predeterminadas a nivel de ciclo escolar, más una opción de fecha personalizada para casos especiales. | Paridad: [S04], [S05]; contrato T03 y fechas PD-06 confirmados |

## 2. Asignaciones, carga y concurrencia

Para AC11–AC16 usar bloques del mismo día y módulos comparables, salvo cuando el caso indique lo contrario. Una aceptación individual supone que las demás validaciones también se satisfacen.

| Caso | Función / actor | Escenario y resultado esperado | Base |
|---|---|---|---|
| AC11 | F07 / actor autorizado | Mismo docente, grupos distintos e intervalos 09:00–10:00 y 09:30–10:30: rechazar el cruce y conservar la primera asignación. | Paridad: [S01], líneas 112–125 |
| AC12 | F07 / actor autorizado | Mismo grupo y docentes distintos en intervalos solapados: rechazar; cambiar de materia no evita la exclusión del grupo. | Paridad: [S01], líneas 127–141 |
| AC13 | F07 / actor autorizado | Misma aula efectiva y distintos docentes/grupos en intervalos solapados: rechazar. Comprobar también aula heredada del grupo. | Paridad: [S01], líneas 143–158 |
| AC14 | F07 / actor autorizado | 09:00–10:00 y 10:00–11:00 no se solapan; horarios iguales en días diferentes tampoco. No rechazarlos por cruce si el resto de reglas se cumple. | Paridad: [S01], comparación estricta de extremos |
| AC15 | F07 / actor autorizado | Módulos positivos distintos `1`/`2` permiten coexistencia por horario. Si comparten fecha efectiva, intervalo solapado y un recurso, guardar con aviso sin exponer la otra asignación. Mismo módulo, o `0` frente a `1`/`2`, conserva comprobación de cruce para docente, grupo y aula. | Paridad: [S01], líneas 122, 138 y 156 |
| AC16 | F07 / actor autorizado | Dos asignaciones activas de la misma materia del grupo y bloque no pueden coexistir, aunque los docentes sean diferentes. Tras cancelar, la combinación vuelve a estar disponible. | Paridad: [S01], índice y líneas 161–169 |
| AC17 | F07 / actor autorizado | Aula explícita prevalece; si falta, usar y persistir el aula del grupo. Aplicar la misma resolución al buscar conflictos. El requisito de aula al finalizar depende de modalidad, no se generaliza aquí. | Paridad: [S01], líneas 99 y 143–174 |
| AC18 | F04, F07 / actor autorizado | Sumar horas manuales de las asignaciones activas del docente en el ciclo correspondiente; el directorio y los topes usan el ciclo activo. Sin ciclo activo, la carga operativa es cero. Llegar exactamente al máximo se permite; superarlo se rechaza. La acción pública exige horas positivas y como máximo 99. | Alcance por ciclo confirmado para el TUP; paridad del límite: [S01], líneas 89–109; [S06], líneas 10–15 y 75–80 |
| AC19 | F04, F07 / actor autorizado | Un coordinador puede cambiar el docente asignado en un grupo en borrador o revisión de su carrera, sujeto a permisos y validaciones de la asignación. La edición excluye la carga y ocupación previas del cálculo; si falla, conserva los valores anteriores sin dejar reservas nuevas. | Permiso del coordinador confirmado por el usuario; paridad: [S01]; atomicidad destino: T05/T17 |
| AC20 | F07 / actor autorizado | Cancelar cambia estado a `cancelled`, conserva historia y libera carga/ocupación activa. Crear una asignación posterior compatible debe ser posible. No sustituir cancelación por borrado. | Paridad: [S06], líneas 137–166 |
| AC21 | F04, F07 / solicitudes simultáneas autorizadas | Dos altas individualmente válidas pero incompatibles entre sí por docente, grupo, aula, combinación única o carga disponible: solo una confirma. Probar también ediciones incompatibles. En carrera cancelación/alta, el resultado debe equivaler a un orden válido, sin liberar dos veces ni dejar reservas obsoletas. Verificar asignaciones, carga y auditoría sin residuos parciales. | Destino: PRD F04/F07. Verificado en emuladores con la API real en [T17](../odd/tasks/t17-concurrencia.md); entorno remoto y validación institucional pendientes |
| AC22 | F04, F06 / coordinator | Un coordinador puede reducir horas planeadas por debajo de las horas ya asignadas en su carrera, sujeto al estado del grupo. El permiso no habilita edición de otra carrera ni omite la comprobación de horas al finalizar (AC25). | Permiso del coordinador confirmado por el usuario; excepción preservada: [S07], líneas 406–412; [S08] |

Los conflictos del validador SQL vigente tampoco se filtran por ciclo. Conservar ese comportamiento de referencia al diseñar Firestore; acotarlo a un ciclo sería una decisión de negocio nueva, no una optimización transparente.

## 3. Grupos, ciclos, cohortes e historial

| Caso | Función / actor | Escenario y resultado esperado | Base |
|---|---|---|---|
| AC23 | F06 / admin, coordinator | Contrato limpio destino: estados `draft`, `review`, `final` y `archived` (se descarta `active` heredado al iniciar con datos nuevos). Los grupos `final`/`archived` bloquean mutaciones de materias y asignaciones para ambos roles y habilitan consulta de solo lectura de sus horarios definidos para todo usuario autenticado. | Paridad: [S09], [S10]; contrato T03 confirmado |
| AC24 | F06 / coordinator | Permitir transición `draft` ↔ `review` en su ámbito; denegar cambios generales del grupo, finalizar/archivar y borrar materia reservados a administración. | Paridad: [S01], líneas 183–244 |
| AC25 | F06 / admin | Finalizar exige materias completas, sin horas faltantes o excedidas, y aula salvo `virtual_modular`. Ante incumplimiento conservar estado anterior. | Paridad: [S07], líneas 214–231 |
| AC26 | F06 / admin, coordinator | Borrado físico de grupo solo para admin; coordinador denegado. Incluso admin no borra grupo ligado a cohorte activa. En el caso permitido verificar la baja física, una sola auditoría y el historial de asignaciones consultable sin edición por administración y coordinación de la carrera. Las horas activas se liberan sin borrar asignaciones. | Paridad: [S07], líneas 418–446; [S02], política de borrado |
| AC27 | F06 / actor autorizado | Crear un grupo o mover un grupo sin historial de asignaciones requiere un ciclo activo. Los grupos con historial no se mueven entre ciclos. El estado del ciclo y su indicador `active` no pueden divergir. | Paridad: [S11] |
| AC28 | F08 / actor autorizado | Grupo inicial de cohorte exige cohorte activa y misma carrera/modalidad/turno; rechazar materias ya cursadas añadidas de nuevo. Cohorte sin grupo inicial no se inicializa por inferencia. | Paridad: [S12], [S13] |
| AC29 | F08 / actor autorizado | Corrección manual de historial solo afecta entradas sin grupo; conserva histórico vinculado, exige carrera compatible y cuatrimestre anterior, deduplica y audita altas/bajas. | Paridad: [S14] |
| AC30 | F08 / admin | Activar un ciclo deja un único ciclo activo, finaliza el anterior y conserva sus asignaciones. Los grupos generados para cohortes elegibles no heredan asignaciones docentes. Repetición, solicitudes paralelas y fallo intermedio no duplican grupo/cohorte/ciclo ni historial; comprobar creados, omitidos y pendientes. Denegar activación a no administrador. | Paridad funcional: [S12]; atomicidad/idempotencia destino: verificada en emuladores y navegador en [T19](../odd/tasks/t19-activacion-ciclos.md) |

## 4. Interfaz, reportes, auditoría e inicialización

| Caso | Función / actor | Escenario y resultado esperado | Base |
|---|---|---|---|
| AC31 | F04, F09 / admin, coordinator | Paneles y carga docente reflejan asignaciones del ciclo activo y cambios confirmados; no contar canceladas ni mostrar éxito tras rechazo del servidor. Si un docente autorizado tiene 6 horas activas en la carrera del coordinador y 4 en otra, mostrar 10 horas totales y desglosar 6 y 4 horas con el coordinador correspondiente, sin permitir consultar grupos ni asignaciones individuales ajenas. | Destino: PRD F04/F09, T20; carga total y desglose por coordinador confirmados por el usuario |
| AC32 | F09 / admin, coordinator | Consultar horarios de grupo, docente y aula dentro del ámbito autorizado para trabajo (`draft`/`review`), más página general de solo lectura con los horarios definidos (`final`/`archived`) de toda la universidad (grupo, día/horario, `Clave`, materia, docente y aula efectiva; sin `Créditos`). Estados de carga, error, vacío, temas y accesibilidad previstos en T20. | Destino: PRD F09, T20; alcance de consulta general y campo `Clave` confirmados por el usuario; verificación local en [T20](../odd/tasks/t20-horarios.md) |
| AC33 | F10 / actor autorizado | Reporte y CSV incluyen asignaciones activas, respetan filtro de grupo, ámbito y orden de referencia; conciliar filas y conteos con la vista. Mantener las diez columnas de referencia al adaptar T21. | Paridad: [S15], líneas 28–120 |
| AC34 | F10 / actor autorizado | Exportar comillas, separadores y saltos de línea sin romper celdas; neutralizar fórmulas y prefijos peligrosos según el escape de referencia. No usar datos personales reales en fixtures. | Paridad: [S16]; destino: T21 |
| AC35 | F02, F10 / sin sesión, inactivo o ámbito ajeno | Petición directa al endpoint CSV protegido debe denegarse sin revelar datos. El origen sin sesión devuelve encabezados: no usar ese resultado como prueba de denegación ni copiarlo como requisito. | Destino: PRD F02/F10; divergencia observada: [S15], [S17] |
| AC36 | F10 / actor autorizado | Consulta de datos incompletos respeta ámbito y concilia sus indicadores (`docentes`, `materias`, `grupos`, `asignaciones`) con el estado académico en `/datos-incompletos` y `/api/datos-incompletos`. | Destino: PRD F10; T21 |
| AC37 | F11 / actor autorizado | Cambios relevantes registran actor real, fecha, evento y datos anteriores/nuevos pertinentes. Asignaciones, grupos e historial no pierden auditoría por usar operaciones administrativas. Comprobar atomicidad con la mutación correspondiente. | Paridad: [S02], [S03], [S14]; destino: T11 |
| AC38 | F12 / administrador inicial autorizado | Instancia vacía usa cuentas y catálogos nuevos; bootstrap no puede repetirse para obtener privilegios. Captura y reintentos conservan referencias válidas sin duplicados; no importar datos, cuentas ni hashes del origen. | Destino: PRD F12, T22–T24 |
| AC39 | F11–F12 / responsable autorizado | Ensayar restauración/reversión en estado aislado y comprobar recuperación de relaciones y acceso conforme a la línea base $0: respaldo exportado diario en semanas pico y semanal el resto del ciclo (RPO objetivo ≤ 24 h; recuperación manual objetivo el mismo día hábil). No usar producción como ensayo. | Destino: PRD F11/F12, T02/T28; línea base confirmada |
| AC40 | Transversal / 6 usuarios simultáneos habituales, picos poco frecuentes de 10–20, unos 30 usuarios totales y 1 000–1 300 grupos activos por ciclo | Medir carga de consultas y mutaciones de recorridos representativos, p95 y operaciones de cada servicio con datos sintéticos del orden de volumen estimado y una ventana de trabajo concentrado de aproximadamente una semana por período de mayor actividad, validando en Chrome/Edge de escritorio (prioritario) y Chrome/Safari móvil. No convertir las estimaciones en lecturas mensuales ni afirmar costo $0 sin medición y cuotas verificadas. | Estimación y navegadores confirmados; PRD §3–4, T02/T26 |

## Matriz de permisos por operación y rol (T01/T03 confirmada)

| Dominio / operación | Administrador (`admin`) | Coordinador (`coordinator`) |
|---|---|---|
| Usuarios, roles, coordinadores y vínculos (`coordinatorCareers`, `coordinatorTeachers`) | Lectura y administración completa | Sin acceso de gestión; consulta únicamente su propio perfil/ámbito |
| Carreras, ciclos escolares (incluida activación), aulas, plantillas, perfiles docentes y requisitos generales | Lectura y administración completa | Lectura de catálogos de su ámbito; bloques personalizados propios |
| Docentes (`max_hours`, `teacher_available_profiles` y datos generales) | Lectura y administración completa | Lectura del tope y la carga en su ámbito; edita solo perfiles disponibles de docentes vinculados. Los cambios de `max_hours` son exclusivos de Administración |
| Cohortes e historial manual | Alta, consulta, corrección manual sin grupo, completar y archivar | Alta y consulta en carreras autorizadas; no completa ni archiva cohortes |
| Grupos (`draft` / `review`) y materias del grupo | Alta, edición general, transición de estado, borrar materia, `required_profile_code`, finalizar, archivar y borrado físico (salvo cohorte activa, AC26) | Alta y consulta en carreras autorizadas; transición `draft` ↔ `review`; reduce/ajusta horas planeadas incluso bajo asignadas (AC22); sin edición general ni borrado |
| Grupos definidos (`final` / `archived`) | Solo lectura en materias y asignaciones; visible en horario general de toda la universidad | Solo lectura en materias y asignaciones; visible para todo usuario autenticado en el horario general por día/grupo |
| Asignaciones (alta, edición, cancelación en grupo abierto) | Permitido respetando invariantes | Permitido en carreras y docentes vinculados de su ámbito (AC19–AC20) |
| Auditoría y reportes/CSV | Lectura completa dentro de política de auditoría | Reportes/CSV restringidos a su ámbito autorizado; sin lectura global de auditoría |

## Decisiones y evidencia pendientes

- **T01–T03 y T05 cerrados en definición y vertical técnica:** matriz por operación/rol, contratos limpios (`draft|review|final|archived`, módulos `0|1|2` con fechas específicas por ciclo más opción de fecha especial, y materias con `Clave` única por carrera sin `Créditos`), vista general de horarios definidos (`final`/`archived`), navegadores objetivo, línea base de respaldo $0 y prototipo T05 en emulador (38 pruebas). La ejecución de AC01–AC40 sobre la aplicación real comienza en T06–T26.
- **Pendientes diferidos a tareas posteriores:** validación de hosting, cuotas y alertas en T27 (PD-11); ensayo real de respaldo/restauración en T28; y aprobación formal de salida por responsables antes de T29.

## Fuentes verificadas estáticamente

Los enlaces a `/Migracion` son referencias locales ignoradas por Git; pueden faltar en otros clones. Esta matriz no publica el paquete ni convierte su presencia en evidencia de ejecución.

[S01]: ../Migracion/referencia/base-de-datos/migrations/202607211400_integrity_and_atomicity_hardening.sql
[S02]: ../Migracion/referencia/base-de-datos/migrations/202606050001_initial_schema.sql
[S03]: ../Migracion/referencia/base-de-datos/migrations/202607211300_security_and_consistency_hardening.sql
[S04]: ../Migracion/referencia/base-de-datos/migrations/202606130003_modular_saturday_modules.sql
[S05]: ../Migracion/referencia/base-de-datos/migrations/202607231100_restore_saturday_modules.sql
[S06]: ../Migracion/referencia/codigo/app/(dashboard)/actions/asignaciones.ts
[S07]: ../Migracion/referencia/codigo/app/(dashboard)/actions/grupos.ts
[S08]: ../Migracion/referencia/documentacion/AUDIT_DECISIONS.md
[S09]: ../Migracion/referencia/base-de-datos/migrations/202607101220_block_closed_group_mutations.sql
[S10]: ../Migracion/referencia/codigo/app/(dashboard)/actions/group-guards.ts
[S11]: ../Migracion/referencia/base-de-datos/migrations/202607101210_sync_academic_cycle_status.sql
[S12]: ../Migracion/referencia/base-de-datos/migrations/202607211200_automate_cohort_cycle_groups.sql
[S13]: ../Migracion/referencia/base-de-datos/migrations/202607231110_harden_cohort_completed_subjects.sql
[S14]: ../Migracion/referencia/base-de-datos/migrations/202607231120_manage_cohort_manual_history.sql
[S15]: ../Migracion/referencia/codigo/lib/supabase/reports.ts
[S16]: ../Migracion/referencia/codigo/lib/csv.ts
[S17]: ../Migracion/referencia/codigo/app/api/reportes/csv/route.ts

## Verificación de esta preparación

Revisión documental de cobertura F01–F12, identificadores, fuentes locales, tablas y coherencia de estados. No se ejecutaron pruebas de aplicación: no existe runner destino en la raíz. No hubo instalación, acceso remoto ni despliegue. La cifra de usuarios y los hallazgos estáticos no aprueban rendimiento, seguridad ni gratuidad.
