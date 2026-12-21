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

## Recordatorios personales y cierre del mes hebreo

Los recordatorios de inicio de horario y de un minuto antes del límite son notificaciones personales al teléfono. No se insertan en la bandeja institucional y los avisos históricos de esas dos categorías dejan de aparecer en ella. Los comunicados, vacaciones, entregas y revisiones reales se conservan en la campana.

Cada empleado dispone del switch «Pras al terminar el mes». El jefe configura si la institución utiliza el recordatorio y su hora desde Configuración → Reglas de Pras. El valor inicial autorizado es 12:00 p. m., en la zona horaria institucional actual (America/Mexico_City). La selección no modifica preferencias existentes de otras categorías.

Se usa el último día real de cada mes hebreo, incluidos meses de 29/30 días y Adar. El mensaje solo se prepara para personas activas que aún deben entregar o corregir su Pras; se omite para entregas pendientes de revisión, aprobaciones y periodos cerrados. Utiliza las instrucciones generales de Pras, sin imponer un PDF como único formato. Al tocarlo se abre la sección Pras, sin registrar asistencia. La implementación actual declara modalidad de entrega; futuras modalidades deberán definir su propio criterio y mensaje en `pras-policy.mjs`.

Las entregas a dispositivos respetan las preferencias individuales y las suscripciones privadas. Los recordatorios tienen marcadores de deduplicación separados de la bandeja; se reintentan de forma acotada ante fallos y se limpian los marcadores antiguos durante el mantenimiento diario. Los envíos por invocación están acotados. Si un ciclo del recordatorio mensual se retrasa, puede recuperarse durante el resto del último día del mes, sin repetir los que el proveedor ya aceptó. No se garantiza la presentación del aviso por un sistema operativo sin permiso, conexión o suscripción activa.

Las pruebas de recordatorios utilizan transporte simulado en memoria. No envían avisos a los empleados reales.
