# Entorno local reproducible (T06 / D1)

Este documento describe cómo instalar y arrancar en local la aplicación base (Next.js/TypeScript) junto con los emuladores de Firebase Auth y Cloud Firestore, sin credenciales remotas ni datos institucionales.

## Requisitos previos

- **Node.js 22.x** (verificado con `v22.23.2`) y **npm 10.x**
- **Java 21** (requerido por los emuladores de Firebase)
- **Firebase CLI** (`firebase --version`, verificado con `15.24.0`)

Si aún no se descargó el emulador local de Firestore:

```sh
firebase setup:emulators:firestore
```

## Configuración inicial

1. Instalar dependencias desde la raíz del repositorio:

   ```sh
   npm ci
   ```

2. Copiar la [plantilla para emuladores](../.env.emulator.example) si aún no existe `.env.local`:

   ```sh
   test -f .env.local || cp .env.emulator.example .env.local
   ```

   Si el archivo ya existe, verificar que apunte a los emuladores antes de iniciar. Git ignora `.env.local`; no guardar secretos en la plantilla.

   Estas variables apuntan al proyecto sintético `demo-sistema-asignacion` y a direcciones loopback (`127.0.0.1:9099` para Auth y `127.0.0.1:8080` para Firestore).

## Arranque de D1 (primera demo local)

En dos terminales desde la raíz:

1. **Terminal 1 — Emuladores Firebase (Auth + Firestore + UI):**

   ```sh
   npm run emulators:start
   ```

   Puertos locales configurados en [firebase.json](../firebase.json):
   - Auth Emulator: `127.0.0.1:9099`
   - Firestore Emulator: `127.0.0.1:8080`
   - Emulator UI: `http://127.0.0.1:4000`

2. **Terminal 2 — Aplicación Next.js:**

   ```sh
   npm run dev
   ```

   Abrir:
   - `http://127.0.0.1:3000` — redirige a `/login` sin sesión y a `/dashboard` con sesión.
   - `http://127.0.0.1:3000/api/health` — estado del proceso y de los emuladores en JSON; `/api/health/ready` comprueba Firestore y Auth y responde `503` si alguno falla.
   - `http://127.0.0.1:3000/login` — inicio de sesión con Firebase Auth (emulador) y emisión de cookie `__session` en `/api/auth/session`. Muestra **Entrar con Google** y, solo con el emulador de Auth configurado, el formulario de contraseña para las cuentas sintéticas. Fuera del emulador el acceso es únicamente con Google.
   - `http://127.0.0.1:3000/dashboard` — panel protegido por sesión verificada en servidor.
   - `http://127.0.0.1:3000/carreras` — oferta académica (perfiles docentes, carreras y materias por ámbito).
   - `http://127.0.0.1:3000/docentes` — docentes, perfiles disponibles, coordinador responsable, tope de horas y carga activa desglosada.
   - `http://127.0.0.1:3000/aulas` — aulas, plantillas horarias por modalidad/turno y bloques base o personalizados con módulos `0|1|2`.
   - `http://127.0.0.1:3000/grupos` — planificación de grupos, materias e historial de bajas por carrera.
   - `http://127.0.0.1:3000/reportes` — reportes de asignaciones activas con filtro por grupo y exportación CSV de 10 columnas.
   - `http://127.0.0.1:3000/datos-incompletos` — auditoría de datos incompletos por ámbito (`docentes`, `materias`, `grupos`, `asignaciones`).
   - `http://127.0.0.1:3000/admin` — aprovisionamiento administrativo, control de cuentas (`admin` / `superadmin`) y control de acceso a módulos por rol y por usuario (`superadmin` únicamente; auditoría en `/api/admin/audit`).

   Con `npm run seed:emulator` se crean cuentas sintéticas locales (`DemoLocal123!`):
   - `superadmin@demo.local` (`superadmin`)
   - `admin@demo.local` (`admin`)
   - `coord.isc@demo.local` y `coord.der@demo.local` (`coordinator`)

## Comandos de calidad y pruebas

```sh
npm run typecheck                  # tsc --noEmit
npm run lint                       # eslint .
npm test                           # pruebas unitarias con Vitest (tests/unit/)
npm run build                      # compilación de producción Next.js
npm run test:auth:emulator         # integración Auth/Sesión/CSRF contra emuladores y servidor activo
npm run test:provisioning:emulator # integración aprovisionamiento admin, ámbito y RBAC contra emuladores
npm run test:academic:emulator     # integración oferta académica, requisitos, ámbito y auditoría contra emuladores
npm run test:teachers:emulator     # integración docentes, perfiles, tope de horas, desglose AC31 y auditoría contra emuladores
npm run test:schedules:emulator    # integración aulas, plantillas, bloques base/personalizados, módulos 0|1|2 y auditoría contra emuladores
npm run test:reports:emulator      # integración reportes, CSV 10 columnas, denegación 401/403 e indicadores de datos incompletos
npm run test:bootstrap:emulator    # integración bootstrap único de administrador inicial, carrera concurrente y alta limpia de coordinador
npm run test:init:emulator         # integración inicialización limpia e idempotencia sin duplicados (T24)
npm run test:modules:emulator      # integración jerarquía superadmin, bloqueo de módulos por rol, excepción por usuario y auditoría
npm run test:planning:emulator     # integración T15–T20 (planeación, asignaciones, concurrencia, cohortes, ciclos y horarios)
npm run test:integration:emulator  # ejecuta los 12 pasos HTTP de integración con reinicio aislado de emuladores
npm run test:e2e:emulator          # ejecuta las 3 suites E2E en Chromium (escritorio/móvil y accesibilidad) con reinicio aislado de emuladores
npm run test:a11y:emulator         # auditoría automatizada WCAG 2.2 AA, teclado, fallback tipográfico K10 y vista móvil en las 11 rutas (T26)
npm run test:load:emulator         # benchmark sintético AC40 (1 100 grupos, 5 500 asignaciones, 30 usuarios, 6 y 15 concurrentes) (T26)
npm run test:quality:emulator      # compila con variables de emulador y ejecuta los 15 pasos (12 HTTP + 3 E2E) de extremo a extremo
npm run seed:emulator              # carga datos sintéticos locales en emuladores loopback (nunca producción; usar --reset para reiniciar)
```

Para las pruebas aisladas del prototipo de integridad/ciclos (`prototypes/assignment-integrity/`), consultar [README del prototipo](../prototypes/assignment-integrity/README.md).

## Probar la planificación académica (T15)

1. Iniciar sesión con una cuenta de prueba activa y abrir **Panel → Planificación de grupos** (`/grupos`).
2. Con una carrera y materias activas de **Oferta académica**, administración puede crear el primer ciclo activo en **Ciclos escolares** e indicar fechas de módulos. Seleccionar la carrera en el directorio y pulsar **Filtrar grupos**.
3. Crear un grupo. En su ficha, seleccionar una materia de esa carrera, indicar horas semanales y pulsar **Agregar materia**. Recargar para verificar la persistencia. Un coordinador puede ajustar las horas en su carrera; retirar la materia es exclusivo de administración y requiere que no tenga asignaciones activas.
4. En la ficha, abre **Asignaciones → Nueva asignación**. Selecciona materia, docente, bloque y horas; el aula del grupo se usa por defecto. En **Editar asignación** puedes cambiar esos datos en un grupo abierto. **Cancelar asignación** libera la carga y conserva el registro.
5. Si los módulos 1 y 2 coinciden en una fecha y horario con un recurso compartido, se guarda y se muestra un aviso en el formulario. Los cruces bloqueantes se muestran como errores y no se guardan.
6. Envía el grupo a revisión. El cierre rechazará un grupo incompleto. El historial de un grupo eliminado se abre desde el mismo directorio.

### API

`POST /api/planning` permite crear ciclos y grupos (`create-cycle`, `create-group`) y cambiar estados (`transition-group`) con sesión y validación de origen. `GET /api/planning?groupId=<id>` devuelve el registro de planificación y sus materias solo dentro del ámbito autorizado; no es el horario general. El administrador puede crear el primer ciclo activo; el avance de cohortes sigue en T19. El cierre solo se confirma como administrador y evalúa las horas activas y el aula en la misma transacción que registra la auditoría.

Operaciones de edición en `POST /api/planning` (grupo en borrador o revisión):

| Acción | Campos | Permiso |
|---|---|---|
| `update-group` | `groupId` y `changes` con nombre (`name`), cuatrimestre (`quarter`), modalidad/turno (`modality`, `shift`), aula (`classroomId`, admite `null`) o ciclo (`cycleId`). El nuevo ciclo debe estar activo. | Administración |
| `adjust-subject-hours` | `groupId`, `subjectId` (materia de catálogo), `plannedHoursHundredths` (150 = 1.5 h). Reducir horas no cancela asignaciones; si queda exceso, el cierre se bloquea. | Administración o coordinación de la carrera |
| `set-subject-profile` | `groupId`, `subjectId`, `requiredProfileCode` (perfil activo o `null` para quitar la excepción). | Administración |

Para incorporar una materia a un grupo abierto, enviar `add-group-subject` con `groupId`, `subjectId` y `plannedHoursHundredths`; puede hacerlo administración o la coordinación de esa carrera. Para retirarla, administración envía `remove-group-subject` con ambos identificadores. La baja es lógica y conserva los registros cancelados.

**Baja e historial (AC26):** administración puede enviar `{"action":"delete-group","groupId":"<id>"}` a `POST /api/planning`. La operación elimina el grupo, inactiva sus materias, cancela las asignaciones activas y registra una auditoría. No borra asignaciones. Una cohorte activa o un vínculo que no se pueda verificar impiden toda la operación.

`GET /api/planning/history/<id>` muestra a administración y a los coordinadores de la carrera el nombre del grupo, su fecha de baja y las asignaciones tal como estaban antes de la baja (docente, clave de materia, horas y estado). Un estado histórico `active` **no** cuenta como carga actual. No hay operación de escritura en esta ruta. Los grupos que exceden el presupuesto de 500 escrituras por baja se rechazan sin cambios.

Con emuladores dedicados y la aplicación local en el puerto 3100 (`./node_modules/.bin/next dev --hostname 127.0.0.1 --port 3100`), ejecutar `node tests/integration/planning-persistence.integration.ts`. La prueba crea datos sintéticos y supone que no hay ciclos activos al inicio. La prueba de navegador `node --test tests/browser/planning.smoke.mjs` usa el mismo servidor, Chromium y Playwright instalados localmente; si son externos, indicar `PLAYWRIGHT_MODULE` (ruta al paquete) y `CHROMIUM_PATH` (ejecutable). Ejecutar primero la integración HTTP y luego la de navegador en emuladores desechables: ambas crean datos ficticios; el recorrido de navegador puede crear un ciclo activo.

**Asignaciones (T16, API local):** con los mismos emuladores y el servidor del puerto 3100, ejecuta `node --test --test-name-pattern=T16 tests/integration/planning-persistence.integration.ts`. Usa datos sintéticos nuevos; no necesita que el catálogo esté vacío. Comprueba alta, edición y cancelación por HTTP, auditoría, rechazo de cruces y permisos del coordinador. La prueba de navegador comprueba que el aviso se ve y que se puede editar y cancelar desde la ficha.


**Concurrencia (T17):** en emuladores dedicados y con la app en el puerto 3100, ejecutar `node --test --test-name-pattern=T17 tests/integration/planning-persistence.integration.ts`. Comprueba exclusión por docente, grupo, aula y carga, carreras entre ediciones y cancelaciones, registro de eventos y lotes de 6 y 20 altas independientes. Los milisegundos impresos incluyen el tiempo de HTTP y emulación y no son una medición de capacidad o costo en Firebase.

### Cohortes (T18)

En **Panel → Cohortes e historial**, selecciona una carrera y crea una cohorte. Registra materias de cuatrimestres anteriores en el historial manual. Con un ciclo activo, crea explícitamente el grupo inicial desde la ficha; el formulario abre la planificación de ese grupo. El sistema excluye las materias cursadas de las opciones para agregar.

La API de `/api/cohorts` permite crear y consultar una cohorte en una carrera del ámbito del usuario. La creación no genera un grupo. Para crear el grupo inicial, pasa `cohortGroupId` de forma explícita en `POST /api/planning` con `action: "create-group"`. Debe coincidir con la carrera, modalidad y turno de la cohorte activa. Solo una solicitud puede establecer el vínculo; no se permite volver a agregar una materia del historial. La acción `replace-manual-history` reemplaza el conjunto de materias manuales y conserva toda entrada ligada a un grupo; los cambios se auditan en la misma transacción. Solo administración puede completar o archivar.

Con emuladores y la app en el puerto 3100, ejecutar `node --test --test-name-pattern=T18 tests/integration/planning-persistence.integration.ts`. Usa datos sintéticos y verifica los límites de carrera y cuatrimestre, la preservación de registros vinculados y el reemplazo concurrente.

### Activación y avance (T19)

En **Planificación de grupos → Ciclos escolares**, administración puede crear un borrador, pulsar **Activar ciclo** y confirmar el cierre del anterior. Después pulsa **Reanudar avance**: en el recorrido inicial se procesan hasta diez cohortes por clic. Si se interrumpe o se recarga la página, vuelve a abrir el panel y reanuda; los resultados confirmados no se repiten.

Si el recorrido inicial detectó pendientes, revisa el motivo de cada reintento y corrige sus datos. Después se reintenta una cohorte por clic. El resumen distingue grupos creados, cohortes completadas, omitidas, sin grupo inicial y pendientes por corregir. Coordinación puede consultar los ciclos, pero no activarlos ni avanzar una cohorte.

En emuladores desechables recién iniciados, ejecuta `node --test --test-name-pattern=T19 tests/integration/planning-persistence.integration.ts`. Este recorrido modifica el ciclo activo y requiere datos iniciales limpios; ejecútalo por separado de las pruebas de planificación T15–T18. Con app y emuladores aislados se pueden indicar `PLANNING_APP_HOST`, `FIREBASE_AUTH_EMULATOR_HOST` y `FIRESTORE_EMULATOR_HOST` (solo loopback).

En la API, administración activa con `POST /api/cycle-activation` y procesa un paso con `POST /api/cycle-activation/advance`, ambos con `{ "cycleId": "…" }`. Repite el segundo para seguir donde quedó. Si termina el recorrido inicial con pendientes, corrige la causa indicada para la cohorte y vuelve a reanudar el mismo ciclo. El estado `completed` indica que no quedan pendientes bloqueantes.

### Horarios definidos (T20, API local)

Con sesión activa, `GET /api/schedules/defined` lista hasta 25 grupos finalizados o archivados por respuesta. Envía el `nextCursor` como `cursor` para continuar. Con `groupId` devuelve el horario de ese grupo; `day` es opcional (1 para lunes, 6 para sábado). Los grupos de trabajo y los grupos eliminados no se devuelven. La ruta no acepta mutaciones y no sustituye los permisos de la ficha de planificación.

En emuladores desechables ejecuta `node --test --test-name-pattern=T20 tests/integration/planning-persistence.integration.ts` con la app local. En **Panel → Horarios**, selecciona **Horarios definidos** para consultar grupos de toda la universidad o **Horarios de trabajo** para filtrar por carrera y recurso. Usa **Día** para limitar la agenda. El botón **Modo oscuro** guarda tu preferencia para esa pantalla.

**Horarios de trabajo:** `GET /api/schedules/work?careerId=…&kind=group|teacher|classroom&resourceId=…` consulta asignaciones activas de grupos en borrador o revisión de una carrera autorizada. Acepta `day` (1–6). Para consultar por docente, este debe estar vinculado al coordinador. Compartir un aula o un docente no concede acceso a otra carrera. El panel de carga docente conserva los totales y el desglose por coordinador sin incluir las fichas de otros grupos.
