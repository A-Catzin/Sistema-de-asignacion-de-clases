# T19 — Activación de ciclos y avance idempotente
Rama: feat/t19-activacion-ciclos · Base: 65a3fb1 · Desarrollo local; sin publicar.
Verificación: Vitest, HTTP con emuladores aislados, tipos, lint, compilación y navegador.

## Specs

- S1 — «Activar ciclos solo por administrador, cerrar el activo anterior y procesar avance de cohortes elegibles» (RF-26): estado e indicador coherentes; un solo ciclo activo; auditoría atómica.
- S2 — «Reintentos, concurrencia y fallos intermedios no deben duplicar grupos ni historial; informar creados, omitidos y pendientes» (RF-26 / AC30).
- S3 — «Repetir activación sin duplicados; recuperación de fallo parcial y límites de transacción documentados» (T19).

## Tasks

- A1 · S1–S2 · inline · Implementado y verificado en emuladores: cambio de ciclo y registro durable de avance en una transacción; permisos, concurrencia y auditoría. Riesgos 1, 2 y 4.
- A2 · S1–S3 · inline · Implementado y verificado: avance acotado por cohorte, reintentos y resumen de resultados. Riesgos 1, 2 y 4.
- A3 · S3 · inline · Pendiente: controles de activación/reanudación y pruebas de navegador.

## Log

- L1 — «bien prosigue».

- L2 — A1: RED con ruta ausente (404 en vez de 401), GREEN con activación atómica, permisos, estado contradictorio, replays y auditoría. Verificador independiente sin bloqueo: cinco repeticiones simultáneas dejaron intactos ciclos, puntero, trabajo y auditoría. Se repitió ese probe; 39/39 unitarias, tipos y lint correctos. La suite combinada y el navegador quedan para A2/A3; no se activó el ciclo de la demo.

- L3 — A1 (`b7e6a74`): revisión adicional aprobada en permisos, fiabilidad y manejo de fallos, sin hallazgos. Acuse exacto confirmado. No se publicó; A2 y A3 siguen pendientes.

- L4 — A2 RED: ruta ausente (404 en vez de 403). GREEN: en emuladores limpios, 2/2 HTTP T19, incluida recuperación tras corregir un plan de estudios, finalización, cohorte sin grupo inicial y cinco reintentos sin efectos. Verificación independiente y repetición del probe sin hallazgos; 39/39 unitarias, tipos y lint. Resumen durable y límite de 105 escrituras por cohorte documentados. Falta A3 y la verificación de interfaz.
