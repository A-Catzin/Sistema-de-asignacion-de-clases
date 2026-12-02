# Matriz de brechas de privacidad del sistema de asignación de clases

**Para revisión del Tecnológico Universitario Playacar (TUP).** Recomendación: mantener las pruebas con datos sintéticos hasta que la institución valide el aviso aplicable y los controles para un piloto con datos reales.

> **Nota de revisión:** Documento de diagnóstico interno, no es un aviso de privacidad ni acredita el cumplimiento. El área jurídica debe validar el alcance y los textos definitivos antes de su publicación o uso con datos reales.

## Punto de partida

El TUP es una institución privada en México. El marco de referencia es la [Ley Federal de Protección de Datos Personales en Posesión de los Particulares (LFPDPPP)](https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf). El [aviso público de Tecuni Sureste](https://www.tecunisureste.mx/about-1) menciona al campus Playacar e incluye finalidades educativas y administrativas generales. El texto público revisado no describe expresamente el sistema de asignación ni indica el procedimiento ARCO. Puede existir un aviso interno para personal: solicitarlo antes de decidir si basta con adaptar uno existente o hace falta uno específico.

## Matriz para revisión

| Tema | Evidencia y brecha | Evidencia para cerrar |
| --- | --- | --- |
| **Responsable y aviso** | El aviso público identifica a la institución por su nombre y lista el domicilio del campus. No se ha confirmado la denominación legal de la entidad que decide sobre estos datos ni el alcance de los avisos internos. | Jurídico/Dirección confirma denominación y domicilio; aprueba la cobertura del aviso integral y del simplificado cuando corresponda, cómo se darán a conocer a docentes y usuarios y cómo se comunicarán cambios (arts. 14–17). Revisar tanto las altas administrativas como cualquier carga de datos desde otra fuente. |
| **Inventario y minimización** | Las [cuentas](../src/application/users/provisioning.ts) manejan nombre, correo y rol. El [catálogo docente](../src/application/teachers/teacher-service.ts) contempla nombre, correo opcional, notas libres, coordinador responsable y tope de horas. Las asignaciones vinculan al docente con materias, grupos y horarios. El campo libre puede recibir información no necesaria. | Coordinación y Jurídico validan el inventario por campo, fuente, finalidad y quién puede acceder; determinan cuándo corresponde consentimiento u otra condición aplicable. Definen qué puede anotarse y excluyen datos sensibles o ajenos a la planificación salvo justificación y aprobación institucional (arts. 7–12). |
| **Derechos ARCO** | No se ha confirmado un canal formal para acceso, rectificación, cancelación y oposición. Una descarga interna de reportes no sustituye este procedimiento. | La institución designa a la persona o departamento, confirma canal, define recepción, verificación de identidad, respuesta y ejecución en los sistemas pertinentes; prueba el flujo con una solicitud ficticia (arts. 21–32). |
| **Permisos y exportaciones** | El [CSV de reportes](../src/app/api/reportes/csv/route.ts) requiere acceso al módulo y contiene el [nombre del docente con su asignación](../src/domain/reports/csv.ts), no su correo ni sus notas. Una copia descargada queda fuera de los controles de la app. El [plan](TASKS.md) distingue horarios finales consultables por usuarios autenticados de borradores restringidos por ámbito. | Coordinación y TI aprueban una matriz de lectura y descarga por rol y ámbito, validan la visibilidad de horarios finales y definen dónde guardar, con quién compartir y cuándo retirar copias CSV. Comprobar casos permitidos y denegados con datos ficticios. |
| **Conservación, respaldos y auditoría** | El sistema conserva [eventos de auditoría](../src/domain/audit/audit-catalog.ts) con actor, entidad y datos del cambio; su [consulta](../src/app/api/admin/audit/route.ts) es administrativa. No se han confirmado plazos institucionales para perfiles, historial, bitácoras, respaldos y exportaciones. | Jurídico y TI aprueban plazos por categoría, reglas de bloqueo o eliminación según corresponda y el tratamiento de copias restauradas; documentan excepciones justificadas y evidencias de ejecución (art. 10 y régimen ARCO). |
| **Sesión y proveedores** | La app usa la [cookie de sesión](../src/lib/auth/session-cookie.ts) y el flujo de prueba usa emuladores de Firebase. No se ha verificado un entorno real ni sus términos, regiones, accesos o integraciones adicionales. | TI documenta cookies y servicios que efectivamente se activarán. Si se usa Firebase en la nube, confirma proyecto, titularidad, servicios, ubicaciones y condiciones de tratamiento. Jurídico determina qué relaciones son con encargados y si hay transferencias que deban documentarse o informarse (arts. 35–36 para transferencias). |
| **Seguridad e incidentes** | Hay controles técnicos de sesión, acceso y auditoría. Eso no demuestra que exista un procedimiento institucional para una descarga indebida, pérdida de datos o acceso no autorizado. | TI y Jurídico definen cómo detectar, contener, documentar y escalar incidentes, y cuándo informar a las personas titulares. Ensayar un incidente ficticio y registrar el resultado (arts. 18–20). |

Los responsables indicados por área son propuestos; el TUP debe designar a las personas responsables de cada cierre.

## Antes de usar datos reales

- [ ] TUP confirma el responsable legal, el inventario, los proveedores y las finalidades del tratamiento.
- [ ] Jurídico valida el aviso aplicable y el canal ARCO; la institución documenta cómo se pondrá el aviso a disposición de quienes correspondan, incluidos los docentes sin cuenta.
- [ ] Coordinación y TI aprueban las reglas de permisos, exportaciones, conservación e incidentes y verifican su aplicación con datos sintéticos.
- [ ] TUP autoriza por escrito el piloto con datos reales y registra la evidencia. La [UAT funcional](UAT_CHECKLIST.md) no sustituye esa aprobación ni la autorización de producción de T29.

**Primera acción:** solicitar a Dirección o Jurídico el aviso vigente para docentes y personal, la denominación legal del responsable y el canal ARCO oficial. Si ya hay documentación institucional aplicable, incorporarla por referencia en lugar de duplicarla.
