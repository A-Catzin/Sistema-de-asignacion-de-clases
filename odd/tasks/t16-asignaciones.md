# T16 — Asignaciones en la ficha del grupo
Rama: feat/t16-asignaciones · Base: 95a26c1 · Entrega local integrada (single-pr como T15; sin publicar).
Verificación: Vitest, HTTP y Chromium con emuladores, tipos, lint y compilación.

## Specs

- S1 — «Implementar alta, edición y cancelación de asignaciones»: operar desde la ficha de un grupo abierto según rol y ámbito; conservar historia y auditoría de cambios.
- S2 — «Perfiles compatibles, carga, aula efectiva, estados, unicidad activa y opción de fecha especial para casos particulares de módulo; cancelación conserva historia». Aplicar AC05–AC20 en el servidor. T17 conserva el endurecimiento y las pruebas ampliadas de concurrencia.
- S3 — «sigamos trabajando como estabamos»: integrar la interfaz con el mismo servicio; no crear un agente exclusivo para frontend ni publicar.

- S4 — «No que se rechacen si no que se avise que esta cruzado el horario»: avisar del cruce en fechas efectivas entre módulos distintos sin impedir guardar.

## Tasks

- A1 · S1–S2, S4 · inline · Implementado y verificado en local: contrato, transacción, auditoría y dos pruebas HTTP de T16. Riesgos 2 y 4: autorización y concurrencia.
- A2 · S3–S4 · inline · Depende del contrato de A1: formulario y lista dentro de la ficha, prueba de navegador, guía y tablero. Verificación independiente por el alcance de A1. Previsión conjunta: 400–650 líneas.

## Log

- L1 — «Pero eso lo podemos arreglar en el futuro asi que sigamos trabajando como estabamos +»

- L2 — API: RED por ruta ausente (404) y por permiso previo de docente (200 en vez de 403); GREEN en emuladores: 6/6 de planificación antes de incorporar la segunda prueba T16, luego 2/2 T16. Tipos y lint correctos; 39/39 unitarias. Verificación independiente sin bloqueos; repetición de sus cinco escenarios exitosa. T17 conserva la medición de carga ampliada. A2 sigue pendiente.

- L3 — «No que se rechacen si no que se avise que esta cruzado el horario». R3-001: se conserva la regla de no bloqueo entre módulos y se distingue la coincidencia de calendario mediante un aviso no bloqueante.

- L4 — Aviso R3-001: RED sin mensaje, GREEN 2/2 HTTP T16, 39/39 unitarias, tipos y lint. Falta mostrar el aviso en el formulario (A2).
