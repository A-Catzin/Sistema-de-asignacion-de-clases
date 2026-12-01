# T27 — Preparación de despliegue y observabilidad
Rama de trabajo: `feat/t26-carga-costo-uat` · Base: `fd97a27` · Entrega: `ask-on-risk`.
Revisión estructural para el diagnóstico; pruebas de emulador y entorno objetivo para configuración y operación.

## Specs

- **S1.** «Validar hosting/ejecución compatibles con arquitectura y objetivo $0, incluyendo builds/artefactos/logs» (T27 en el tablero).
- **S2.** «región, IAM, secretos y controles de consumo. Si no es viable, resolver antes de desplegar; autorización remota explícita» (T27 en el tablero).
- **S3.** «preparar despliegue, `firestore.indexes.json` y observabilidad/controles de consumo bajo objetivo `$0`, sin crear recursos remotos sin autorización explícita» (siguiente acción en el tablero).
- **S4.** «Ok entonces seguimos con la 27, y dejamos eso para despues». Los borradores de privacidad se mantienen pendientes; no se importan datos reales.

- **S5.** «A pues ya lo habiamos definido  anteriormente sera en firebase». Firebase es el destino confirmado; no se modifica el objetivo de $0 ni se autoriza facturación o despliegue.

## Tasks

- **T27.1** · S1, S2, S4, S5 · Inline: diagnóstico y propuesta de controles · Firebase confirmado; servicio de ejecución y costo pendientes.
- **T27.2** · S2, S3 · Pendiente: validar consultas e índices, definir región y credenciales para el destino elegido.
- **T27.3** · S2, S3, S4 · Pendiente: comprobar observabilidad, cuotas y fallos en el entorno autorizado con datos sintéticos.

## Log

- **L1.** «Ok entonces seguimos con la 27, y dejamos eso para despues».
- **L2.** Base `fd97a27`: la app necesita servidor Next.js; el endpoint de salud actual solo comprueba emuladores y el manifiesto de índices está vacío. El diagnóstico y la decisión pendiente se documentan en [DEPLOYMENT_PREPARATION](../../docs/DEPLOYMENT_PREPARATION.md). No se consultó ninguna cuenta remota ni se desplegó.

- **L3.** Diagnóstico entregado en `5a6b5e7`. Verificación estructural: enlaces locales, estado de T27/T28 y referencia del manifiesto de índices. Evaluación nativa: `passive`; no se requiere revisión adicional.

- **L4.** «A pues ya lo habiamos definido  anteriormente sera en firebase». Se acota la preparación a Firebase. App Hosting queda como candidato para Next.js, no como facturación aprobada.
