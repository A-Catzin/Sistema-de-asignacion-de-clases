# T20 — Navegación, paneles y consulta de horarios
Rama: feat/t20-horarios · Base: 7d71ee0 · Desarrollo local; no publicar.
Verificación: HTTP y Chromium en emuladores, Vitest, tipos, lint y compilación.

## Specs

- S1 — «vista general de solo lectura de horarios definidos (`final`/`archived`) de toda la universidad por grupo y día incluyendo `Clave` de materia y fechas de módulo aplicables (sin `Créditos`)». No abrir grupos de trabajo, históricos de baja ni datos administrativos ajenos (RF-04/28, AC04/23/32).
- S2 — «Consultar horarios por grupo, docente y aula dentro del ámbito autorizado para trabajo (`draft`/`review`)» (RF-28). Carga activa y desglose de docencia compartida por coordinador sin acceso a registros ajenos (RF-27/AC31).
- S3 — «Reusar primitivas y tokens»; «tema claro/oscuro, estados de carga/error/vacío y accesibilidad; corregir aliases CSS con prueba» (T20).

## Tasks

- A1 · S1 · inline · Implementado y verificado (`d87e7d2`): consulta de horarios definidos y pruebas de aislamiento; riesgo 2.
- A2 · S2 · inline · Implementado y verificado (`fd06eae`): consulta de trabajo por recursos, aislamiento por carrera y regresión de carga docente. Riesgo 2. La navegación visible se integra en A3.
- A3 · S1–S3 · inline · Implementado y verificado: vistas, navegación, temas y regresión de navegador.

## Log

- L1 — «Si vamos a seguir».

- L2 — A1 RED: ruta ausente (404 en vez de 401). GREEN: HTTP 1/1, incluyendo paginación, acceso inter-carrera final/archivado, rechazo de borradores/revisión/bajas, inactivos, ausencia de datos privados/Créditos y lectura sin cambios en datos ni auditoría. Verificación independiente y repetición del probe correctas. Vitest 39/39, tipos y lint. A2 y A3 siguen pendientes.

- L3 — A1 (`d87e7d2`): revisión adicional aprobada en acceso entre carreras y fiabilidad, sin hallazgos. Acuse exacto confirmado. No se publicó; A2 y A3 siguen pendientes.

- L4 — A2: RED por ruta ausente; GREEN 2/2 HTTP T20. Grupo, docente y aula revalidan carrera y estado del grupo, incluso con una asignación que almacena una carrera inconsistente. El docente vinculado conserva totales y desglose (AC31 1/1) sin acceso al horario de trabajo ajeno. Verificación independiente 2/2 y 10 comparaciones de la proyección A1 iguales a la base; probe repetido. Vitest 39/39, tipos y lint. La interfaz sigue pendiente.

- L5 — Revisión A2 aprobada en permisos y fiabilidad; acuse exacto confirmado. A3: RED sin el enlace Horarios, GREEN 4/4 Chromium. Consulta definida en escritorio claro y móvil oscuro, persistencia del tema, filtros y vacío, rechazo de acceso al grupo en revisión, consulta de trabajo y aliases de texto/bordes comprobados. 39/39 unitarias, tipos, lint y build Webpack. No se desplegó.

- L6 — A3: commit `a357bcc`. Evaluación nativa `under_budget` sin revisión adicional. Se detuvo el entorno aislado de pruebas.
