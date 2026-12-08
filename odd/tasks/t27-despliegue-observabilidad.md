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
- **T27.2** · S2, S3 · Inline · Índices revisados: no se requieren compuestos (L6). Región y credenciales siguen pendientes.
- **T27.3** · S2, S3, S4 · Inline · Código de observabilidad listo en `feat/observability-health` (L7). Pendiente: desplegarlo, configurar alertas y presupuesto en consola, y revisar cuotas.

## Log

- **L1.** «Ok entonces seguimos con la 27, y dejamos eso para despues».
- **L2.** Base `fd97a27`: la app necesita servidor Next.js; el endpoint de salud actual solo comprueba emuladores y el manifiesto de índices está vacío. El diagnóstico y la decisión pendiente se documentan en [DEPLOYMENT_PREPARATION](../../docs/DEPLOYMENT_PREPARATION.md). No se consultó ninguna cuenta remota ni se desplegó.

- **L3.** Diagnóstico entregado en `5a6b5e7`. Verificación estructural: enlaces locales, estado de T27/T28 y referencia del manifiesto de índices. Evaluación nativa: `passive`; no se requiere revisión adicional.

- **L4.** «A pues ya lo habiamos definido  anteriormente sera en firebase». Se acota la preparación a Firebase. App Hosting queda como candidato para Next.js, no como facturación aprobada.

- **L5.** 2026-12-08: «Si puedes proceder» (lectura de índices y logs de `test-e42bd`). «Y arranca con el codigo de observavilidad».
- **L6.** `test-e42bd` no tiene índices compuestos. Logs de App Hosting del 2026-12-07 18:36 al 2026-12-08 18:13: 80×200, 1×307, 1×403, 3×404, ningún `requires an index`. Las ~78 consultas de `src/` usan igualdad, `in` u orden por ID; `firestore.indexes.json` queda vacío de forma intencional.
- **L7.** `/api/health/ready`, registro JSON de errores en `src/instrumentation.ts` y redacción de correos y tokens. RED: módulos ausentes; GREEN: 11/11 pruebas nuevas, 98/98 unitarias, tipos, lint y build. Con emuladores: `ready` 200. Sin emuladores: `not-ready` 503, dos líneas JSON de error y caché en la segunda llamada.
