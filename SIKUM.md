# Sikum del mes: integración real

Una entrega privada por empleado y mes hebreo. El empleado puede enviar un archivo PDF, Word (.doc/.docx), Apple Pages (.pages), TXT, MD o RTF de hasta 4 MB, o escribir/pegar una nota de entre 10 y 20,000 caracteres. Apple Notes puede utilizarse copiando su texto o exportando un documento compatible. No se requiere que la app tenga acceso a la cuenta de Apple.

El jefe ve quién entregó, quién falta, las entregas por revisar, las aprobadas y las que requieren corrección. Los archivos se descargan para abrirlos con la aplicación adecuada; no se promete un visor web ni conversión de Word o Pages. Las notas sí pueden leerse dentro de la app.

El importe se configura por empleado y mes desde Pagos. Solo una entrega aprobada suma ese adicional al total. Solicitar corrección vuelve a excluirlo; reemplazar una entrega vuelve a dejarla pendiente. Una entrega aprobada requiere que el jefe solicite corrección antes de reemplazarla. No entregar Sikum no descuenta del salario base. El importe de Sikum es específico del mes, independiente del salario mensual de vigencia indefinida.

Al entregar, el jefe recibe un aviso. Al aprobar o solicitar corrección, el empleado recibe el resultado. La entrega no depende de que el dispositivo pueda recibir push: los avisos quedan en la bandeja y se respetan los controles existentes para avisos generales.

El cierre exige resolver las entregas pendientes de revisión, conserva el estado y adicional en su snapshot y evita modificaciones posteriores. Los meses cerrados antes de esta integración no se recalculan. El reporte PDF y el exportador mensual incluyen el adicional aprobado y el estado del Sikum. Un cierre concurrente comprueba también las versiones de las entregas antes de fijar sus importes.

## Almacenamiento y privacidad

Se utiliza la base D1 existente, con tablas adicionales creadas de forma idempotente. No se cambia el salario, horario, asistencia ni cierres anteriores. El archivo se guarda en fragmentos privados para respetar los límites por fila; no existen enlaces públicos de documentos. Las descargas y notas requieren sesión vigente y autorización de propietario o jefe, con respuestas sin caché. Las descargas usan attachment y application/octet-stream. No se ejecuta ni se descomprime el contenido de los documentos en el servidor.

La validación comprueba extensión y firma básica, tamaño y nombres. No equivale a un análisis antivirus ni a validar todo el formato interno de Office/Pages. No se instala un servicio externo de conversión o almacenamiento. La capacidad total sigue sujeta al plan existente de Cloudflare; no se promete almacenamiento gratuito ilimitado ni se eliminan entregas automáticamente.

## Verificación

`npm test` incluye `sikum-test.mjs`: privacidad entre empleados, origen, autenticación, versiones y concurrencia, formatos admitidos, archivos de tamaño máximo, sustitución completa de fragmentos, notas UTF-8, monto válido, adicional solo al aprobar, revisión, cierre inmutable, PDF y pago del empleado.

`node sikum-test.mjs --browser` verifica además la aplicación real con servidor en memoria: cuatro tamaños de administración, filtros, campos de Pagos y entrega/lectura/cierre de notas. El ejecutor de pruebas usa Playwright y Chromium portátil mediante PLAYWRIGHT_MODULE y PORTABLE_CHROMIUM_MODULE si no están en la ruta local de revisión. Todas estas pruebas usan empleados y datos ficticios, sin contactar proveedores push ni la base real.

## Actualización de nombre y requisitos

La sección se llama ahora Pras. Consultar `PRAS.md`. Se retiró el mínimo arbitrario de caracteres para notas: basta contenido no vacío. Los nombres internos de almacenamiento se conservan para mantener los datos existentes.
