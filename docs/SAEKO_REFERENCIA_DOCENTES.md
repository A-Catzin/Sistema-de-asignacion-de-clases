# Referencia Saeko: Asignación, cambio y baja de docentes en clases

Documento de referencia para una futura funcionalidad de integración o exportación hacia **Saeko** relacionada con la gestión de docentes en clases (agregar, cambiar/suplir o quitar docentes).

> **Alcance y límite de esta referencia:** Saeko no publica abiertamente el esquema exacto de sus formularios administrativos internos, plantillas CSV/Excel ni la especificación detallada de su API REST (esa documentación reside detrás del acceso institucional en el Portal Administrativo / `ayuda.saeko.io`). Los campos listados abajo corresponden a lo verificable en documentación pública y deben contrastarse con una plantilla o pantalla real de la institución antes de implementar.

## Resumen por operación

| Operación | Módulo habitual en Saeko | Datos principales requeridos | Efecto esperado |
| --- | --- | --- | --- |
| Alta previa del docente (prerrequisito) | Personal / Catálogo de Docentes | Nombre completo, apellidos, correo institucional, CURP/RFC, número de empleado (`id_personal`), rol/permisos | Habilita al docente para ser asignado y acceder al Portal Docente / SSO |
| Agregar docente a una clase | Control Escolar → Grupos / Cursos / Horarios | Ciclo escolar, plan de estudios/carrera, asignatura, grupo (grado, sección, turno, cupo), horario (días, hora inicio/fin), aula/espacio y docente del catálogo | Vincula al docente a la clase y la refleja en su Portal Docente y horarios |
| Cambiar docente (titular o suplencia) | Detalle de la clase / carga académica | Identificador de la clase (ciclo + grupo + asignatura) y nuevo docente del catálogo | Reemplaza al titular conservando alumnos, estructura y avance; registra historial de cambios |
| Quitar docente de una clase | Detalle de la clase / grupo | Identificador de la clase (ciclo + grupo + asignatura) y acción de desvinculación | Deja la clase sin docente titular o lista para reasignación |

## Campos por bloque de datos

### 1. Catálogo de docentes (Personal)
- `nombre` / `nombres`
- `apellido_paterno`, `apellido_materno`
- `email` / correo institucional (clave para acceso y SSO)
- `curp` / `rfc` (identificador normativo)
- `numero_empleado` o `id_personal` (clave interna)
- Rol y permisos en el portal

### 2. Clase, grupo y horario
- `ciclo_escolar` (periodo lectivo activo)
- `oferta_educativa` / `carrera` / plan de estudios
- `materia` / `asignatura` (nombre o clave exacta existente en Saeko)
- `grado`, `grupo` (sección) y `turno`
- `cupo` / capacidad máxima de alumnos
- `dia_semana`, `hora_inicio`, `hora_fin` (formato 24h)
- `aula` / espacio físico (nombre exacto del catálogo de aulas)

### 3. Reglas operativas relevantes para una futura exportación/integración
- **Codificación:** archivos CSV en `UTF-8` para preservar acentos y `ñ`.
- **Integridad referencial:** nombres o claves de materias, grupos, aulas y docentes deben coincidir exactamente con los registros existentes en Saeko.
- **Trazabilidad:** los cambios de docente quedan registrados en el historial de cambios cuando se realizan desde perfiles administrativos autorizados.

## Brechas a validar antes de implementar

- [ ] Obtener una plantilla CSV/Excel oficial descargada desde el Portal Administrativo de Saeko de la institución (encabezados exactos y orden de columnas).
- [ ] Confirmar qué identificador único usa la institución para cruzar docentes entre este sistema y Saeko (`email`, `numero_empleado`, `CURP` o `RFC`).
- [ ] Confirmar si la operación se hará mediante **exportación manual (CSV/Excel)** o mediante **API REST de Saeko** (requiere credenciales OAuth2/JWT y especificación de endpoints).
- [ ] Verificar si las materias, grupos y aulas de este sistema ya tienen claves compatibles con Saeko o si se requiere una tabla de equivalencias.

## Siguiente paso

Cuando se decida iniciar esta funcionalidad, adjuntar las plantillas reales o capturas del Portal Administrativo de Saeko para cerrar el mapeo exacto de campos y definir la especificación técnica.
