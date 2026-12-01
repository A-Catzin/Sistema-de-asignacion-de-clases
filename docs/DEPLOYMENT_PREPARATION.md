# T27 — Diagnóstico de despliegue y observabilidad

**Estado:** preparación local. No hay un destino institucional validado que cumpla el objetivo de **$0 sin cargos autorizados**. La demo con emuladores y datos ficticios sigue disponible. Este documento no habilita el despliegue ni el uso de datos reales.

## Decisión pendiente: dónde ejecutar Next.js

La aplicación necesita un servidor Node.js: la [sesión](../src/lib/auth/server-session.ts) se verifica en servidor y accede a datos mediante [Firebase Admin](../src/infrastructure/firebase/admin.ts). El hosting de archivos estáticos por sí solo no ejecuta estas rutas ni sus cookies de sesión. [Limitaciones de la exportación estática de Next.js](https://nextjs.org/docs/app/guides/static-exports).

| Ruta | Qué falta comprobar |
| --- | --- |
| **Infraestructura del TUP ya disponible** | Es la primera opción a evaluar si TI dispone de un servidor o VM sin costo incremental. Confirmar Node.js, capacidad, mantenimiento, HTTPS, acceso restringido, logs y conectividad al proyecto Firebase. El costo incremental del servidor no demuestra que el costo total sea $0. |
| **Firebase App Hosting o Cloud Run** | App Hosting requiere Blaze y usa compilaciones, imágenes y servicios con cuotas propias. Cloud Run tiene franquicias compartidas por cuenta de facturación y cobra excedentes. No se ha demostrado costo total $0 ni se ha autorizado consumo facturable. [Costos de App Hosting](https://firebase.google.com/docs/app-hosting/costs) · [Precios de Cloud Run](https://cloud.google.com/run/pricing). |
| **Vercel Hobby** | Su documentación lo restringe a uso personal y no comercial. No tomarlo como destino institucional elegible sin confirmación expresa del proveedor. [Plan Hobby](https://vercel.com/docs/plans/hobby). |

## Evidencia necesaria antes de elegir o desplegar

- **Costo:** documentar servidor, Firestore, Auth, compilaciones, almacenamiento de imágenes, tráfico y logs. El [modelo T26](LOAD_AND_COST_VALIDATION.md) estima margen estrecho de lecturas en picos; verificar cuotas por servicio y qué sucede cuando se agotan. Las alertas de presupuesto por sí solas no impiden consumo. [Presupuestos de Cloud Billing](https://cloud.google.com/billing/docs/how-to/budgets).
- **Región, IAM y secretos:** confirmar ubicación del backend y de los datos, dueño del proyecto y separación entre identidades de despliegue y ejecución. Usar permisos mínimos y preferir identidad administrada donde sea viable; no agregar credenciales al repositorio ni copiar la configuración de emuladores a un entorno real.
- **Índices:** [el manifiesto actual](../firestore.indexes.json) está conectado mediante [firebase.json](../firebase.json), pero no declara índices compuestos. Revisar las consultas y confirmar contra un entorno aislado autorizado si requieren índices; la suite de emulador no acredita ese comportamiento. [Diferencias del emulador de Firestore](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production).
- **Observabilidad:** el [endpoint actual](../src/app/api/health/route.ts) devuelve estado de emuladores y no acredita disponibilidad de Auth o Firestore en producción. Definir comprobación de proceso y verificación funcional separadas; vigilar errores 5xx, latencia y consumo por servicio, con alertas y responsable designado. Evitar datos personales, cookies y tokens en logs.
- **Autorización:** confirmar destino, operación y cuenta expresamente antes de crear, inspeccionar o configurar recursos remotos. La [UAT](UAT_CHECKLIST.md), la recuperación de T28 y la aprobación de T29 mantienen sus propios criterios. La revisión de privacidad queda pendiente y bloquea el uso de registros reales, no la demo sintética.

**Siguiente paso:** confirmar si TI dispone de un servidor institucional sin costo incremental; si no, revisar la restricción de presupuesto antes de elegir infraestructura remota.
