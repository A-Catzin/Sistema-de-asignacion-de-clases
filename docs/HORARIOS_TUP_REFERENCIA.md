# Cuadros horarios del Tecnológico Universitario Playacar (TUP)

**Documento de referencia.** Transcripción de seis plantillas horarias institucionales. Sirve para consultar los bloques de clase; no es un horario publicado de grupos ni confirma qué plantilla está vigente para un ciclo, carrera o sede.

## Escolarizado

Los cuadros indican **cuatrimestral**, se repiten de **lunes a viernes** y tienen campos para carrera y aula. No muestran una columna de sábado.

| Elemento | Escolarizado (mañana) | Escolarizado vespertino |
| --- | --- | --- |
| Primer bloque | 08:00–09:30 | 15:00–16:30 |
| Receso | Entre 09:30 y 10:00 | Entre 16:30 y 17:00 |
| Segundo bloque | 10:00–11:30 | 17:00–18:30 |
| Tercer bloque | 11:30–13:00 | 18:30–20:00 |

El rótulo **RECESO** aparece en ambos cuadros. Las horas de inicio y fin del receso se deducen de los bloques contiguos; la fila de receso no las imprime.

## Cómo aplicar la plantilla a un grupo

La plantilla fija los días, los bloques, su orden y los recesos. El horario del grupo solo llena las celdas que tienen una asignación con la materia y el docente. El encabezado del grupo puede indicar la carrera, la clave del grupo, el aula y el periodo, como en el ejemplo institucional.

**Si un grupo no ocupa un bloque de su plantilla, la celda queda vacía.** No se elimina la fila ni la columna, no se recorre otra clase para llenar el hueco y no se inventa una asignación. El receso se mantiene identificado por separado.

En el ejemplo escolarizado vespertino compartido, el miércoles de **18:30–20:00** queda sin clase, pero el bloque permanece en su lugar:

| Bloque | Lunes | Martes | Miércoles | Jueves | Viernes |
| --- | --- | --- | --- | --- | --- |
| 18:30–20:00 | Clase | Clase | | Clase | Clase |

Este criterio corresponde al **formato del horario**; no cambia las validaciones para cerrar un grupo.

## Modular

Los cuadros separan **Módulo 1** y **Módulo 2**, pero no imprimen días ni fechas. Cada fila conserva solo los bloques rotulados en la imagen.

| Cuadro | Módulo 1 | Módulo 2 |
| --- | --- | --- |
| Modular | 08:00–09:30; 10:00–11:30; 11:30–13:00 | 08:00–09:30; 10:00–11:30 |
| Modular vespertino | 14:00–15:30; 16:00–17:30; 17:30–19:00 | 14:00–15:30; 16:00–17:30 |
| Modular virtual | 08:00–09:30; 09:45–11:15; 11:30–13:00 | 08:00–09:30; 09:45–11:15; 11:30–13:00 |

- **Modular:** se ve un «7» en la esquina superior derecha, sin etiqueta; no se interpreta.
- **Modular vespertino:** la tercera celda del Módulo 2 no lleva hora. No se completa con el horario del Módulo 1.
- **Modular virtual:** el cuadro indica **Aula: virtual**. Los bloques están separados por pausas de 15 minutos que no están rotuladas como receso.

## Maestrías

El cuadro indica **Aula: virtual** y no imprime días ni fechas.

| Ubicación en el cuadro | Bloque |
| --- | --- |
| Columna Módulo 1 | 14:30–16:30 |
| Columna Módulo 2 | 14:30–16:30 |
| Fila inferior que abarca las dos columnas | 17:00–19:00 |

El bloque de **17:00–19:00** aparece una sola vez en una fila combinada. La imagen no aclara si se imparte en ambos módulos, en fechas específicas o con otra regla; se conserva separado hasta confirmarlo.

## Fuentes y uso

Las fuentes están en `Migracion/referencia/assets/`. Se transcribieron los seis PNG; los WebP con sufijo `_re` son variantes del mismo cuadro, no plantillas adicionales.

| Plantilla | Imagen fuente |
| --- | --- |
| Escolarizado (mañana) | `CUADRO ESCOLARIZADO.png` |
| Escolarizado vespertino | `CUADRO ESCOLARIZADO VESPERTINO.png` |
| Modular | `CUADRO MODULAR.png` |
| Modular vespertino | `CUADRO MODULAR VESPERTINO.png` |
| Modular virtual | `CUADRO MODULAR VIRTUAL.png` |
| Maestrías | `CUADRO MAESTRIAS.png` |

Se normalizaron las horas a formato de 24 horas (`HH:MM`). Antes de cargar estos bloques al sistema, confirmar con Coordinación Académica la vigencia de cada cuadro, los días y fechas de los módulos, y la aplicación de la fila combinada de Maestrías.
