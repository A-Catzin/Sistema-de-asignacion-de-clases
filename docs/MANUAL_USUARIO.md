# Manual de Usuario — Sistema de Asignación de Clases

Plataforma académica del **Tecnológico Universitario Playacar (TUP)** para administrar catálogos institucionales, planificar grupos por ciclo escolar, asignar docentes sin choques de horario y generar cuadros oficiales en sus modalidades **Escolarizado**, **Modular**, **Virtual** y **Maestrías**.

## 1. Roles y permisos del sistema

El acceso se controla por cuenta institucional de Google y por el rol asignado por Administración. Ningún usuario sin aprobación previa puede consultar ni modificar información.

\anchos{3.9|6.6|5.09}
| Rol | Qué puede hacer | Alcance |
|---|---|---|
| **Superadministración** | Todo lo de Administración más control de módulos habilitados por rol o usuario, configuración inicial y auditoría global. | Todas las carreras y ciclos. |
| **Administración** | Aprobar o rechazar solicitudes de acceso, gestionar usuarios, activar ciclos escolares, administrar aulas y plantillas de horario, y operar todos los catálogos. | Todas las carreras y ciclos. |
| **Coordinación Académica** | Registrar e importar/exportar docentes, materias y grupos; gestionar cohortes; asignar clases en sus grupos; consultar horarios y exportar reportes. | Solo sus carreras asignadas (consulta de cruces docentes en vista general). |

## 2. Ruta rápida de operación por ciclo

1. **Ingresar con Google:** entrar en `/login` con cuenta institucional autorizada.
2. **Verificar el ciclo activo:** confirmar en el panel principal que el ciclo escolar vigente esté activo.
3. **Preparar catálogos:** revisar o cargar por CSV carreras, materias, docentes, aulas y plantillas.
4. **Crear grupos y materias del ciclo:** registrar grupos en `/grupos` (o en lote desde CSV).
5. **Asignar clases sin choques:** abrir `/asignaciones`, elegir grupo o docente y asignar bloques horarios.
6. **Validar y emitir horarios:** revisar `/datos-incompletos`, aprobar grupos a estado **Final** y exportar cuadros oficiales en `/horarios` o reportes en `/reportes`.

\pagebreak

## 3. Acceso al sistema

### Inicio de sesión con Google

1. Abrir la dirección pública de la plataforma. El sistema dirige automáticamente a la pantalla de acceso (`/login`).
2. Hacer clic en el botón **Google** y elegir la cuenta institucional del TUP.
3. Si la cuenta ya está habilitada, el sistema abre el **Panel principal** (`/dashboard`).

![Pantalla institucional de inicio de sesión con acceso mediante Google](images/manual/01-login.png){ancho=12.2}

### Solicitud de acceso para cuentas nuevas

Si es la primera vez que ingresa con su cuenta de Google y todavía no tiene perfil asignado:

1. El sistema muestra su correo y el botón **Solicitar acceso**.
2. Hacer clic en **Solicitar acceso** para enviar la petición a la bandeja de Administración.
3. Una vez que Administración apruebe su cuenta y le asigne rol y carreras, volver a iniciar sesión con Google.

> **Nota de seguridad:** si su sesión expira o un administrador cambia sus permisos, el sistema cierra la sesión automáticamente y muestra un aviso en `/login` para que vuelva a ingresar con los permisos actualizados.

\pagebreak

## 4. Panel principal

Al ingresar, el **Panel principal** (`/dashboard`) muestra su nombre, rol activo, el selector de tema (claro u oscuro) y el directorio de módulos habilitados para su perfil.

![Panel principal con directorio de módulos según el rol del usuario](images/manual/02-dashboard.png){ancho=14.5}

Desde la barra superior puede:

- Volver en cualquier momento al panel principal haciendo clic en el logotipo del **TUP**.
- Cambiar entre **modo claro** y **modo oscuro** con el botón ubicado en la esquina superior derecha.
- Cerrar sesión de forma segura desde el panel principal.

\pagebreak

## 5. Administración (solo Administración y Superadministración)

El módulo **Administración** (`/admin`) centraliza la operación global de la plataforma:

- **Solicitudes de acceso:** revisar cuentas de Google pendientes, elegir el rol (**Coordinación**, **Administración** o **Superadministración**) y aprobar o rechazar el ingreso.
- **Usuarios y ámbitos:** activar o desactivar cuentas y definir qué carreras administra cada coordinador.
- **Ciclos escolares:** crear ciclos, configurar fechas predeterminadas de Módulos 1 y 2, y activar el ciclo vigente.
- **Acceso a módulos (Superadministración):** habilitar o restringir módulos específicos por rol o usuario.
- **Auditoría:** consultar el registro histórico de acciones relevantes con filtros por tipo de evento y fecha.

![Módulo de Administración para gestión de usuarios, solicitudes y ciclos escolares](images/manual/03-admin.png){ancho=14.5}

\pagebreak

## 6. Catálogos académicos y carga CSV

Los catálogos pueden capturarse uno por uno en pantalla o en lote mediante archivos **CSV** (descargando primero la plantilla oficial del módulo). El sistema evita duplicados automáticamente entre coordinaciones.

### Carreras, materias y perfiles docentes

En **Carreras y oferta académica** (`/carreras`) se administran:

- **Perfiles docentes:** áreas de especialidad requeridas por las materias.
- **Carreras:** clave institucional y nombre oficial de cada licenciatura o posgrado.
- **Materias:** clave única por carrera, nombre, cuatrimestre, horas semanales requeridas y perfiles docentes compatibles.
- **Carga y descarga CSV:** permite subir materias en lote o exportar el catálogo filtrado a Excel/CSV.

![Módulo de Carreras, oferta académica y gestión de materias](images/manual/04-carreras.png){ancho=14.5}

\pagebreak

### Docentes y carga horaria

En **Docentes** (`/docentes`) cada coordinador y administrador puede:

- Dar de alta docentes con nombre completo, correo de contacto, tope máximo de horas semanales y perfiles docentes.
- Consultar la carga horaria actual del docente en el ciclo activo frente a su tope semanal.
- Importar docentes masivamente desde CSV o descargar el padrón completo en CSV.

![Módulo de Docentes con control de perfiles y carga horaria semanal](images/manual/05-docentes.png){ancho=14.5}

\pagebreak

### Aulas y plantillas de horario

En **Aulas y horarios base** (`/aulas`), **Administración** configura los recursos compartidos de toda la institución:

- **Aulas:** nombre o clave del salón/laboratorio, capacidad y estado activo.
- **Plantillas de horario:** bloques oficiales de cada modalidad y turno (**Escolarizado Matutino**, **Escolarizado Vespertino**, **Modular**, **Virtual** y **Maestrías**), incluyendo recesos y duración exacta de cada sesión.

![Módulo de Aulas y plantillas de bloques horarios institucionales](images/manual/06-aulas.png){ancho=14.5}

\pagebreak

## 7. Grupos y cohortes

### Grupos del ciclo activo

En **Grupos** (`/grupos`) se organizan los grupos que operan durante el ciclo escolar vigente:

1. Seleccionar carrera, modalidad, turno, plantilla de horario y aula base (si aplica).
2. Asociar las materias que cursará el grupo durante el ciclo.
3. Avanzar el estado del grupo conforme progresa la planeación:

\anchos{3.2|12.39}
| Estado | Significado operativo |
|---|---|
| **Borrador (`draft`)** | Planeación editable, visible solo para su coordinación y administración. |
| **Revisión (`review`)** | En validación antes de cierre; mantiene aislamiento por coordinación. |
| **Final (`final`)** | Horario oficial aprobado; visible en consulta general de solo lectura para toda la institución. |
| **Archivado (`archived`)** | Grupo cerrado de un ciclo anterior; disponible para consulta histórica. |

![Módulo de Grupos con filtros por carrera, estado y carga CSV](images/manual/07-grupos.png){ancho=14.5}

\pagebreak

### Cohortes e historial académico

En **Cohortes** (`/cohortes`) se da seguimiento a cada generación de estudiantes a lo largo de los cuatrimestres, registrando las materias ya cursadas para evitar repetir asignaturas en ciclos posteriores.

![Módulo de Cohortes e historial de materias por generación](images/manual/08-cohortes.png){ancho=14.5}

\pagebreak

## 8. Asignación de clases sin choques

El módulo **Asignaciones** (`/asignaciones`) es el tablero principal de operación semanal. Ofrece dos vistas complementarias:

- **Vista por grupo:** muestra el cuadro semanal completo (**Turno Matutino**, **Turno Vespertino** y **Sábado · Modular y Posgrado**) para asignar o editar materia, docente y aula en cada bloque.
- **Vista por docente:** muestra **todas las clases activas del docente en la institución** (incluidas las de otras carreras en modo solo lectura) para evitar empalmes antes de asignar.

![Tablero interactivo de Asignaciones con detección automática de choques](images/manual/09-asignaciones.png){ancho=10.5}

### Validaciones automáticas en cada movimiento

Al guardar una asignación, el servidor verifica automáticamente y bloquea cualquier inconsistencia:

- **Choque de docente:** un docente no puede impartir dos clases en el mismo día y bloque horario.
- **Choque de aula:** un aula física no puede ocuparse por dos grupos distintos en el mismo bloque.
- **Tope semanal del docente:** advierte o impide superar el límite de horas semanales configurado.
- **Perfil docente:** verifica compatibilidad entre los perfiles del docente y los requisitos de la materia.

\pagebreak

## 9. Horarios oficiales y exportación

En **Horarios** (`/horarios`) cualquier usuario autenticado puede consultar los cuadros horarios institucionales ya definidos (**Final** o **Archivado**) y los borradores dentro de su ámbito de coordinación.

![Consulta de cuadros oficiales de horarios del TUP con exportación a PDF y Excel](images/manual/10-horarios.png){ancho=14.5}

### Formatos de descarga disponibles

- **Exportar PDF:** genera el cuadro horario con formato oficial del Tecnológico Universitario Playacar listo para imprimir o compartir con docentes y alumnos.
- **Exportar Excel (`.xlsx`):** genera la hoja de cálculo editable manteniendo la estructura de bloques, recesos, docentes y aulas.

\pagebreak

## 10. Reportes y auditoría de datos incompletos

### Reportes por ciclo y descarga CSV

En **Reportes** (`/reportes`) se consultan indicadores agregados acotados al **ciclo escolar seleccionado** (el ciclo activo aparece elegido por defecto):

- Resumen de grupos por estado, cobertura de materias asignadas y carga docente por carrera.
- Descarga inmediata en formato **CSV** compatible con Microsoft Excel (codificación UTF-8 con BOM).

![Módulo de Reportes acotados por ciclo escolar con descarga en CSV](images/manual/11-reportes.png){ancho=14.5}

\pagebreak

### Datos incompletos

Antes de finalizar un ciclo o publicar horarios, revisar **Datos incompletos** (`/datos-incompletos`). Este módulo detecta automáticamente pendientes en el ciclo activo:

- Grupos sin materias asociadas o con horas semanales sin cubrir.
- Materias sin perfil docente definido o docentes sin perfiles asignados.
- Grupos que permanecen en borrador próximos al inicio de clases.

![Auditoría de Datos Incompletos para detectar pendientes antes de publicar horarios](images/manual/12-datos-incompletos.png){ancho=14.5}

\pagebreak

## 11. Solución rápida de problemas frecuentes

\anchos{5.2|10.39}
| Situación | Qué hacer |
|---|---|
| Al entrar con Google dice que no tiene acceso | Hacer clic en **Solicitar acceso** y avisar a Administración para que apruebe su correo y le asigne rol y carreras. |
| No aparece un módulo en el Panel principal | Verificar con Superadministración o Administración que el módulo esté habilitado para su rol y cuenta. |
| No puede editar una materia en la vista por docente | Las clases de otras carreras se muestran en **solo lectura** para prevenir choques; solo puede editar clases de sus propias carreras. |
| Un grupo no aparece en la consulta general de `/horarios` | Comprobar en `/grupos` que su estado haya cambiado de **Borrador** o **Revisión** a **Final**. |
| Error al importar un archivo CSV | Descargar la plantilla CSV del mismo módulo, verificar que las columnas mantengan sus encabezados exactos y guardar en UTF-8. |
| La sesión se cerró inesperadamente | Iniciar sesión nuevamente con Google en `/login`; esto ocurre por vencimiento normal de sesión o actualización de permisos. |

## 12. Soporte y contacto

Para solicitudes de acceso, creación de aulas, activación de nuevos ciclos escolares o reporte de incidencias técnicas, comunicarse con **Administración** o el área de **Coordinación Académica del Tecnológico Universitario Playacar**.
