# Exportar los cuadros de Horarios a PDF y Excel

**Solicitud:** «Ahora tenememos que hacer que los horarios se pueden sacar en pdf o en excel pero con el formato que tenemos de las imagenes».

- [x] Reutilizar los bloques de los cuadros institucionales: encabezado, días o módulos, recesos y espacios sin asignar. Exportar solo el cuadro consultado y respetar su filtro por día.
- [x] Guardar como PDF desde la impresión del navegador y descargar un XLSX editable, con pruebas de estructura y regresión.
- No cambiar permisos, asignaciones, ni las descargas CSV existentes.

**Verificación local:** seis casos unitarios de formatos y estructura, 83 pruebas unitarias totales, typecheck y lint. Chromium descargó el XLSX y reprodujo la impresión como PDF A4 horizontal. LibreOffice abrió el XLSX y lo convirtió a ODS.
