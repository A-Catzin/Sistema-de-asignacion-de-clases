# T18 — Cohortes e historial de materias
Rama: feat/t18-cohortes · Base: 09fbf80 · Entrega local por unidades relacionadas; sin publicar.
Verificación: HTTP con emuladores, Vitest, tipos, lint y navegador para la interfaz.

## Specs

- S1 — «Alcance/carrera/cuatrimestre, historia manual y materias cursadas; evitar incompatibilidad con materias activas» (T18). Administrador y coordinador pueden crear y consultar cohortes en su ámbito; completar y archivar son exclusivos de administración.
- S2 — «Corrección manual de historial solo afecta entradas sin grupo; conserva histórico vinculado, exige carrera compatible y cuatrimestre anterior, deduplica y audita altas/bajas» (AC29). La corrección en cohorte activa se permite al coordinador de su carrera conforme a S14; fuera del estado activo, solo a administración.
- S3 — «Grupo inicial de cohorte exige cohorte activa y misma carrera/modalidad/turno; rechazar materias ya cursadas añadidas de nuevo. Cohorte sin grupo inicial no se inicializa por inferencia» (AC28). El avance por activación de ciclo queda en T19.

## Tasks

- A1 · S1–S2 · inline · Implementado y verificado en emuladores (`7cc5a48`): creación, consulta, estado y corrección manual de historial por HTTP. Riesgos 1, 2 y 4: historial persistido, autorización y concurrencia.
- A2 · S3 · inline · Implementado y verificado en emuladores (`48462ac`): vínculo inicial atómico e invariantes con materias del grupo. Riesgos 2 y 4: autorización y concurrencia.
- A3 · S1–S3 · inline · Implementado y verificado: interfaz integrada, ámbito de lectura, estados y navegador. Riesgo 2: lectura de historial según carrera.

## Log

- L1 — «Si continua».

- L2 — RED: ruta inexistente (404 en vez de 403). GREEN: el caso HTTP T18 pasó incluidas dos sustituciones distintas y ocho idénticas en paralelo; estas últimas dejan una sola auditoría. Verificación independiente sin bloqueo; el caso inicial T15 exige un ciclo activo inexistente al arrancar y falló en emuladores ya poblados (17/18 de base). Tipos, lint y 39/39 unitarias correctos. A2 y A3 pendientes.

- L3 — Revisión adicional A1 aprobada y confirmada por acuse exacto. A2: RED: la creación sin validar cohorte devolvía 400 en vez de 409 para carrera incompatible. GREEN: confirma un solo grupo inicial, conserva el historial y evita que la misma materia quede a la vez cursada y activa. Verificador independiente: rechazo sin efectos parciales; salida equivalente a 7cc5a48 para grupos sin vínculo (campo omitido o nulo), materias duplicadas y ciclo inexistente.

- L4 — Revisión A2 aprobada y confirmada por acuse exacto. A3 RED sin enlace y luego envío nativo por falta de hidratación; GREEN después de habilitar los formularios de cohorte al estar hidratados. HTTP completo 20/20 en emuladores limpios (incluye T15), Chromium 2/2, Vitest 39/39, tipos, lint y compilación Webpack. Verificador independiente confirmó ámbito, edición manual y estados. T19 queda pendiente; no se publicó.

- L5 — A3: `8aec77e` recibió aprobación nativa en permisos y fiabilidad, sin hallazgos; el acuse exacto cerró la revisión. Entorno temporal de pruebas detenido; no se publicó.
