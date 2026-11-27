# T17 — Exclusión concurrente en asignaciones
Rama: test/t17-concurrencia · Base: 193eb2c · Entrega local; sin publicar.
Verificación: HTTP real en Firebase Emulator Suite y Vitest.

## Specs

- S1 — «Dos solicitudes incompatibles: solo una confirma; casos docente/grupo/aula, edición/cancelación, bloques solapados y módulos; verificar persistencia y auditoría» (T17 y AC21).
- S2 — Conservar el caso de aviso no bloqueante entre módulos y comprobar que operaciones independientes pueden completar en paralelo. Medir tiempo local como diagnóstico, no como garantía de producción.

## Tasks

- A1 · S1–S2 · inline · Verificado. Diez escenarios HTTP en emuladores; no se necesitó modificar código de aplicación.

## Log

- L1 — «Si vamos con el siguiente paso».

- L2 — La primera ejecución confirmó 11/11 (10 escenarios más el contenedor); la repetición con T16 confirmó 13/13. Pasaron 39/39 de Vitest, tipos y lint. Las 6 solicitudes a la misma aula dejaron 1 asignación y 1 auditoría; las tandas disjuntas guardaron 6/6 y 20/20. La prueba parte de una implementación existente y pasó sin simular un fallo. No se ejecutó build nuevo: no hubo cambios de aplicación.

- L3 — Evidencia reproducible en `1fd918c`. Evaluación nativa: riesgo medio por prueba ejecutable, `under_budget`, sin revisión requerida. No se publicó.
