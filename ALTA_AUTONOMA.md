# Alta autónoma de instituciones

Implementada el 21 de diciembre de 2026 en la rama `plataforma/instituciones-configurables`. No publicada en la aplicación actual de Kolel Melajim.

## Lo que hace cada institución

1. Abre el enlace general del portal.
2. Escribe su nombre y elige un enlace, por ejemplo `/i/centro-de-estudios`.
3. Completa la verificación de seguridad y recibe un espacio propio.
4. Crea la cuenta del administrador con una contraseña y guarda su llave de repuesto.
5. Entra directamente al asistente: identidad, calendario, reglas y revisión final.
6. Guarda y agrega a su equipo. Horarios, salarios, vacaciones y avisos propios quedan en Configuración.

El asistente incluye logo opcional, colores, calendario hebreo/civil, zona horaria, moneda, días de trabajo, festividades, pagos, divisor, fecha de pago civil y modalidad de Pras. También permite elegir cómo verificar la llegada y pedir motivo obligatorio al llegar tarde. Los avisos personalizados y sus repeticiones se crean desde el panel después del alta.

No pide información de Cloudflare o GitHub al jefe ni a los empleados. Cada institución conserva su propia base y sus accesos. La instalación del administrador crea una sesión para entrar al asistente sin volver a escribir inmediatamente su contraseña y código.

## Cómo se habilita una sola vez

El portal usa **cupos preparados previamente**. Así un formulario público no puede crear bases sin límite ni recibir tu token de Cloudflare. El operador prepara los cupos y las instituciones se los asignan solas. Esta es una primera versión de autoservicio con capacidad controlada, no un servicio ilimitado ni un sistema de contratación/cobro.

Para la publicación inicial del operador:

1. Usar el código de esta rama y ejecutar `npm ci` con Node.js 22.12 o posterior.
2. Copiar `ejemplos/portal.json`. Cambiar `space_suffix` por el subdominio de la cuenta (por ejemplo `operador.workers.dev`) y `contact` por un correo real. El `slug` determina el nombre `portal-<slug>`.
3. En Cloudflare, crear un widget Turnstile para el hostname del portal: `portal-<slug>.<subdominio>.workers.dev`. Guardar su clave pública y su clave secreta en las variables locales `TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET`. Es un paso del operador, no de cada institución.
4. Autorizar Wrangler o configurar `CLOUDFLARE_API_TOKEN` para Workers y D1; indicar `CLOUDFLARE_ACCOUNT_ID`. Nunca poner estos valores en el repositorio o en el navegador.
5. Preparar sin publicar: `node tools/portal.mjs --config mi-portal.json --cupos 2`.
6. Publicar el portal y dos espacios: `node tools/portal.mjs --config mi-portal.json --cupos 2 --publicar`.
7. Compartir **el enlace general del portal** que devuelve la herramienta.

Las claves privadas del portal se generan automáticamente y se conservan en `instalaciones/portal-<slug>/estado-privado.json`, junto con referencias a los cupos. Esa carpeta y las carpetas de los espacios no se suben a GitHub ni se entregan a clientes. Respaldarlas de forma segura. El cifrado de las activaciones depende de conservar la clave del portal; no regenerarla al actualizar.

La herramienta publica un Worker y una base para el portal y otro Worker/base por cupo. Prepara todos los espacios con el asistente pendiente. El registro público únicamente asigna los ya disponibles. La aplicación original de Kolel no se registra como cupo ni se migra.

## Cupos y costos

`--cupos 2` significa dos espacios preparados en total por ese portal, incluyendo los que ya se asignaron. Repetir el comando con el mismo número retoma el trabajo y conserva claves/cupos; no duplica instituciones. Para agregar dos más, pasar de `--cupos 2` a `--cupos 4`. Reducir el número no elimina instituciones.

Esta versión limita el alta por comando a cinco espacios en total y comprueba que no se superen diez bases en la cuenta antes de crear recursos, contando el portal y los otros proyectos. No modifica el plan de Cloudflare ni agrega servicios de pago. Las cuotas de Workers, D1, almacenamiento y transporte siguen aplicando. La escalabilidad gratuita no es ilimitada.

Si no hay cupos, el portal informa que las altas no están disponibles. No cobra, no crea recursos automáticamente y no modifica ninguna institución existente. Para mantener la separación de datos, un espacio asignado **no se libera ni reasigna automáticamente**, aunque el administrador abandone el asistente. Si pierde el navegador antes de activar su cuenta, el operador puede ayudar con el enlace privado de esa instalación; no crear otra ni reutilizar ese espacio para una persona diferente sin una revisión.

El enlace público `/i/<nombre>` dirige al dominio propio de la instalación. El dominio técnico `workers.dev` seguirá mostrando la cuenta operadora. No se oculta ni sustituye por un dominio comercial automáticamente.

## Protección y conservación

- CAPTCHA verificado en servidor, hostname y acción comprobados, token de verificación no reutilizable en el portal.
- Cupos asignados mediante una única operación SQL; dos registros no reciben el mismo espacio.
- Límite de intentos por red y recuperación idempotente con una cookie privada en el mismo navegador.
- Inventario y activaciones fuera de las respuestas públicas; activaciones cifradas en la base del portal.
- Solo el operador autorizado puede incorporar cupos de su propio subdominio. Se comprueba que el espacio esté nuevo y preparado.
- El enlace de activación se entrega por fragmento y sin referencias externas. No se imprime en registros técnicos ni se muestra en el directorio público.
- Guardado del asistente en una transacción, una sola vez y antes de agregar empleados. Las instituciones existentes utilizan Configuración y conservan sus datos.

El portal no guarda contraseñas de los administradores, datos de empleados, salarios o archivos Pras. Estos permanecen en cada instalación.

## Validación realizada

- `npm test`: regresión de asistencia, calendarios, pagos, seguridad, avisos, Onasim y Pras.
- `npm run test:self-service`: portal público, cifrado, aislamiento, origen, CAPTCHA inválido/repetido, límite de intentos, asignación concurrente del último cupo, asistente y herramientas de aprovisionamiento con Cloudflare simulado.
- `node portal-test.mjs --browser`: alta completa en 360, 390, 768 y 1280 px, enlace sugerido, recuperación y activación privada.
- `node platform-test.mjs --browser`: interfaz institucional y asistente completo, volver entre pasos conservando campos y guardar, en teléfono y escritorio.
- Compilación Wrangler en seco del portal y de la aplicación institucional.

No se crearon recursos remotos, no se enviaron notificaciones a empleados y no se publicaron cambios sobre Kolel. Falta la habilitación inicial del portal con la cuenta y las claves Turnstile del operador, y la aceptación física final de biometría/notificaciones en los teléfonos de las nuevas instituciones.

Documentación oficial: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/ y https://developers.cloudflare.com/d1/platform/limits/

## Publicación reproducible en GitHub Actions

La rama de plataforma contiene un flujo independiente, restringido a esa rama, que prepara dos cupos nuevos. Usa los secretos `CLOUDFLARE_API_TOKEN`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`, `PORTAL_CONTACT` y `PORTAL_MASTER_KEY`. El último es una clave aleatoria hexadecimal de 256 bits, separada de las demás: no debe cambiarse ni eliminarse. Debe conservarse un respaldo privado, accesible exclusivamente al operador; perderla impediría recuperar las credenciales originales. No se imprime ni se publica.

En modo recuperación las claves y nombres de las bases y cupos se derivan de la cuenta, el recurso y la clave maestra. Se consulta el inventario remoto, se bloquea cualquier Worker cuyo enlace de propiedad no coincida y se omiten los cupos ya registrados. El flujo no despliega el Worker de Kolel Melajim ni usa su base. Los archivos locales temporales se eliminan al finalizar. La prueba `node recovery-test.mjs` verifica recuperación con un directorio limpio, interrupciones simuladas, conservación de claves, ampliación de cupos, y rechazo de otra clave maestra. No equivale a una prueba en Cloudflare real.
