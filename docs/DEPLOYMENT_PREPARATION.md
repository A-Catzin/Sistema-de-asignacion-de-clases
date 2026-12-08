# T27 — Diagnóstico de despliegue y observabilidad

**Estado:** la demo está desplegada en un backend de Firebase App Hosting de prueba (`test-e42bd`), con el administrador inicial creado y `BOOTSTRAP_ADMIN_TOKEN` retirado (2026-12-07). Desde el 2026-12-08 publica los reportes por ciclo y la auditoría con límite (`c59e935`), tiene los tres índices de `auditEvents` habilitados y el monitoreo configurado en la consola: uptime check, alertas de errores y 5xx, y presupuesto. Siguen pendientes la región, el IAM y las credenciales del proyecto institucional, por lo que T27 continúa en curso.

**Para desplegar en un proyecto nuevo**, por ejemplo el institucional, seguir la [guía de despliegue](DEPLOY_GUIDE.md).

## Configuración del backend de App Hosting

Las variables se definen en la consola, en **App Hosting → backend → Configuración → Entorno**. La consola tiene prioridad sobre `apphosting.yaml`, y el repositorio no incluye ese archivo.

| Variable | Tipo | Uso |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID`, `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_APP_ID` | Variable | Configuración pública del SDK web. |
| `FIREBASE_PROJECT_ID` | Variable | Proyecto para Firebase Admin en el servidor. |
| `APP_ORIGIN` | Variable | URL pública exacta del sitio, sin ruta. Obligatoria: App Hosting reenvía las solicitudes al dominio interno de Cloud Run, y sin ella la validación de origen rechaza todas las acciones con `origin-mismatch` (HTTP 403). Acepta varias URL separadas por comas; ignora comodines. |
| `BOOTSTRAP_ADMIN_TOKEN` | **Secreto** (Cloud Secret Manager) | Solo durante la creación del administrador inicial. Debe agregarse con el tipo **Secreto**: como variable, su valor queda visible para los miembros del proyecto. Retirarla después del bootstrap. Véase [INITIAL_DATA](INITIAL_DATA.md). |

Requisitos en Firebase Authentication: proveedor **Google** habilitado y el dominio público del backend en **Dominios autorizados**. El inicio de sesión con Google usa una ventana emergente y falla con dominios no autorizados.

### Despliegue

- Los despliegues automáticos desde `main` están desactivados. Cada versión se publica con un rollout manual desde la consola o con `firebase apphosting:rollouts:create <backend> --git-commit <sha>`.
- Guardar variables en la consola lanza su propio build. Mientras ese build está en curso, un rollout nuevo falla con `HTTP 409, unable to queue the operation`; esperar a que termine y reintentar. La advertencia `rollout-... already exists` de la consola no impide guardar la variable.
- El secreto se resuelve a su última versión al compilar. Si cambia su valor, hace falta un rollout nuevo.

### Comprobaciones tras desplegar

- `/login` muestra **Entrar con Google** y no muestra campos de contraseña. **Configurar primer administrador** solo aparece mientras `BOOTSTRAP_ADMIN_TOKEN` tiene al menos 16 caracteres.
- Un `POST /api/admin/bootstrap` sin código, con `Origin` igual al dominio público y `X-Requested-With: XMLHttpRequest`, debe responder `403` con `invalid-bootstrap-token` (o `bootstrap-disabled` tras retirar el secreto). Si responde `origin-mismatch`, falta o es incorrecta `APP_ORIGIN`.

## Firebase: servicio de ejecución por validar

La aplicación necesita un servidor Node.js: la [sesión](../src/lib/auth/server-session.ts) se verifica en servidor y accede a datos mediante [Firebase Admin](../src/infrastructure/firebase/admin.ts). Firebase Hosting estático, por sí solo, no ejecuta estas rutas. [Limitaciones de la exportación estática de Next.js](https://nextjs.org/docs/app/guides/static-exports).

**Firebase App Hosting** es el candidato para ejecutar Next.js dentro de Firebase. Requiere Blaze y utiliza compilaciones, imágenes, ejecución y otros servicios con cuotas propias. El objetivo de **$0 sin cargos autorizados** sigue vigente: las franquicias no garantizan el costo total y la confirmación de Firebase no autoriza activar la facturación. [Firebase App Hosting](https://firebase.google.com/docs/app-hosting) · [Costos de App Hosting](https://firebase.google.com/docs/app-hosting/costs).

## Evidencia necesaria antes de elegir o desplegar

- **Costo:** documentar servidor, Firestore, Auth, compilaciones, almacenamiento de imágenes, tráfico y logs. El [modelo T26](LOAD_AND_COST_VALIDATION.md) estima margen estrecho de lecturas en picos; verificar cuotas por servicio y qué sucede cuando se agotan. Las alertas de presupuesto por sí solas no impiden consumo. [Presupuestos de Cloud Billing](https://cloud.google.com/billing/docs/how-to/budgets).
- **Región, IAM y secretos:** confirmar ubicación del backend y de los datos, dueño del proyecto y separación entre identidades de despliegue y ejecución. Usar permisos mínimos y preferir identidad administrada donde sea viable; no agregar credenciales al repositorio ni copiar la configuración de emuladores a un entorno real.
- **Índices:** revisión del 2026-12-08. Casi todas las consultas de `src/` usan filtros de igualdad o `in` (Firestore las resuelve combinando índices de un campo) u ordenan por ID de documento ascendente. La excepción es la auditoría filtrada (`/api/admin/audit?entityType=…&entityId=…`), que ordena por `occurredAtIso` y limita en Firestore para leer como máximo el límite pedido. Usa los tres índices compuestos de `auditEvents` declarados en [el manifiesto](../firestore.indexes.json). En `test-e42bd` están habilitados desde el 2026-12-08. Los logs de App Hosting del 7 al 8 de diciembre no muestran errores `requires an index` (`FAILED_PRECONDITION`), pero cubren navegación, no la activación o el avance de ciclos ni escrituras.
  - **Orden de despliegue:** primero `firebase deploy --only firestore:indexes --project <proyecto>` y esperar a que los índices queden en estado `READY`; después el rollout del código. Al revés, la auditoría filtrada falla con `FAILED_PRECONDITION` hasta que terminen de construirse.
  - El emulador no exige índices. `tests/unit/observability.test.ts` comprueba que el manifiesto cubra la consulta de auditoría. Una consulta nueva que combine filtro y `orderBy` sobre otro campo, o un rango, requiere declarar su índice antes de desplegar. [Diferencias del emulador de Firestore](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production).
- **Observabilidad:**
  - `GET /api/health` (vida): responde `200` mientras el proceso atiende. No consulta Firebase.
  - `GET /api/health/ready` (disponibilidad): lee como máximo un documento de Firestore y llama a Firebase Auth, con 3 s de límite por comprobación. Responde `200` con `{"status":"ready"}` o `503` con `{"status":"not-ready"}` e indica qué comprobación falló, sin el detalle del error. El resultado se reutiliza 30 s para que las consultas repetidas no multipliquen lecturas.
  - Errores del servidor: [`src/instrumentation.ts`](../src/instrumentation.ts) registra cada error capturado por Next.js como una línea JSON con `severity: "ERROR"`, `event: "request-error"`, método, ruta sin parámetros y `digest`. Las fallas de disponibilidad se registran con `event: "readiness-check-failed"`. Los mensajes ocultan correos y tokens; no se registran encabezados, cookies ni parámetros de consulta.
  - Configurado en la consola de `test-e42bd` el 2026-12-08 (pasos en la [guía de despliegue](DEPLOY_GUIDE.md#9-monitoreo-y-presupuesto)): en Cloud Monitoring, una comprobación de tiempo de actividad a `/api/health/ready` cada 5 minutos o más; una alerta basada en logs para `jsonPayload.event="request-error"`; una alerta de respuestas 5xx del servicio de Cloud Run `tup-asignacion-clases`, y un presupuesto de Cloud Billing con aviso al responsable. El presupuesto avisa, pero no detiene el consumo. Entre las 18:22 y las 21:36 UTC de ese día, los logs muestran 30 consultas del uptime check con `200` y ningún `request-error`.
- **Autorización:** confirmar destino, operación y cuenta expresamente antes de crear, inspeccionar o configurar recursos remotos. La [UAT](UAT_CHECKLIST.md), la recuperación de T28 y la aprobación de T29 mantienen sus propios criterios. La revisión de privacidad queda pendiente y bloquea el uso de registros reales, no la demo sintética.

**Siguiente paso:** validar el costo de App Hosting frente al objetivo de $0 y preparar las consultas, los índices y las comprobaciones de observabilidad. Si el costo no cumple la restricción, informar la limitación antes de ampliar el uso.
