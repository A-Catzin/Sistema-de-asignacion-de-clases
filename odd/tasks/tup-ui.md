# Renovación visual institucional del TUP
Base: `d409de1` · Rama: `feat/tup-ui` · Entrega: `ask-on-risk` · Pronóstico: menos de 400 líneas de autoría.
Verificación: Chromium en entorno sintético, pruebas Vitest, ESLint y typecheck. No desplegar.

## Specs

- **S1.** «te prepare un md de design para que puedas mejorar todas las paginas»: aplicar la [guía del TUP](../../docs/desing.md) a la app existente, conservando rutas, estados y reglas.
- **S2.** «ahi te puse el logo para que tambien lo agregues en la app»: mostrar el archivo original con proporción original, fondo legible y texto alternativo.
- **S3.** «otra cosa en el login recuerda que lo vamos a cambiar por auth de google para no tener que gestionar contraseñas y asi»: registrar Google como entrega futura. Conservar el acceso con cuentas de prueba en esta entrega.

## Tasks

- **UI1** · S1–S3 · Inline, unidad acoplada por estilos y estructura compartidos; exploración delegada · comprobado en Chromium, Vitest, ESLint y TypeScript; Google Auth queda fuera de esta entrega.

## Log

- **L1.** «Ok ya lo verifique y tenemos el esqueleto funcional solo falta darle forma para eso te prepare un md de design para que puedas mejorar todas las paginas, usa las skills que creas necesarias como ui-ux, impecable, etc por favor tambien ahi te puse el logo para que tambien lo agregues en la app»
- **L2.** «Si y otra cosa en el login recuerda que lo vamos a cambiar por auth de google para no tener que gestionar contraseñas y asi»
- **L3.** Capturas base Chromium en 1440 y 390 px: no había marca compartida; se observó desbordamiento en Carreras a 390 px. Una barra blanca con logo, un lienzo gris claro y encabezados de trabajo con jerarquía común aportan identidad sin rehacer los flujos. El panel organiza los módulos autorizados como puntos de entrada; el tema oscuro queda acotado a Horarios.

- **L4.** RED: el navegador no encontró el logo en Acceso, Panel y Docentes. GREEN: marca cargada y sin desbordamiento de página en 12 rutas a 1440, 1024, 390 y 320 px mediante comprobaciones de Chromium. El ajuste posterior de Carreras se verificó a 320 px. Los tres recorridos E2E pasaron en emuladores aislados (6 pruebas); la revisión de accesibilidad se repitió sobre la compilación final. Vitest 70/70; ESLint y typecheck sin errores. Sin cambios de autenticación, datos, ni despliegue.

- **L5.** UI1 implementado en `6c94716`. Evaluación nativa: `medium / under_budget`; no se inició revisión nativa.
