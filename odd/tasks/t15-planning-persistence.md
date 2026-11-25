# T15 — Persistencia de planificación académica
Rama: feat/t15-planning-persistence · Base: 6db9e13 · Entrega local: single-pr, sin publicar.
Verificación: Vitest, TypeScript, ESLint y pruebas HTTP con emuladores locales.

## Specs

- S1 — Persistencia de ciclos y grupos: «Crear grupo o cambiarle ciclo requiere ciclo activo; estado del ciclo y su indicador `active` no pueden divergir.» Implementar el alta en este incremento; el cambio de ciclo de un grupo sigue pendiente.
- S2 — Materias del grupo y alcance: «Alta y consulta en carreras autorizadas; transición `draft` ↔ `review`». Conservar la `Clave`, leer la materia del catálogo en servidor y validar su carrera. Exponer operaciones de escritura únicamente con identidad y ámbito comprobados; la UI y el resto de CRUD quedan fuera de este incremento.
- S3 — Cierre: «Finalizar exige materias completas, sin horas faltantes o excedidas, y aula salvo `virtual_modular`. Ante incumplimiento conservar estado anterior.» Validar en la transacción contra las materias y asignaciones activas persistidas y auditar la transición de forma atómica. No implementar activación con avance de cohortes (T19).

- S4 — AC24/27: «Crear grupo o cambiarle ciclo requiere ciclo activo»; edición general de grupos abiertos solo por administración. Mantener la carrera y el estado fuera de esta operación.
- S5 — AC22/23: «Un coordinador puede reducir horas planeadas por debajo de las horas ya asignadas en su carrera, sujeto al estado del grupo.» Solo administración modifica el perfil específico de una materia; quitarlo restablece el uso de los requisitos generales. No editar materias de grupos cerrados.

- S6 — AC26: «Cuando el administrador elimine un grupo sin cohorte activa, querés que sus asignaciones se conserven como historial de solo lectura?» Respuesta: «sI». Impedir la baja con cohorte activa, conservar la asignación y sus horas sin computarla como activa, y permitir consulta por ámbito sin edición.

- S7 — «altas y bajas de materias en grupos existentes»: alta en carrera autorizada; baja lógica solo por administración; en ambos casos grupo abierto. Proteger asignaciones activas, conservar el historial y auditar.
- S8 — «la pantalla de planificación»: desde el panel local, consultar ciclos y grupos por carrera, preparar un grupo y gestionar materias según rol, estado y ámbito. Conservar el acceso al historial de AC26.

## Tasks

- P1 · S1–S3 · inline · Implementado y verificado. Riesgo 2 (controles de autorización) y 4 (transacciones); verificación independiente después de los checks propios. Previsión: ~330–420 líneas de implementación, pruebas y documentación. Sin PR/push.

- P2 · S4–S5 · inline · Implementado y verificado: API de edición y ajustes auditados, pruebas HTTP; riesgos 2 y 4. Misma unidad de edición y superficie transaccional; sin publicación.

- P3 · S6 · inline · Implementado y verificado: baja física con historial y auditoría atómicos. Riesgos 1, 2 y 4; verificación independiente.

- P4 · S7 · inline · Implementado y verificado; mutaciones transaccionales y pruebas de permisos (riesgos 2 y 4).
- P5 · S8 · inline · Completado: interfaz conectada a los comandos verificados, flujo probado en navegador y tablero actualizado. Entrega single-pr local; sin publicar.

## Log

- L1 — «Si me parece bien ya puedes implementar»
- Alcance aceptado en el turno anterior: «implementar la persistencia de ciclos y grupos e integrar la validación al cierre».
- Base de trabajo: T14 cerrado; se preserva la regla AC25 y sus cinco pruebas locales preexistentes.

- Verificación: RED HTTP 404 antes de implementar; GREEN con 1 flujo HTTP de emuladores, 39 pruebas unitarias, tipos, lint y build. Verificación independiente S1–S3 y pruebas de concurrencia verificadas; la finalización concurrente dejó exactamente un evento de auditoría.

- Entrega local: `96c642e`; evaluación nativa `under_budget`, revisión adicional no requerida. No se publicó ni desplegó.

- L2 — «Entonces continua con lo demas que falta». Siguiente unidad: edición de grupo y ajuste de horas/perfil en una materia existente.
- P2: RED HTTP 400 en lugar de 403 antes de implementar la edición. GREEN: 39 pruebas unitarias, 2 pruebas HTTP en emuladores, tipos, lint y build. Verificación independiente S1–S5 y seis carreras entre cierre y reducción de horas: un solo cambio y un solo evento por carrera.
- Pendiente AC26: la base anterior borraba las asignaciones al eliminar el grupo (migración inicial, líneas 142 y 184); RF-15 restringe el borrado físico al grupo y RF-22 exige conservar asignaciones canceladas. Confirmar la política de historial antes de implementar la baja.
- Entrega P2: `1cd44d2`; evaluación nativa de la unidad: `under_budget`. Sin despliegue ni publicación.

- L3 — «sI». Aprueba conservar las asignaciones como historial de solo lectura al borrar el grupo.
- P3: RED HTTP 400 en lugar de 403 antes de implementar la baja. GREEN: 39 pruebas unitarias, 3 de integración HTTP, tipos, lint y build. Verificación independiente: vínculo de cohorte inválido, grupo grande y asignación inválida rechazados sin cambios; segundo intento concurrente sin segunda auditoría; métodos de escritura al historial devuelven 405.
- Entrega P3: `3b984d8`; evaluación nativa alta (baja física). Revisión adicional autorizada y cerrada sin hallazgos (riesgo, resiliencia y fiabilidad). Sin correcciones ni publicación.

- L4 — «Bien continua para ya tenerlo cerrado». Cierre de T15; no incluye asignaciones de T16 ni despliegue.
- P4: RED HTTP 400 para el comando antes de su implementación. GREEN: alta y reactivación por ámbito, baja lógica solo por administración, denegaciones sin cambios y carreras con finalización/límite de 50 verificadas en emuladores.
- P4: commit local `57b9540`; la evaluación nativa pide consentimiento para revisión de la política de autorización.
- P5: interfaz implementada y verificada; falta registrar el commit y el cierre del tablero tras la decisión de revisión de P4. `/grupos` pasó de 404 a accesible con sesión; pruebas en Chromium 1366 × 900 y 390 × 844, sin desbordamiento y sin acceso a carrera ajena. Se ajustó la etiqueta del selector. Suite final: 39 unitarias, 5 HTTP y 1 de navegador; build, tipos y lint correctos. Una ejecución de la sonda se interrumpió al reiniciar el emulador; la repetición completa en emuladores limpios y la verificación independiente pasaron.

- Cierre de P4: revisión de `57b9540` autorizada por el usuario («1»). R1-001 reproducido: al reactivar, el registro nuevo perdía el perfil específico anterior. Corrección `8e7af7a`: la transacción conserva el perfil, verificado en el documento persistido y la respuesta HTTP. Validación dirigida aprobada y cierre de la revisión confirmado.
- Cierre de P5 y T15: 39/39 pruebas unitarias, 5/5 HTTP con emuladores, 1/1 recorrido Chromium de escritorio y móvil, tipos, lint y compilación aprobados tras la corrección. Entrega local, sin publicación. T16 queda sin iniciar.
- Entrega de P5: `240180a`. Evaluación nativa de la interfaz: `under_budget` (sin revisión adicional requerida). El hito puede probarse en Panel → Planificación de grupos.
