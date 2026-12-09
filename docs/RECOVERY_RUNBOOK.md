# Runbook de respaldo, restauración y reversión (T28)

Procedimiento operativo para proteger los datos nuevos del **Sistema de Asignación de Clases (TUP)** y recuperar el servicio o los datos ante incidentes, cumpliendo el objetivo de presupuesto **$0** (sin activar backups nativos pagos, PITR ni clonación gestionada de Firestore).

> **Regla de oro:** nunca ejecutar ensayos de restauración ni pruebas destructivas contra el proyecto de producción. Todo ensayo corre en emuladores locales aislados (`npm run test:recovery:emulator`).

## 1. Objetivos y política de respaldo ($0)

| Parámetro | Línea base confirmada (T02 / RNF-10 / AC39) |
|---|---|
| **Mecanismo** | Exportación lógica portátil via Firebase Admin SDK (`scripts/backup-restore.ts`) en archivo `.json.gz` con manifiesto de conteos y checksum criptográfico **SHA-256**. |
| **Cadencia en semanas pico** | **Diaria** al cierre de jornada (noviembre, febrero/marzo y agosto/septiembre). |
| **Cadencia el resto del ciclo** | **Semanal** (viernes al cierre de jornada). |
| **RPO objetivo** | **≤ 24 horas** en semanas pico (hasta 7 días fuera de ventana pico). |
| **RTO objetivo** | **Mismo día hábil** (restauración manual verificada). |
| **Costo en cuota gratuita** | Un ciclo completo (~1 000–1 300 grupos, ~5 500–7 000 documentos totales) consume ~7 000 lecturas al exportar (< 15 % de la cuota diaria gratuita de 50 000 lecturas) y ~7 000 escrituras al restaurar (< 35 % de las 20 000 escrituras diarias gratuitas). **No usa Cloud Storage pago ni PITR.** |

## 2. Responsables

| Rol operativo | Responsabilidad | Titular nominal |
|---|---|---|
| **Responsable operativo de TI** | Ejecutar respaldos programados, resguardar copias cifradas fuera de la máquina de trabajo, ejecutar restauración de datos y reversión de App Hosting. | *Designar antes de T29* |
| **Administrador funcional (Coordinación Académica)** | Confirmar ventana de congelamiento durante incidentes, validar integridad de grupos/docentes/horarios tras restaurar y autorizar reapertura. | *Designar antes de T29* |
| **Segundo propietario del proyecto Firebase** | Respaldo de acceso a consola, credenciales y aprobaciones de emergencia. | *Designar antes de T29* |

## 3. Procedimiento de respaldo (exportación y verificación)

1. Autenticar la cuenta institucional con permiso de lectura de Firestore (`GOOGLE_APPLICATION_CREDENTIALS` o `gcloud auth application-default login`).
2. Exportar todas las colecciones a un archivo fechado:
   ```bash
   npm run backup:firestore -- --project=<PROJECT_ID> --out=./backups/tup-YYYY-MM-DD.json.gz
   ```
3. Verificar inmediatamente la integridad criptográfica (SHA-256, esquema, conteos y colecciones críticas):
   ```bash
   npm run verify:backup -- --in=./backups/tup-YYYY-MM-DD.json.gz
   ```
   Criterio de aceptación: salida JSON con `"ok": true`, `"warnings": []` y `"documentCount"` coherente con el ciclo activo.
4. Resguardar el archivo `.json.gz` en el almacenamiento institucional cifrado (nunca subir respaldos con datos reales a Git).

## 4. Procedimiento de restauración de datos

### Criterios para activar restauración
- Borrado accidental masivo o corrupción lógica que afecte asignaciones, grupos, catálogos o permisos (`userProfiles` / `coordinatorCareers`).
- Incidente tras un cambio de código que dejó documentos inconsistentes.

### Pasos
1. **Comunicar ventana de mantenimiento** a Coordinación Académica para detener nuevas ediciones.
2. **Verificar el respaldo seleccionado** antes de tocar la base destino:
   ```bash
   npm run verify:backup -- --in=./backups/tup-YYYY-MM-DD.json.gz
   ```
3. **Tomar un respaldo preventivo del estado dañado** (para diagnóstico posterior):
   ```bash
   npm run backup:firestore -- --project=<PROJECT_ID> --out=./backups/pre-restore-YYYY-MM-DD-HHMM.json.gz
   ```
4. **Ejecutar restauración** con las guardas fail-closed explícitas (`--confirm-restore` y `--allow-production` en entornos sin emulador, más `--wipe-existing` para eliminar documentos huérfanos posteriores al incidente):
   ```bash
   npm run restore:firestore -- \
     --in=./backups/tup-YYYY-MM-DD.json.gz \
     --project=<PROJECT_ID> \
     --confirm-restore=<PROJECT_ID> \
     --wipe-existing \
     --allow-production
   ```
   El script valida automáticamente el SHA-256 antes de escribir, restaura en lotes de 400 operaciones preservando tipos Firestore (`Timestamp`, `GeoPoint`, `DocumentReference`, `Bytes`) y comprueba que los conteos post-restauración coincidan exactamente por colección.
5. **Comprobaciones posteriores obligatorias**:
   - `GET /api/health/ready` responde `200` (`firestore: "ok"`, `auth: "ok"`).
   - Inicio de sesión con Google de una cuenta administradora y una coordinadora (verificar `userProfiles` y ámbitos en `coordinatorCareers`).
   - Revisar un grupo del ciclo activo en `/asignaciones`, un cuadro en `/horarios` y los totales en `/reportes`.
6. **Declarar recuperación completada** y registrar el incidente en bitácora operativa.

> **Nota sobre Firebase Auth:** las cuentas de Google viven en Firebase Auth y no requieren contraseñas locales. La restauración de Firestore recupera `userProfiles`, `coordinators`, `coordinatorCareers`, `coordinatorTeachers`, `systemBootstrap` y `systemConfig`, restableciendo inmediatamente los permisos y ámbitos de cada UID institucional.

## 5. Procedimiento de reversión de aplicación (App Rollback)

Cuando un despliegue en Firebase App Hosting introduce un defecto sin dañar los datos:

1. Identificar el commit estable anterior en `main` (`git log --oneline -n 10`).
2. Publicar un rollout manual apuntando al commit estable:
   ```bash
   firebase apphosting:rollouts:create <backend> --git-commit <sha-estable> --project <alias>
   ```
3. Si la versión fallida agregó reglas en `firestore.rules` o índices en `firestore.indexes.json` que deban revertirse:
   ```bash
   git checkout <sha-estable> -- firestore.rules firestore.indexes.json
   firebase deploy --only firestore:rules,firestore:indexes --project <alias>
   ```
4. Confirmar `/api/health/ready` (`200`), inicio de sesión en `/login` y ausencia de `jsonPayload.event="request-error"` en Logs Explorer.

## 6. Evidencia del ensayo aislado (T28 / AC39)

El ensayo automatizado se ejecuta en emuladores locales aislados con:

```bash
npm run test:recovery:emulator
```

Qué valida cada ejecución (`tests/integration/recovery-rehearsal.integration.ts`):
1. Sembrado limpio de datos sintéticos (`scripts/seed-emulator.ts`).
2. Exportación lógica `.json.gz` y verificación SHA-256 (`warnings: []`).
3. Bloqueo fail-closed cuando falta `--confirm-restore=<projectId>`.
4. Incidente destructivo simulado: borrado completo de `assignments`, `groups`, `userProfiles` y `coordinatorCareers`, más inyección de un documento espurio (`careers/rogue-after-incident`).
5. Restauración completa con `--wipe-existing`.
6. Verificación de conteos idénticos en todas las colecciones, eliminación del documento espurio, integridad referencial (`assignments → groups → careers/academicCycles`, `coordinatorCareers → userProfiles/careers`) y preservación de roles (`admin`, `coordinator`).

### Último ensayo observado

- **Fecha:** 2026-12-09
- **Entorno:** emuladores aislados de Firebase Auth y Cloud Firestore (`demo-sistema-asignacion`), nunca producción.
- **Resultado:** `T28_PASS` — **319 documentos** en **28 colecciones** exportados (`.json.gz`), verificados con SHA-256 sin advertencias y restaurados tras borrado destructivo e inyección de documento espurio en **583 ms**.
- **Pruebas complementarias:** `npm run typecheck`, `npm run lint` y `npm test` (`20/20` archivos, `103/103` pruebas, incluidas 3 pruebas unitarias de integridad y guardas en `tests/unit/backup-bundle.test.ts`).
