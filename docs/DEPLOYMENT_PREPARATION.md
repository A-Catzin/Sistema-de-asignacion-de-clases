# T27 — Diagnóstico de despliegue y observabilidad

**Estado:** la demo está desplegada en un backend de Firebase App Hosting de prueba, con despliegue autorizado por el solicitante administrador inicial creado y `BOOTSTRAP_ADMIN_TOKEN` retirado (2026-12-07). La versión publicada incluye la carga docente y los cruces por ciclo activo. El costo de operación, los índices y la observabilidad siguen sin validar, por lo que T27 continúa en curso. La demo con emuladores y datos ficticios sigue disponible.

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
- **Índices:** [el manifiesto actual](../firestore.indexes.json) está conectado mediante [firebase.json](../firebase.json), pero no declara índices compuestos. Revisar las consultas y confirmar contra un entorno aislado autorizado si requieren índices; la suite de emulador no acredita ese comportamiento. [Diferencias del emulador de Firestore](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production).
- **Observabilidad:** el [endpoint actual](../src/app/api/health/route.ts) devuelve estado de emuladores y no acredita disponibilidad de Auth o Firestore en producción. Definir comprobación de proceso y verificación funcional separadas; vigilar errores 5xx, latencia y consumo por servicio, con alertas y responsable designado. Evitar datos personales, cookies y tokens en logs.
- **Autorización:** confirmar destino, operación y cuenta expresamente antes de crear, inspeccionar o configurar recursos remotos. La [UAT](UAT_CHECKLIST.md), la recuperación de T28 y la aprobación de T29 mantienen sus propios criterios. La revisión de privacidad queda pendiente y bloquea el uso de registros reales, no la demo sintética.

**Siguiente paso:** validar el costo de App Hosting frente al objetivo de $0 y preparar las consultas, los índices y las comprobaciones de observabilidad. Si el costo no cumple la restricción, informar la limitación antes de ampliar el uso.
