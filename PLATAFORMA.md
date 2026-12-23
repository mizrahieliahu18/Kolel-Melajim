# Plataforma configurable para instituciones

Versión preparada el 21 de diciembre de 2026. Código en la rama `plataforma/instituciones-configurables`. Esta entrega no modifica ni publica sobre la aplicación actual de Kolel Melajim.

## Cómo funciona

Cada institución tiene su propio enlace, Worker, base D1, administrador y credenciales. Todas utilizan el mismo código. Un usuario o sesión de una institución no permite entrar en otra. Esta versión automatiza instalaciones independientes. El portal de alta autónoma y su asistente se documentan en ALTA_AUTONOMA.md; trabajan con cupos preparados y no incluyen contratación/cobro ni un panel comercial central.

| Configuración | Opciones incluidas |
| --- | --- |
| Identidad | Nombre, logotipo, icono instalable, cuatro temas y colores propios con contraste validado |
| Calendario | Hebreo o civil, zona horaria y formato regional |
| Pagos | Moneda, divisor, días laborables y reglas con vigencia; salario y horarios dentro de cada empleado |
| Presencia | Red institucional, ubicación, cualquiera de las dos o ambas; justificación obligatoria configurable |
| Funciones | Activar o esconder pagos, Pras y acceso biométrico |
| Pras | Documento/nota, evaluación manual o puntualidad con porcentaje y aprobación automática opcional al terminar el mes |
| Archivos | PDF, DOC, DOCX, Pages, TXT, MD y RTF, hasta 4 MB; notas escritas dentro de la plataforma |
| Avisos propios | Texto, destinatarios, fechas, repetición y entrega en campana, teléfono o ambos |

La interfaz está en español. El formato regional cambia números y fechas; no traduce toda la aplicación. Los importes son de la moneda elegida; no se convierte dinero entre monedas. Las reglas cubren estas opciones definidas, no ejecutan fórmulas o código arbitrario que escriba un administrador.

## Crear avisos propios

Configuración → Avisos programados → Crear aviso. Escribir título y mensaje, seleccionar todos los empleados, personas concretas o administrador, y elegir canal.

Frecuencias: una vez, diaria, días de la semana, un día del mes civil, fin del mes institucional con hasta siete días de anticipación, inicio del horario individual o un minuto antes de su límite si no registró la llegada. Si se elige día 31, un mes corto usa su último día.

Variables disponibles: `{nombre}`, `{institucion}`, `{fecha}`, `{mes}`, `{hora_entrada}`, `{fecha_limite}`. Los horarios personalizados se consultan al preparar el aviso. Por ejemplo: "Hola {nombre}, recuerda registrar tu llegada antes de {fecha_limite}".

Se pueden editar y desactivar. Desactivar detiene próximos envíos y conserva los mensajes ya entregados. Editar crea una versión nueva y puede generar un aviso nuevo el mismo día. Los recordatorios personales pueden enviarse solo al teléfono para evitar llenar la campana. Cada persona dispone del switch de avisos programados en Ajustes → Notificaciones.

Los envíos se procesan por lotes desde la hora programada. El teléfono requiere permiso y suscripción push del sitio correcto. En iPhone se debe usar la app web instalada con una versión compatible de iOS. Una respuesta aceptada por el proveedor no garantiza que el teléfono muestre un aviso: los permisos y las restricciones del dispositivo siguen aplicando. Esta entrega no sustituye la prueba física final en Android y iPhone. No se enviaron pruebas a empleados reales.

## Reglas y conservación de datos

La configuración inicial se elige antes de registrar personas. Posteriormente nombre, colores y módulos se pueden cambiar; desactivar un módulo conserva sus datos. Los cambios de calendario, zona horaria o moneda se bloquean cuando podrían reinterpretar registros existentes. Las reglas base que afectarían el historial también se protegen: para los cambios ordinarios se usan las reglas de calendario con fecha de vigencia.

Los cambios financieros de modalidad de Pras se aplican al siguiente periodo si el actual ya tiene registros o entregas. El Pras por puntualidad se decide al terminar el mes y bloquea aprobación automática con justificaciones pendientes o registros inciertos. El cierre conserva los totales y el reporte del periodo. El adicional solo se suma con aprobación válida.

La aplicación existente de Kolel mantiene sus datos y sus reglas. Adoptar esta rama en esa instalación requiere una migración revisada, especialmente para permitir sábados en instalaciones antiguas; este paquete da de alta bases nuevas con el esquema completo.

## Alta de otra institución

El operador hace este paso una vez por institución. Los empleados y el jefe no configuran GitHub ni Cloudflare.

1. Instalar dependencias con Node.js 22.12 o posterior: `npm ci`.
2. Copiar `ejemplos/institucion.json` a un archivo propio. Cambiar nombre, `slug` único, calendario y demás opciones. Sustituir el correo de ejemplo por uno real. Opcionalmente indicar `logo`, ruta de PNG/JPG/WebP de hasta 200 KB relativa a ese archivo.
3. Preparar sin publicar: `node tools/institucion.mjs --config mi-institucion.json`.
4. El operador configura `CLOUDFLARE_ACCOUNT_ID` y autoriza Wrangler, o usa `CLOUDFLARE_API_TOKEN` con permisos para Workers, D1 y sus secretos en esa cuenta.
5. Publicar: `node tools/institucion.mjs --config mi-institucion.json --publicar`.
6. Entregar al jefe únicamente el enlace privado de activación de `instalaciones/<slug>/ACCESO-PRIVADO.txt`. Allí crea su contraseña y guarda su llave de repuesto. Después puede habilitar huella o rostro en un dispositivo compatible, crear empleados y configurar red/ubicación.

Se crean recursos con prefijo `institucion-<slug>`. La herramienta se niega a reutilizar una base homónima de propiedad desconocida. Las actualizaciones reutilizan el estado privado y las claves; no reinicializan los valores ya modificados desde el panel. No ejecutar el despliegue genérico del proyecto para dar de alta clientes: usar siempre esta herramienta y su archivo generado.

## Tokens: quién necesita qué

- **Tú como operador:** una autorización de Cloudflare puede gestionar varias instituciones de tu cuenta. Si cada institución utiliza su cuenta, se necesita autorización en esa cuenta para su alta y mantenimiento.
- **Cada instalación:** la herramienta genera sus secretos de sesión, activación, autenticador y Web Push automáticamente. No se comparten entre instituciones.
- **El jefe:** recibe su enlace privado de activación. No recibe tu token de Cloudflare.
- **Los empleados:** reciben su usuario y contraseña. Aceptan ubicación/notificaciones cuando corresponda y pueden configurar biometría. No copian claves técnicas.

La carpeta `instalaciones/` contiene credenciales privadas: conservarla cifrada o en un respaldo seguro del operador, nunca en un repositorio público ni adjunta a clientes. Perder ese estado requiere recuperación administrativa; no volver a generar claves sin revisar. La herramienta no imprime secretos ni los incluye en esta entrega.

Los enlaces `workers.dev` muestran el nombre de la cuenta operadora. Para una marca neutral, usar una cuenta con nombre neutral o un dominio propio. Un dominio propio no es obligatorio y puede tener costo.

## Costos y alcance

No se añadió ningún servicio de pago. El alojamiento continúa sujeto a las cuotas de Cloudflare y del transporte push; varias instituciones en la misma cuenta comparten sus límites. No se promete capacidad ilimitada gratis. La planificación limita envíos por invocación y evita duplicados. Crecer a muchas instituciones requiere medir uso y decidir alojamiento o cuentas separadas.

## Validación

`npm test`: asistencia, calendario, pagos, permisos, Onasim, vacaciones, notificaciones y Pras. `npm run test:platform`: aislamiento entre instituciones, calendario civil, reglas de Pras, avisos propios, iconos y aprovisionamiento simulado. `node platform-test.mjs --browser`: revisión real de navegador en 360, 390, 768 y 1280 px, con herramientas de navegador disponibles en el entorno de desarrollo. Compilación Wrangler comprobada en seco, sin publicar recursos ni enviar notificaciones reales.
