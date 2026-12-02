# Borradores de privacidad del sistema de asignación de clases

**Tecnológico Universitario Playacar (TUP) · Estado: pendiente de validación institucional · No publicar**

> **Aviso legal:** Este documento es un borrador técnico base generado para acelerar el cumplimiento inicial. Debe ser revisado y validado por un abogado especializado antes de su publicación o uso en producción. No autoriza el tratamiento de datos reales.

Los textos entre corchetes requieren confirmación. Si el aviso vigente para docentes y personal ya cubre el sistema, reutilizarlo y adaptar únicamente lo que falte. El aviso de alumnos sirve como antecedente para verificar la razón social y el domicilio, pero no demuestra que el personal esté cubierto. Véase la [matriz de brechas](PRIVACY_GAP_MATRIX.md).

## 1. Aviso de privacidad integral — borrador

**Responsable.** [Denominación legal y domicilio completos confirmados por el TUP] es responsable del tratamiento de los datos personales utilizados en el sistema de asignación de clases.

**Datos tratados.** Para administrar las cuentas del personal autorizado, el sistema utiliza nombre, correo electrónico y rol de acceso. Para planificar la carga docente, utiliza nombre, correo electrónico cuando corresponda, coordinación asociada, perfil docente, tope de horas y notas operativas pertinentes. Las asignaciones relacionan a cada docente con materias, grupos, horarios y aulas. El sistema registra cambios administrativos para su seguimiento. [Validar inventario y fuentes de obtención. No se propone solicitar datos sensibles para estas finalidades; confirmar que no se incorporen en notas ni en cargas.]

**Finalidades.** Los datos se utilizan para administrar accesos, planificar y consultar horarios, asignar docentes, revisar cargas y conflictos, generar reportes académicos y registrar cambios relevantes. [Confirmar si hay finalidades adicionales, cuáles requieren consentimiento y cómo se recabará cuando proceda. No incorporar finalidades ajenas sin validación.]

**Proveedores y transferencias.** [Confirmar si el despliegue usa servicios de terceros, qué datos reciben, en qué calidad intervienen y si existen transferencias que deban informarse. Incorporar destinatarios, finalidades y mecanismo de consentimiento cuando corresponda. No asumir que los emuladores reflejan el despliegue real.]

**Limitación del uso o divulgación.** Para solicitar una limitación, la persona titular puede comunicarse mediante [canal institucional y opciones efectivamente disponibles]. [Indicar cómo solicitar la revocación del consentimiento cuando corresponda.]

**Derechos ARCO.** Las personas titulares o sus representantes pueden solicitar acceso, rectificación, cancelación u oposición respecto de sus datos mediante [canal oficial accesible sin cuenta]. [Área designada] informará los requisitos, el medio seguro para acreditar identidad, el procedimiento y cómo se notificará la respuesta.

**Cambios al aviso.** Las actualizaciones se comunicarán mediante [medio institucional confirmado]. La versión vigente podrá consultarse en [ubicación accesible, también para docentes sin cuenta].

## 2. Aviso de privacidad simplificado — borrador

[Denominación legal y domicilio confirmados] utiliza datos de identificación y contacto, como nombre y correo electrónico; datos sobre rol, perfil docente, carga y asignaciones académicas; y registros de cambios operativos. Su finalidad es administrar cuentas, planificar horarios, distribuir carga docente y generar reportes académicos. [Identificar datos sensibles si los hubiera y señalar las finalidades que requieran consentimiento, si aplican.]

Para limitar el uso o la divulgación de sus datos, utilice [canal y opciones institucionales]. Consulte el aviso integral y el procedimiento ARCO en [ubicación accesible del aviso integral].

**Nota interna:** aplicar esta versión cuando corresponda según el medio de obtención. Jurídico definirá cómo poner a disposición el aviso cuando la información se cargue desde otra fuente o pertenezca a docentes sin cuenta.

## 3. Procedimiento ARCO — borrador interno

1. **Recibir.** [Área designada] recibe solicitudes por [medio institucional accesible sin cuenta], registra fecha y folio, y confirma el medio para notificar a la persona solicitante.
2. **Verificar.** Validar identidad o representación mediante [medio seguro]. Registrar el derecho solicitado, el alcance y los elementos útiles para ubicar los datos. Para rectificación, pedir el cambio concreto y su documentación de respaldo. Restringir el acceso a las evidencias de identidad.
3. **Resolver.** El área designada coordina la búsqueda con TI y Coordinación Académica. Notificar una determinación fundada. La ley prevé hasta **20 días hábiles** desde la recepción para comunicarla y, si procede, **15 días hábiles** adicionales desde la comunicación para hacerla efectiva. Cualquier ampliación debe ajustarse al artículo 31.
4. **Ejecutar y cerrar.** Entregar información por un medio seguro, rectificar, bloquear o suprimir según corresponda, o aplicar la oposición procedente. Revisar las copias y destinatarios pertinentes con Jurídico; dejar constancia de la respuesta, la ejecución y el cierre. Ejercitar el procedimiento primero con una solicitud ficticia.

## 4. Lineamientos internos de manejo de datos — borrador

| Control | Regla propuesta |
| --- | --- |
| **Acceso** | Habilitar cuentas individuales y permisos según rol y ámbito. Validar quién puede consultar borradores y horarios finales. Retirar permisos cuando cambie la función o termine la relación con la institución. |
| **Minimización** | Cargar solo datos necesarios para la planificación. Las notas libres no deben contener información médica, financiera ni de otra índole ajena a la asignación. No utilizar cuentas, padrones ni planillas reales en la demo. |
| **Exportaciones** | Descargar CSV solo para fines autorizados. Guardar copias en [ubicación institucional aprobada] y compartirlas únicamente con destinatarios autorizados. Eliminar las copias cuando termine su finalidad o venza el plazo aprobado. |
| **Conservación** | Definir plazos por categoría: perfiles, horarios e historial, auditoría, respaldos y exportaciones. Registrar cuándo se bloquea o elimina información y cómo se reaplican esas decisiones al restaurar un respaldo. No fijar plazos sin aprobación institucional. |
| **Proveedores e incidentes** | Documentar servicios, accesos y ubicaciones si se usa nube. Reportar incidentes a [contacto de TI y Jurídico], contenerlos, preservar evidencia y coordinar la notificación inmediata a las personas titulares cuando la vulneración afecte significativamente sus derechos patrimoniales o morales. |

## Pendientes antes del piloto real

- [ ] Dirección y Jurídico confirman la identidad y el domicilio del responsable y si el aviso vigente del personal cubre el sistema.
- [ ] Se confirma el canal ARCO y se prueba con una solicitud ficticia; se valida cómo comunicar el aviso a quienes no tienen cuenta.
- [ ] Coordinación y TI validan el inventario, los permisos, las exportaciones, la conservación, los proveedores y el procedimiento de incidentes en el entorno del piloto.
- [ ] El TUP aprueba los textos y autoriza por escrito el piloto con datos reales. Hasta entonces, mantener la demo separada con datos ficticios.

**Referencia normativa:** [LFPDPPP vigente](https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf), arts. 2, 7–20, 21–34 y 35–36.
