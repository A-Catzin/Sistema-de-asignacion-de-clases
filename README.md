# Sistema de asignación de clases

Aplicación web para la coordinación académica. Organiza ciclos, cohortes y grupos; asigna docentes, horarios y aulas; y detecta conflictos de horarios, perfiles y carga docente.

## Funcionalidades

- Gestión de carreras, materias, docentes, coordinadores y aulas.
- Planificación de grupos, horarios y asignaciones de docentes.
- Consulta del desglose de carga docente, reportes y exportación CSV.
- Acceso por roles de coordinador, administrador y superadministrador, con auditoría de cambios relevantes.

## Tecnologías

Next.js, React y TypeScript para la aplicación; Tailwind CSS y Zod para la interfaz y validación; Firebase Auth y Cloud Firestore para autenticación y datos; Vitest y Playwright para las pruebas. Las versiones y los comandos están en [`package.json`](package.json).

## Inicio local

Se requiere Node.js 22, npm, Java 21 y Firebase CLI. Consulta la [guía de arranque local](docs/LOCAL_DEV.md) para preparar los emuladores y verificar los requisitos.

Desde la raíz del repositorio:

```bash
npm ci
test -f .env.local || cp .env.emulator.example .env.local
```

Si ya existe `.env.local`, comprueba que apunte al proyecto de demostración y a los emuladores antes de iniciar. La [plantilla](.env.emulator.example) solo contiene valores sintéticos; no guardes credenciales ni uses datos institucionales en la demo.

1. **Terminal 1:** ejecuta `npm run emulators:start`.
2. **Terminal 2:** ejecuta `npm run dev` y abre [http://127.0.0.1:3000](http://127.0.0.1:3000).
3. Para probar el inicio de sesión, ejecuta `npm run seed:emulator` con los emuladores activos y usa las cuentas sintéticas de la [guía de arranque local](docs/LOCAL_DEV.md).

## Comprobaciones

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

Para integración y pruebas de navegador, consulta los requisitos y precauciones de `npm run test:quality:emulator` en la [guía local](docs/LOCAL_DEV.md#comandos-de-calidad-y-pruebas).

## Documentación

- [Requisitos del sistema (SRS)](docs/SRS.md).
- [MVP y entregables](docs/MVP.md).
- [Arquitectura](docs/ARCHITECTURE.md).
- [Estado de implementación](docs/TASKS.md).
