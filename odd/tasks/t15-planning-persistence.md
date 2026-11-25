# T15 — Persistencia de planificación académica
Rama: feat/t15-planning-persistence · Base: 6db9e13 · Entrega local: single-pr, sin publicar.
Verificación: Vitest, TypeScript, ESLint y pruebas HTTP con emuladores locales.

## Specs

- S1 — Persistencia de ciclos y grupos: «Crear grupo o cambiarle ciclo requiere ciclo activo; estado del ciclo y su indicador `active` no pueden divergir.» Implementar el alta en este incremento; el cambio de ciclo de un grupo sigue pendiente.
- S2 — Materias del grupo y alcance: «Alta y consulta en carreras autorizadas; transición `draft` ↔ `review`». Conservar la `Clave`, leer la materia del catálogo en servidor y validar su carrera. Exponer operaciones de escritura únicamente con identidad y ámbito comprobados; la UI y el resto de CRUD quedan fuera de este incremento.
- S3 — Cierre: «Finalizar exige materias completas, sin horas faltantes o excedidas, y aula salvo `virtual_modular`. Ante incumplimiento conservar estado anterior.» Validar en la transacción contra las materias y asignaciones activas persistidas y auditar la transición de forma atómica. No implementar activación con avance de cohortes (T19).

## Tasks

- P1 · S1–S3 · inline · Implementado y verificado. Riesgo 2 (controles de autorización) y 4 (transacciones); verificación independiente después de los checks propios. Previsión: ~330–420 líneas de implementación, pruebas y documentación. Sin PR/push.

## Log

- L1 — «Si me parece bien ya puedes implementar»
- Alcance aceptado en el turno anterior: «implementar la persistencia de ciclos y grupos e integrar la validación al cierre».
- Base de trabajo: T14 cerrado; se preserva la regla AC25 y sus cinco pruebas locales preexistentes.

- Verificación: RED HTTP 404 antes de implementar; GREEN con 1 flujo HTTP de emuladores, 39 pruebas unitarias, tipos, lint y build. Verificación independiente S1–S3 y pruebas de concurrencia verificadas; la finalización concurrente dejó exactamente un evento de auditoría.
