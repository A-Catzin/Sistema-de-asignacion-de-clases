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
- **T27.2** · S2, S3 · Inline · Índices revisados (L6); tres compuestos de `auditEvents` declarados, pendientes de desplegar antes del código (L11). Región y credenciales siguen pendientes.
- **T27.3** · S2, S3, S4 · Inline · Observabilidad desplegada y monitoreo configurado en consola (L7, L12).
- **T27.4** · S3 · Inline · Reportes limitados a un ciclo, con el activo por defecto (L8–L9); datos incompletos del ciclo activo y auditoría limitada (L10–L11).

## Log

- **L1.** «Ok entonces seguimos con la 27, y dejamos eso para despues».
- **L2.** Base `fd97a27`: la app necesita servidor Next.js; el endpoint de salud actual solo comprueba emuladores y el manifiesto de índices está vacío. El diagnóstico y la decisión pendiente se documentan en [DEPLOYMENT_PREPARATION](../../docs/DEPLOYMENT_PREPARATION.md). No se consultó ninguna cuenta remota ni se desplegó.

- **L3.** Diagnóstico entregado en `5a6b5e7`. Verificación estructural: enlaces locales, estado de T27/T28 y referencia del manifiesto de índices. Evaluación nativa: `passive`; no se requiere revisión adicional.

- **L4.** «A pues ya lo habiamos definido  anteriormente sera en firebase». Se acota la preparación a Firebase. App Hosting queda como candidato para Next.js, no como facturación aprobada.

- **L5.** 2026-12-08: «Si puedes proceder» (lectura de índices y logs de `test-e42bd`). «Y arranca con el codigo de observavilidad».
- **L6.** `test-e42bd` no tiene índices compuestos. Logs de App Hosting del 2026-12-07 18:36 al 2026-12-08 18:13: 80×200, 1×307, 1×403, 3×404, ningún `requires an index`. Las ~78 consultas de `src/` usan igualdad, `in` u orden por ID; `firestore.indexes.json` queda vacío de forma intencional.
- **L7.** `/api/health/ready`, registro JSON de errores en `src/instrumentation.ts` y redacción de correos y tokens. RED: módulos ausentes; GREEN: 11/11 pruebas nuevas, 98/98 unitarias, tipos, lint y build. Con emuladores: `ready` 200. Sin emuladores: `not-ready` 503, dos líneas JSON de error y caché en la segunda llamada.
- **L8.** «Si haz el commit y despues seguimos con el arreglo». Observabilidad en `41b2be9`: evaluación `medium`, `under_budget`. Para la opción 2 de costo: «Si la 2 es mejor» (selector de ciclo, con el activo por defecto).
- **L9.** Reportes por ciclo. RED: el coordinador recibía 2 filas en vez de 1, porque se incluía el ciclo anterior. GREEN: `cycleId` en `/api/reportes` y `/api/reportes/csv`, `404 cycle-not-found`, selector en `/reportes` y `readActiveCycleId` compartido en `src/application/cycles/active-cycle.ts`. Verificación: suite de emulador 16/16, 98/98 unitarias, tipos y lint. Pendiente de costo: `/datos-incompletos` global y auditoría filtrada sin límite.
- **L10.** «Podemos terminar con los pendientes y despues hacemos el commit el el merge». `/datos-incompletos` limitado al ciclo activo; también corrige la suma de horas docentes de todos los ciclos. RED: aparecía el grupo del ciclo anterior. GREEN en `reports-csv`.
- **L11.** La auditoría filtrada ordena y limita en Firestore, con tres índices compuestos en `firestore.indexes.json`. La prueba de guarda falla con el código anterior (1 falla de 13) y pasa con el nuevo (13/13). Verificación: 100/100 unitarias, tipos, lint y suite de emulador 16/16 con build. Los índices deben desplegarse antes que el código.
- **L12.** 2026-12-08: índices de `auditEvents` desplegados por el solicitante y verificados en `READY`; PR #7 mergeado (`c59e935`) y publicado. `/api/health/ready` en producción: `200 ready`. El solicitante configuró uptime check, alertas y presupuesto; los logs muestran 30 consultas del uptime check con `200` y ningún `request-error`.
- **L13.** «Oye deja eso como guia de deploy o no se para cuando se pase a los institucionales». Se agrega [DEPLOY_GUIDE](../../docs/DEPLOY_GUIDE.md) con la secuencia completa para un proyecto nuevo.
