# T27 — Diagnóstico de despliegue y observabilidad

**Estado:** preparación local para Firebase, destino confirmado por el solicitante. No se ha autorizado un despliegue remoto ni se ha confirmado el costo de operación. La demo con emuladores y datos ficticios sigue disponible.

## Firebase: servicio de ejecución por validar

La aplicación necesita un servidor Node.js: la [sesión](../src/lib/auth/server-session.ts) se verifica en servidor y accede a datos mediante [Firebase Admin](../src/infrastructure/firebase/admin.ts). Firebase Hosting estático, por sí solo, no ejecuta estas rutas. [Limitaciones de la exportación estática de Next.js](https://nextjs.org/docs/app/guides/static-exports).

**Firebase App Hosting** es el candidato para ejecutar Next.js dentro de Firebase. Requiere Blaze y utiliza compilaciones, imágenes, ejecución y otros servicios con cuotas propias. El objetivo de **$0 sin cargos autorizados** sigue vigente: las franquicias no garantizan el costo total y la confirmación de Firebase no autoriza activar la facturación. [Firebase App Hosting](https://firebase.google.com/docs/app-hosting) · [Costos de App Hosting](https://firebase.google.com/docs/app-hosting/costs).

## Evidencia necesaria antes de elegir o desplegar

- **Costo:** documentar servidor, Firestore, Auth, compilaciones, almacenamiento de imágenes, tráfico y logs. El [modelo T26](LOAD_AND_COST_VALIDATION.md) estima margen estrecho de lecturas en picos; verificar cuotas por servicio y qué sucede cuando se agotan. Las alertas de presupuesto por sí solas no impiden consumo. [Presupuestos de Cloud Billing](https://cloud.google.com/billing/docs/how-to/budgets).
- **Región, IAM y secretos:** confirmar ubicación del backend y de los datos, dueño del proyecto y separación entre identidades de despliegue y ejecución. Usar permisos mínimos y preferir identidad administrada donde sea viable; no agregar credenciales al repositorio ni copiar la configuración de emuladores a un entorno real.
- **Índices:** [el manifiesto actual](../firestore.indexes.json) está conectado mediante [firebase.json](../firebase.json), pero no declara índices compuestos. Revisar las consultas y confirmar contra un entorno aislado autorizado si requieren índices; la suite de emulador no acredita ese comportamiento. [Diferencias del emulador de Firestore](https://firebase.google.com/docs/emulator-suite/connect_firestore#how_the_cloud_firestore_emulator_differs_from_production).
- **Observabilidad:** el [endpoint actual](../src/app/api/health/route.ts) devuelve estado de emuladores y no acredita disponibilidad de Auth o Firestore en producción. Definir comprobación de proceso y verificación funcional separadas; vigilar errores 5xx, latencia y consumo por servicio, con alertas y responsable designado. Evitar datos personales, cookies y tokens en logs.
- **Autorización:** confirmar destino, operación y cuenta expresamente antes de crear, inspeccionar o configurar recursos remotos. La [UAT](UAT_CHECKLIST.md), la recuperación de T28 y la aprobación de T29 mantienen sus propios criterios. La revisión de privacidad queda pendiente y bloquea el uso de registros reales, no la demo sintética.

**Siguiente paso:** validar App Hosting frente al objetivo de $0 y preparar en local las consultas, los índices y las comprobaciones de observabilidad. Si el costo no cumple la restricción, no desplegar ni activar Blaze sin una decisión expresa.
