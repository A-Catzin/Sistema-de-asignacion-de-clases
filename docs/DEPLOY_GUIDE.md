# Guía de despliegue en un proyecto institucional

Pasos para montar el sistema desde cero en un proyecto de Firebase nuevo, por ejemplo al pasar de la demo `test-e42bd` a las cuentas institucionales del TUP. Sigue el orden: varios pasos dependen del anterior.

El diagnóstico y las decisiones de fondo están en [DEPLOYMENT_PREPARATION](DEPLOYMENT_PREPARATION.md). Esta guía es la secuencia práctica.

> **Datos reales:** la revisión de privacidad sigue pendiente ([PRIVACY_DRAFTS](PRIVACY_DRAFTS.md)). Hasta aprobarla, el proyecto institucional solo puede usarse con datos ficticios.

## 0. Decisiones antes de empezar

| Decisión | Por qué importa |
|---|---|
| **Cuenta dueña del proyecto** | Debe ser una cuenta institucional, no personal. Agregar al menos un segundo propietario para no depender de una sola persona. |
| **Cuenta de facturación** | App Hosting requiere el plan Blaze. Definir qué cuenta de facturación institucional se vincula y quién recibe los avisos de presupuesto. |
| **Región** | La ubicación de Firestore **no se puede cambiar después de crear la base**. La demo usa `us-east4` para App Hosting. Elegir una región y usar la misma para Firestore y App Hosting cuando sea posible. |
| **Repositorio de GitHub** | App Hosting compila desde GitHub. Hoy el repositorio está en una cuenta personal; conviene transferirlo a una organización institucional antes de conectarlo. |
| **Dominio** | El dominio por defecto es `https://<backend>--<proyecto>.<región>.hosted.app`. Si se usará un dominio propio, se agrega después en App Hosting y debe repetirse en `APP_ORIGIN` y en los dominios autorizados de Auth. |
| **Responsable de alertas** | La persona o lista de correo que recibe alertas de caída, errores y presupuesto. |

## 1. Crear el proyecto

1. En la [consola de Firebase](https://console.firebase.google.com), crear el proyecto con la cuenta institucional.
2. Cambiar al plan **Blaze** y vincular la cuenta de facturación.
3. Crear el presupuesto de inmediato (paso 9.4), antes de desplegar nada.
4. Registrar una **app web** en **Configuración del proyecto → Tus apps**. Su configuración llena las variables `NEXT_PUBLIC_FIREBASE_*` del paso 4.

## 2. Firestore: base, reglas e índices

1. **Firestore Database → Crear base de datos**: base `(default)`, **modo de producción** y la región elegida.
2. Desde la raíz del repositorio, agregar el alias del proyecto nuevo:
   ```
   firebase use --add
   ```
   Elegir el proyecto y darle un alias, por ejemplo `prod`. Esto se guarda en `.firebaserc`.
3. Desplegar reglas e índices:
   ```
   firebase deploy --only firestore:rules,firestore:indexes --project prod
   ```
4. Esperar a que los índices compuestos de `auditEvents` aparezcan como **Habilitado** (`READY`) en **Firestore → Índices**. Con la base vacía tardan unos minutos.

Las reglas niegan todo acceso directo desde el navegador: la aplicación accede a los datos solo desde el servidor con Firebase Admin.

## 3. Authentication

1. **Authentication → Método de inicio de sesión → Google → Habilitar.**
2. **Authentication → Configuración → Dominios autorizados**: agregar el dominio público del backend (se conoce al crearlo en el paso 4) y el dominio propio, si existe. Sin esto, el inicio de sesión con Google falla.
3. Opcional, si el proyecto pertenece a la organización de Google Workspace del TUP: en Google Cloud, **APIs y servicios → Pantalla de consentimiento de OAuth**, el tipo de usuario **Interno** limita el inicio de sesión a cuentas de la organización. Aun así, la aplicación solo da acceso a cuentas aprobadas por un administrador.

## 4. App Hosting

1. **App Hosting → Crear backend**: región elegida, repositorio de GitHub, directorio raíz `/` y rama `main`.
2. Desactivar los **despliegues automáticos**. Cada versión se publica con un rollout manual.
3. En **backend → Configuración → Entorno**, definir:

   | Variable | Tipo | Valor |
   |---|---|---|
   | `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Variable | ID del proyecto |
   | `NEXT_PUBLIC_FIREBASE_API_KEY` | Variable | De la app web (paso 1.4) |
   | `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Variable | `<proyecto>.firebaseapp.com` |
   | `NEXT_PUBLIC_FIREBASE_APP_ID` | Variable | De la app web (paso 1.4) |
   | `FIREBASE_PROJECT_ID` | Variable | ID del proyecto |
   | `APP_ORIGIN` | Variable | URL pública exacta, sin ruta. Varias URL separadas por comas. |

   `APP_ORIGIN` es obligatoria: sin ella, todas las acciones responden `403 origin-mismatch`.

   No copiar al entorno real ninguna variable de emuladores (`*_EMULATOR_HOST`, `NEXT_PUBLIC_USE_FIREBASE_EMULATORS`).
4. Guardar las variables lanza un build. Esperar a que termine: mientras corre, un rollout nuevo falla con `HTTP 409, unable to queue the operation`.

## 5. Administrador inicial

Detalle completo en [INITIAL_DATA](INITIAL_DATA.md#bootstrap-controlado-del-administrador-inicial-t23).

1. Agregar `BOOTSTRAP_ADMIN_TOKEN` con el tipo **Secreto** (no como variable: su valor quedaría visible para los miembros del proyecto). Al menos 16 caracteres aleatorios.
2. Hacer un rollout (paso 6). El secreto se lee al compilar.
3. En `/login`, elegir **Configurar primer administrador**, escribir el código y entrar con la cuenta de Google institucional que será superadministradora.
4. **Retirar el secreto** y hacer otro rollout. La configuración no se puede repetir, pero el secreto no debe quedar disponible.

## 6. Publicar una versión

```
firebase apphosting:rollouts:create <backend> --git-commit <sha> --project prod
```

También se puede hacer desde **App Hosting → backend → Crear lanzamiento**.

**Si la versión agrega o cambia índices en `firestore.indexes.json`:** desplegar primero los índices (paso 2.3), esperar a que estén **Habilitados** y después hacer el rollout. Al revés, las consultas que los usan fallan con `FAILED_PRECONDITION` hasta que se terminen de construir. El emulador no exige índices, así que las pruebas locales no detectan este problema.

## 7. Comprobaciones después de desplegar

Con `U=https://<dominio-público>`:

| Comprobación | Resultado esperado |
|---|---|
| `curl $U/api/health` | `200` |
| `curl $U/api/health/ready` | `200` con `{"status":"ready","checks":{"firestore":"ok","auth":"ok"}}`. Un `503` indica cuál falló. |
| `/login` en el navegador | Muestra el botón **Google** con el logotipo institucional del TUP y ningún campo de contraseña. |
| `POST $U/api/admin/bootstrap` sin código, con `Origin: $U` y `X-Requested-With: XMLHttpRequest` | `403` con `invalid-bootstrap-token`, o `bootstrap-disabled` tras retirar el secreto. Si responde `origin-mismatch`, revisar `APP_ORIGIN`. |
| Inicio de sesión con Google | La cuenta superadministradora entra al panel. |

## 8. Datos iniciales

Capturar en el orden de [INITIAL_DATA](INITIAL_DATA.md#orden-obligatorio-de-captura-y-responsables): perfiles docentes, carreras, coordinadores, materias, docentes, aulas, plantillas de horario y, al final, el ciclo activo. No se importan registros, credenciales ni historial del sistema anterior.

Los nuevos usuarios entran con Google y piden acceso con **Solicitar acceso**. Un administrador los aprueba en **Administración → Solicitudes de acceso**.

## 9. Monitoreo y presupuesto

Todo en [console.cloud.google.com](https://console.cloud.google.com) con el proyecto nuevo seleccionado.

1. **Canal de notificación:** **Monitoring → Alerting → Edit notification channels → Email**, con el correo del responsable.
2. **Uptime check:** **Monitoring → Uptime checks → Create**: HTTPS, tipo URL, el dominio público, ruta `/api/health/ready`, cada 5 minutos, 3 regiones, validar respuesta 2xx y activar la alerta con el canal de correo. La respuesta se reutiliza 30 s en el servidor, así que el chequeo no multiplica lecturas de Firestore.
3. **Errores del servidor:** en **Logging → Logs Explorer**, ejecutar
   ```
   resource.type="cloud_run_revision"
   resource.labels.service_name="<backend>"
   jsonPayload.event="request-error"
   ```
   y luego **Actions → Create log alert**, con un máximo de 1 notificación cada 5 minutos.
4. **Respuestas 5xx:** **Monitoring → Alerting → Create policy → Cloud Run Revision → Request Count**, filtros `service_name = <backend>` y `response_code_class = 5xx`, ventana de 5 minutos, suma mayor que 5.
5. **Presupuesto:** **Billing → Budgets & alerts → Create budget**, alcance del proyecto, monto bajo (el objetivo es $0) y avisos al 50 %, 90 % y 100 % del gasto real. El presupuesto **avisa, pero no detiene el consumo**.
6. Probar el canal con el botón **Test** de una de las alertas.

Costo: según la [página de precios](https://cloud.google.com/products/observability/pricing), los cobros por alertas empiezan no antes del 1 de septiembre de 2027, y las alertas de uptime y de presupuesto quedan exentas. Los uptime checks incluyen 1 millón de ejecuciones gratis por mes; cada región cuenta como una ejecución. Revisar la página antes de crear alertas nuevas.

## 10. Lista de verificación

- [ ] Proyecto con cuenta institucional y un segundo propietario
- [ ] Plan Blaze y presupuesto con avisos
- [ ] Firestore en la región elegida, modo de producción
- [ ] Reglas e índices desplegados; índices **Habilitados**
- [ ] Google habilitado y dominios autorizados
- [ ] Backend de App Hosting sin despliegues automáticos y con las seis variables
- [ ] Rollout publicado
- [ ] Superadministrador creado y `BOOTSTRAP_ADMIN_TOKEN` retirado
- [ ] Comprobaciones del paso 7 correctas
- [ ] Uptime check, alertas y presupuesto creados y probados
- [ ] Respaldo inicial y procedimiento de recuperación revisados ([RECOVERY_RUNBOOK](RECOVERY_RUNBOOK.md))
- [ ] Revisión de privacidad aprobada antes de capturar datos reales
