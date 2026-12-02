# Protocolo y lista de verificación de UAT institucional (T26 / D5)

Este documento guía la prueba de aceptación de usuario (**UAT**) que deben ejecutar los responsables institucionales antes de marcar **T26** como `Completed` y antes de autorizar la puesta en marcha (**T29**). Ninguna prueba automatizada sustituye la validación y firma humana.

## 1. Requisitos previos del ensayo local (`D5`)

1. Arrancar emuladores locales (`Terminal 1`):
   ```sh
   npm run emulators:start
   ```
2. Sembrar datos sintéticos limpios (`Terminal 2`):
   ```sh
   npm run seed:emulator -- --reset
   ```
3. Arrancar la aplicación local:
   ```sh
   npm run dev
   ```
4. Cuentas sintéticas de prueba (contraseña `DemoLocal123!`):
   - **Superadministrador:** `superadmin@demo.local`
   - **Administrador:** `admin@demo.local`
   - **Coordinador Sistemas (ISC):** `coord.isc@demo.local`
   - **Coordinador Derecho (DER):** `coord.der@demo.local`

## 2. Navegadores y dispositivos objetivo (`T02` / `AC40`)

- [ ] **Escritorio (prioritario):** Google Chrome actualizado (`≥ 1280 px`)
- [ ] **Escritorio (prioritario):** Microsoft Edge actualizado (`≥ 1280 px`)
- [ ] **Móvil:** Chrome en Android (`~390 px`, orientación vertical)
- [ ] **Móvil:** Safari en iOS (`~390 px`, orientación vertical)

## 3. Recorridos funcionales obligatorios (`D2–D5`, `AC01–AC40`, `AC04b`)

### 3.1 Identidad, sesión y control de módulos (`AC01–AC04b`)
- [ ] Iniciar sesión con `superadmin@demo.local`, verificar redirección a `/dashboard` y cierre de sesión limpio.
- [ ] Comprobar que sin sesión cualquier ruta protegida (`/dashboard`, `/reportes`, `/api/reportes/csv`) rechaza acceso sin mostrar datos ni encabezados CSV (`AC02`, `AC35`).
- [ ] Como `superadmin` en `/admin`: bloquear `Reportes y CSV` para el rol `Coordinador`, comprobar que `coord.isc@demo.local` queda bloqueado y luego habilitar la excepción individual `Permitir siempre` para ese usuario confirmando que el permiso por usuario prevalece (`AC04b`).
- [ ] Confirmar que `admin@demo.local` no puede editar, degradar ni desactivar a `superadmin@demo.local`.

### 3.2 Catálogos, docentes y recursos (`AC05–AC10`)
- [ ] Verificar en `/carreras` que las materias muestran `Clave` única por carrera y no muestran campo `Créditos` (`AC07`).
- [ ] Verificar en `/docentes` que un coordinador solo consulta docentes vinculados, visualiza carga total y desglose por coordinador sin ver grupos ajenos (`AC31`) y no puede cambiar el tope `maxHours`. Administración puede cambiarlo, sin bajarlo por debajo de las horas activas (`AC18`).
- [ ] Verificar en `/aulas` la gestión de aulas, plantillas, bloques base/personalizados y módulos `0 | 1 | 2` (`AC09–AC10`).

### 3.3 Planeación, asignaciones, conflictos y cohortes (`AC11–AC30`)
- [ ] En `/grupos`, crear grupo en ciclo activo, agregar materia y registrar una asignación válida.
- [ ] Intentar un cruce de docente, grupo o aula en mismo horario y módulo: confirmar rechazo con mensaje claro sin guardar cambios parciales (`AC11–AC13`).
- [ ] Intentar dos asignaciones en módulos `1` y `2` con fecha compartida: confirmar guardado con aviso visible (`AC15`).
- [ ] Editar y cancelar una asignación verificando liberación de carga y conservación del historial (`AC19–AC20`).
- [ ] Comprobar que un coordinador puede reducir horas planeadas bajo asignadas en `draft`/`review` (`AC22`), pero el cierre a `final` rechaza grupos incompletos o excedidos (`AC25`).
- [ ] En `/cohortes`, verificar historial manual, creación explícita de grupo inicial y exclusión de materias ya cursadas (`AC28–AC29`).
- [ ] En `/grupos → Ciclos escolares`, activar ciclo y ejecutar avance reanudable de cohortes sin duplicados (`AC30`).

### 3.4 Horarios, reportes, CSV y datos incompletos (`AC31–AC36`)
- [ ] En `/horarios`, comprobar vista general de solo lectura de **Horarios definidos** (`final`/`archived`) de toda la universidad por grupo y día, modo claro/oscuro y vista separada de **Horarios de trabajo** acotada por carrera (`AC32`).
- [ ] En `/reportes`, validar filtrado por grupo y descargar CSV confirmando las **10 columnas exactas** (`Ciclo,Carrera,Grupo,Modalidad,Turno,Materia,Docente,Dia,Hora,Aula`) y apertura segura en hoja de cálculo (`AC33–AC34`).
- [ ] En `/datos-incompletos`, validar concordancia de indicadores con los registros de prueba (`AC36`).

### 3.5 Accesibilidad y experiencia operativa (`DESIGN.md` / `K10`)
- [ ] Recorrer formularios principales únicamente con teclado (`Tab`, `Shift+Tab`, `Enter`, `Escape`).
- [ ] Comprobar legibilidad de textos, etiquetas, estados de error y ausencia de desbordamiento horizontal en teléfono móvil.

## 4. Registro de aceptación institucional (firma requerida para cerrar T26)

| Rol / Área | Responsable | Navegador / Dispositivo | Fecha | Resultado (`Aprobado` / `Con ajustes`) | Observaciones |
|---|---|---|---|---|---|
| Solicitante / Superadministrador | *Pendiente* | | | *Pendiente* | |
| Administración Académica (`admin`) | *Pendiente* | | | *Pendiente* | |
| Coordinación de Carrera (`coordinator`) | *Pendiente* | | | *Pendiente* | |

> **Criterio de cierre:** T26 pasa de `In Progress` a `Completed` en [TASKS.md](TASKS.md) una vez completada esta tabla con veredicto `Aprobado` y sin observaciones bloqueantes. Esta aprobación valida la aceptación funcional/operativa; el despliegue a producción requiere además completar **T27–T28** y autorización explícita en **T29**.
