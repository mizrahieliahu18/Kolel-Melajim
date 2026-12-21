# Pras: reglas institucionales y entrega mensual

La sección antes llamada Sikum se muestra ahora como Pras en navegación, avisos, formularios, pagos y reportes. Se conservan las tablas, rutas y campos internos anteriores para no renombrar ni recalcular datos, documentos o cierres existentes.

En Kolel Melajim sigue vigente la modalidad de entrega mensual (PDF, Word, Pages, texto o nota) y aprobación manual del jefe. Solo una entrega aprobada suma el adicional configurado en Pagos. Los límites de tamaño, privacidad, control de versiones y cierre siguen vigentes.

Configuración → Reglas de Pras permite escribir los requisitos que verán los empleados. `pras-policy.mjs` centraliza la política institucional y declara explícitamente la modalidad `submission`. El texto de requisitos no es código ni una fórmula automática de pago. No cambia por sí mismo la aprobación ni los importes históricos. Las notas pueden tener cualquier contenido no vacío, sin mínimo arbitrario de caracteres.

## Registro tardío obligatorio

El servidor clasifica la llegada con su hora y el horario vigente. Si es tardía y falta el motivo, devuelve HTTP 428 y no crea asistencia. Este estado también impide que versiones anteriores de la app confirmen falsamente un registro incompleto.

La app abre una ventana para escribir el motivo. Un solo carácter no blanco es válido; se conserva el límite máximo de 400. Si se cancela, no se registra la llegada. Si se continúa, deben pasar también las comprobaciones de presencia. Si se cruza el límite durante la verificación, se exige igualmente el motivo.

La asistencia, el motivo pendiente de revisión y el aviso al administrador se insertan en una misma transacción. El motivo no significa aceptación automática del jefe. Los intentos sin ubicación válida no generan asistencia ni una justificación consumada. Las llegadas antiguas ya registradas no se reescriben ni se vuelve a exigir el motivo al iniciar sesión.

## Ampliación futura

Una institución podrá usar una estrategia de Pras basada en entrega, puntualidad o evaluación manual, cuando se definan sus condiciones, tolerancias, excepciones, importe y revisión. Esta versión no activa un bono automático por puntualidad ni incorpora varias instituciones a una misma base de datos. La separación de datos y administración por institución será parte de esa ampliación.

## Validación

Suite funcional, pagos, calendario, seguridad y avisos. Casos nuevos: texto vacío, texto de un carácter, rechazo de omisión por API, ubicación obligatoria, transacción de asistencia con motivo, notificación que requiere abrir la app y aceptación compatible con cierres anteriores. Pruebas de navegador con el servidor real en memoria: cuatro tamaños, formularios Pras, envío de nota, cancelación del registro tardío sin asistencia y registro con motivo de un carácter.
