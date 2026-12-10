# Guía de Despliegue en Proyecto Institucional — Sistema de Asignación de Clases

Secuencia operativa para montar el **Sistema de Asignación de Clases del Tecnológico Universitario Playacar (TUP)** desde cero en un proyecto nuevo de Firebase, al pasar del entorno de demostración a las cuentas institucionales. Siga los pasos en orden: varios dependen del anterior.

> **Datos reales:** la revisión de privacidad institucional sigue pendiente (`docs/PRIVACY_DRAFTS.md`). Hasta contar con su aprobación formal, el proyecto solo debe operarse con datos de prueba.

## 1. Decisiones previas antes de comenzar

\anchos{4.2|11.39}
| Decisión | Por qué importa |
|---|---|
| **Cuenta dueña del proyecto** | Debe ser una cuenta institucional, no personal. Agregar al menos un segundo propietario para no depender de una sola persona. |
| **Cuenta de facturación** | Firebase App Hosting requiere el plan **Blaze**. Definir qué cuenta de facturación institucional se vincula y quién recibe los avisos de presupuesto. |
| **Región** | La ubicación de Cloud Firestore **no se puede cambiar después de crear la base**. Elegir una sola región (por ejemplo `us-east4`) para Firestore y App Hosting. |
| **Repositorio de GitHub** | App Hosting compila desde GitHub. Transferir o mantener el repositorio en una organización institucional antes de conectarlo. |
| **Dominio** | El dominio por defecto es `https://<backend>--<proyecto>.<región>.hosted.app`. Si se usa dominio propio, repetirlo en `APP_ORIGIN` y en dominios autorizados de Auth. |
| **Responsable de alertas** | Persona o lista de correo institucional que recibirá alertas de caída, errores del servidor y presupuesto. |

## 2. Crear el proyecto en Firebase

1. Ingresar a la consola de Firebase (`https://console.firebase.google.com`) con la cuenta institucional y crear el proyecto nuevo.
2. Cambiar el proyecto al plan **Blaze** y vincular la cuenta de facturación institucional.
3. Configurar de inmediato el presupuesto con alertas (Sección 9.5), antes de desplegar servicios.
4. En **Configuración del proyecto → Tus apps**, registrar una **app web** y conservar sus valores `NEXT_PUBLIC_FIREBASE_*` para el paso 5.

## 3. Cloud Firestore: base, reglas e índices

1. En **Firestore Database → Crear base de datos**, crear la base `(default)` en **modo de producción** y en la región elegida.
2. Desde la raíz del repositorio local, registrar el alias del proyecto nuevo con `firebase use --add` (por ejemplo con el alias `prod`).
3. Desplegar reglas de seguridad e índices compuestos antes de publicar código: `firebase deploy --only firestore:rules,firestore:indexes --project prod`.
4. Confirmar en **Firestore → Índices** que los índices compuestos de `auditEvents` aparezcan como **Habilitado** (`READY`). Con la base vacía tardan unos minutos.

Las reglas niegan todo acceso directo desde el navegador: la aplicación accede a Firestore únicamente desde el servidor con Firebase Admin SDK.

## 4. Firebase Authentication (acceso con Google)

1. Ir a **Authentication → Método de inicio de sesión → Google** y habilitar el proveedor.
2. Ir a **Authentication → Configuración → Dominios autorizados** y agregar el dominio público del backend de App Hosting (y el dominio propio, si aplica). Sin esto, el acceso con Google fallará.
3. Opcional (si el proyecto pertenece a Google Workspace del TUP): en Google Cloud, **APIs y servicios → Pantalla de consentimiento de OAuth**, seleccionar tipo **Interno** para restringir el inicio de sesión a cuentas institucionales. Además, la aplicación solo permite el ingreso a cuentas aprobadas por Administración.

\pagebreak

## 5. Firebase App Hosting y variables de entorno

1. En **App Hosting → Crear backend**, elegir la misma región que Firestore, conectar el repositorio de GitHub, directorio raíz `/` y rama `main`.
2. Desactivar los **despliegues automáticos** para publicar únicamente versiones verificadas mediante rollout manual.
3. En **Backend → Configuración → Entorno**, definir las seis variables obligatorias:

\anchos{6.8|2.1|6.69}
| Variable | Tipo | Valor |
|---|---|---|
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Variable | ID del proyecto Firebase |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Variable | Clave de la app web (Sección 2.4) |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Variable | `<proyecto>.firebaseapp.com` |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Variable | ID de la app web (Sección 2.4) |
| `FIREBASE_PROJECT_ID` | Variable | ID del proyecto Firebase |
| `APP_ORIGIN` | Variable | URL pública exacta, sin ruta (varias separadas por comas) |

`APP_ORIGIN` es obligatoria: sin ella, todas las acciones responden `403 origin-mismatch`. No copiar ninguna variable de emuladores (`*_EMULATOR_HOST`, `NEXT_PUBLIC_USE_FIREBASE_EMULATORS`) al entorno real.

4. Esperar a que termine el build automático tras guardar variables antes de lanzar otro rollout (de lo contrario responderá `HTTP 409`).

## 6. Configurar el primer superadministrador

1. Agregar `BOOTSTRAP_ADMIN_TOKEN` como **Secreto** (nunca como variable visible) con al menos 16 caracteres aleatorios.
2. Publicar un rollout (Sección 7) para que el secreto esté disponible en ejecución.
3. Abrir `/login`, elegir **Configurar primer administrador**, escribir el código e iniciar sesión con la cuenta institucional de Google que será superadministradora.
4. **Retirar el secreto `BOOTSTRAP_ADMIN_TOKEN`** inmediatamente y lanzar un nuevo rollout. Aunque el bootstrap solo se ejecuta una vez, el secreto no debe permanecer expuesto.

## 7. Publicar una versión (Rollout manual)

Desde la consola local con Firebase CLI:

`firebase apphosting:rollouts:create <backend> --git-commit <sha> --project prod`

También puede ejecutarse desde **App Hosting → Backend → Crear lanzamiento**.

> **Orden obligatorio con índices:** si una versión agrega o cambia índices en `firestore.indexes.json`, desplegar primero los índices, esperar a que estén **Habilitados** y después lanzar el rollout.

## 8. Comprobaciones posteriores al despliegue

Con `U = https://<dominio-público>`, validar cada punto antes de abrir el acceso a coordinadores:

\anchos{6.2|9.39}
| Comprobación | Resultado esperado |
|---|---|
| `curl $U/api/health` | Respuesta HTTP `200`. |
| `curl $U/api/health/ready` | HTTP `200` con `status: "ready"`, `firestore: "ok"` y `auth: "ok"`. Un `503` indica el servicio afectado. |
| Abrir `/login` en el navegador | Muestra el botón **Google** con el logotipo institucional del TUP y ningún campo de contraseña. |
| `POST $U/api/admin/bootstrap` sin código (con `Origin: $U` y `X-Requested-With: XMLHttpRequest`) | HTTP `403` con `invalid-bootstrap-token`, o `bootstrap-disabled` tras retirar el secreto. |
| Inicio de sesión con Google | La cuenta superadministradora ingresa correctamente a `/dashboard`. |

\pagebreak

## 9. Monitoreo, alertas y respaldo ($0)

Configurar en Google Cloud Console (`https://console.cloud.google.com`) con el proyecto institucional seleccionado:

1. **Canal de notificación:** en **Monitoring → Alerting → Edit notification channels → Email**, registrar el correo del responsable de alertas.
2. **Uptime check:** en **Monitoring → Uptime checks → Create**, configurar comprobación HTTPS a `/api/health/ready` cada 5 minutos en 3 regiones, validar respuesta `2xx` y vincular el canal de correo. El servidor reutiliza la respuesta durante 30 segundos para no multiplicar lecturas de Firestore.
3. **Alerta de errores del servidor:** en **Logging → Logs Explorer**, filtrar `resource.type="cloud_run_revision"`, `resource.labels.service_name="<backend>"` y `jsonPayload.event="request-error"`, y crear una alerta basada en logs (máximo 1 notificación cada 5 minutos).
4. **Alerta de respuestas 5xx:** en **Monitoring → Alerting → Create policy**, seleccionar **Cloud Run Revision → Request Count**, filtrar `service_name = <backend>` y `response_code_class = 5xx`, ventana de 5 minutos, suma mayor que 5.
5. **Presupuesto de Billing:** en **Billing → Budgets & alerts → Create budget**, fijar alcance del proyecto con monto bajo (objetivo `$0`) y avisos al 50 %, 90 % y 100 %. El presupuesto avisa por correo, pero no detiene el consumo automáticamente.
6. **Prueba de canal:** validar la entrega de correos con el botón **Test** en una de las políticas.
7. **Respaldos periódicos ($0):** ejecutar `npm run backup:firestore` y `npm run verify:backup` de forma **diaria en semanas pico** y **semanal el resto del ciclo**, siguiendo el procedimiento completo y el plan de reversión de `docs/RECOVERY_RUNBOOK.md`.

## 10. Orden de carga de datos iniciales

Capturar la información nueva respetando la secuencia de dependencias (`docs/INITIAL_DATA.md`): perfiles docentes, carreras, coordinadores, materias, docentes, aulas, plantillas de horario y, al final, activación del ciclo escolar vigente. Los nuevos usuarios solicitan acceso desde `/login` y Administración los aprueba en **Administración → Solicitudes de acceso**.

\pagebreak

## 11. Lista de verificación y liberación

\anchos{1.4|11.19|3.0}
| Paso | Criterio de verificación | Estado |
|---|---|---|
| 1 | Proyecto Firebase creado con cuenta institucional y segundo propietario | Pendiente |
| 2 | Plan Blaze vinculado y presupuesto de Billing con avisos configurado | Pendiente |
| 3 | Base de Cloud Firestore creada en modo producción en la región definitiva | Pendiente |
| 4 | Reglas e índices desplegados; índices compuestos en estado **Habilitado** | Pendiente |
| 5 | Inicio de sesión con Google habilitado y dominios autorizados registrados | Pendiente |
| 6 | Backend de App Hosting sin despliegues automáticos y con las 6 variables | Pendiente |
| 7 | Rollout manual publicado y comprobaciones de `/api/health/ready` en `200` | Pendiente |
| 8 | Primer superadministrador creado y secreto `BOOTSTRAP_ADMIN_TOKEN` retirado | Pendiente |
| 9 | Uptime check, alertas de `request-error` y `5xx`, y canal de correo probados | Pendiente |
| 10 | Procedimiento de respaldo y restauración revisado (`docs/RECOVERY_RUNBOOK.md`) | Pendiente |
| 11 | Revisión de privacidad aprobada antes de capturar datos institucionales reales | Pendiente |

\firmas{Responsable Técnico de Despliegue (TI)|Coordinación Académica / Administración TUP}
