# Kolel Melajim — propuesta UI/UX no publicada

Base recuperada de main: bca1d7f59804e71c7dbdf490c3c1d12e9f6c6536.

## Implementación local

- Sistema visual de UI/UX Pro Max adaptado a la identidad verde petróleo y dorado, sin dependencias visuales nuevas en producción ni tipografías externas.
- CSS consolidado, espaciados coherentes, tipografía ampliable, controles de 44–48px, foco visible, contraste AA, tablas móviles y escritorio, estados y errores junto al campo.
- Vistas de empleado separadas en llegada, historial y pago; navegación administrativa, ajustes, calendario, cuentas, avisos, recuperación, alta y pantalla sin conexión revisadas.
- Acceso biométrico del administrador reconstruido, con prueba WebAuthn firmada, verificación del usuario y revocación. Conserva el inicio de sesión alternativo y las reglas de sesión del administrador.
- Corrección pendiente de notificaciones: redirect:'manual'. El valor 'error' provocaba TypeError antes de contactar al proveedor en el motor de Cloudflare. No se han enviado pruebas a usuarios.

## Vista previa

review/Kolel_Melajim_Propuesta_UIUX.html es autocontenido y se puede abrir como archivo local en Chrome. Incluye datos ficticios y selector Jefe/Empleado. Toda solicitud de API está interceptada en memoria; no usa la base de datos publicada, no envía push y no altera salarios o cuentas reales. Los cambios se pierden al recargar.

## Sikum del mes: prototipo, integración privada pendiente

El prototipo incluye selección local de PDF, estado por empleado, revisión/aprobación, casilla «Pago por Sikum» en Pagos y reporte PDF mensual de muestra con estado y adicional. El adicional solo se aplica en la simulación tras aprobación. Los documentos seleccionados se mantienen en memoria del navegador; no se suben a un servidor.

Pendiente antes de incorporarlo al producto: almacenamiento privado con límites y conservación definidos, autorización de archivos por cuenta, persistencia de entregas por mes hebreo, revisión/versiones, adicional efectivo por periodo, cierre mensual inmutable y reporte definitivo del backend. No se debe copiar el prototipo de Sikum como si implementara esas operaciones.

## Verificación

- npm test: HTTP, roles, privacidad, calendario hebreo, pagos, biometría, recordatorios e incidencias.
- review/test-preview.cjs: 134 vistas y estados, 320/375/390/768/1280px, horizontal, texto 200%, movimiento reducido, aprobación de Sikum en la simulación.
- review/auth-check.cjs: inicio, recuperación, activación y sin conexión, validación de campos.
- review/file-check.cjs: archivo HTML independiente, descarga de PDF de muestra, cierre de ventanas y Atrás nativo.
- review/contrast-test.mjs: 12 pares de contraste, incluidos campos, switches y estados.
- ui-polish-browser-test.cjs: conservación de la posición y regreso sin consultas de navegación; invalidación de datos tras guardar.

Los tests de navegador usan playwright-core y Chromium; pueden apuntarse con PLAYWRIGHT_MODULE y CHROMIUM_PATH. Las rutas de ui-tools usadas por las comprobaciones de review son herramientas locales, no dependencias del producto.

## Publicación

No se ha modificado GitHub ni se ha ejecutado despliegue. Reunir los cambios en una sola actualización cuando el propietario lo autorice. La entrega real de push y los biométricos requieren comprobación final en un teléfono compatible.

## Revisión 2 solicitada por el propietario

- «Onasim» sustituye a «incidencia» en los textos de interfaz y reportes, sin renombrar tablas, rutas ni registros históricos.
- Llegada y puntualidad compactadas; el selector del mes se encuentra en Historial. Se conservan fecha, entrada, llegada, estado y estado de Onasim; se retiran los detalles técnicos del historial del empleado.
- Configuración concentra Empleados, horarios por fecha, vacaciones/calendario, institución, redes y avisos. Pagos solo presenta los importes. Salario y horario habitual se crean/editan en la ficha del empleado.
- La creación opcional del salario se realiza en la misma transacción que el alta. Guardar cambios de identidad sin tocar el importe no reescribe pay_rates. Las lecturas de configuración y la edición sin cambios salariales conservan pay_rates y schedules íntegros.
- Cabecera fija, altura medida y overscroll vertical desactivado. Se verificó el anclaje en Chromium; no se afirma una comprobación física en el teléfono del propietario.
- Burbuja roja. Leer marca hasta 50 avisos en una sola petición y actualiza las cabeceras recuperadas por Atrás. Solo el gesto táctil largo hacia la derecha descarta únicamente el aviso de esa cuenta. La nueva tabla notice_dismissals conserva el aviso institucional y sus destinatarios.
- La notificación ficticia de Sikum dice «Ya puedes subir tu Sikum».
- Comprobaciones adicionales: 214 HTTP, 134 vistas responsivas y revisión dirigida de formularios/datos. El test táctil comprueba que la eliminación quita la burbuja incluso con la confirmación de lectura pendiente; el desplazamiento vertical no elimina avisos.
- No se publicó ni se accedió a la base de datos real. Sikum conserva la condición de prototipo local descrita arriba.

## Afinación de interacción

- Menú de configuración propio con iconos y selección visible; sin selector nativo de navegación.
- Pagos ordenados: salario, descuento, adicional de Sikum y total final. Campo de Sikum de ancho completo, sin prefijo que tape los números.
- Se retira la casilla ambigua que reemplazaba horarios especiales; se conservan los existentes.
- Avisos sin botón ni icono de papelera. Arrastre deliberado de 56% del ancho (mínimo 120px), aviso previo a soltar y ningún borrado por velocidad de un roce. Suprimir mantiene el acceso por teclado.
- Revisión con las pautas de Emil Kowalski: seguimiento directo sin transición bajo el dedo, retorno interrumpible de 180ms, resistencia al final del arrastre, protección multitáctil y cancelación. Pulsación sutil de botones y recorrido de switches de 160ms; navegación frecuente instantánea y movimiento reducido respetado.
- Verificación técnica retirada de las vistas de asistencia y del reporte visible; la comprobación interna de presencia se conserva.

## Revisión integral con ambos enfoques

La pasada completa está documentada en `review/REVISION_INTEGRAL.md`. Incluye directorio compacto; ficha con Perfil, Horario y Pago; confirmaciones propias en lugar de confirm/prompt; protección contra doble envío; errores que abren su sección; ajustes táctiles y de áreas seguras; reserva medida del menú inferior; carga de logotipo con estilo; estados vacíos; avisos accesibles y refinamiento de Sikum. La edición del adicional de Sikum queda solo en Pagos.

Las pruebas dirigidas nuevas son `review/full-app-audit.cjs` e `review/interaction-audit.cjs`. Sus resultados están en los JSON homónimos. La segunda usa CPU emulada a 4× y mide exclusivamente el escenario local de guardado; no demuestra rendimiento de campo ni de hardware físico.

## Aparición ascendente solicitada

El contenido de cada vista aparece desde 6px por debajo con opacidad inicial 0.65, durante 160ms y la curva `--ease-ui`. La navegación fija y la cabecera quedan fuera de la transformación. Se incluye el regreso a vistas recuperadas de memoria y los cambios de sección, sin demorar interacción, desplazar el documento ni pedir datos para animar. No se encadenan entradas de tarjetas ni se superponen animaciones de un padre y su contenido. El teclado mantiene los cambios inmediatos y se respeta movimiento reducido.

`review/page-motion-check.cjs` comprueba esos casos, cambios rápidos, menús estables y regreso sin solicitudes ni pérdida de desplazamiento.

## Inicio de sesión institucional

Adaptación de la referencia de video según la aclaración del propietario: sin olas. Logo institucional primero, nombre después y línea dorada breve sobre un fondo verde petróleo. La composición forma parte de la pantalla de acceso, sin splash adicional a la apertura gestionada por Chrome. La cabecera general se oculta en acceso para no duplicar el logotipo en la misma pantalla.

Secuencia de una sola ejecución por carga: logo 200ms; nombre 220ms con inicio a 110ms; línea dorada 240ms con inicio a 200ms; formulario visible y utilizable desde el primer momento, entrada de 180ms. El foco, el uso de controles, movimiento reducido o una pestaña oculta cancelan el movimiento. Recuperar acceso y regresar no repiten la secuencia.

`review/Kolel_Melajim_Inicio_Sesion.html` abre directamente la muestra aislada de acceso. `review/login-motion-check.cjs` verifica la secuencia, controles habilitados, logo correcto, ausencia de olas y portadas extra, seis tamaños, texto al 200%, MFA conservado y ninguna solicitud externa.

## Corrección tras no percibirse el movimiento

Se aumentó la entrada de páginas a 240ms, 12px y opacidad inicial 0.25. La secuencia de acceso es ahora más distinguible: logo de 240ms; nombre de 260ms desde 220ms; trazo de 240ms desde 420ms; formulario de 220ms desde 420ms. No bloquea los controles.

Las entradas creadas mientras el documento está oculto esperan a que sea visible. Si la pestaña se oculta durante una entrada aún activa, se prepara para retomarla al volver. La muestra directa de acceso tiene «Repetir animación» y muestra una explicación cuando el navegador solicita movimiento reducido. Esto no añade controles al producto publicado.

Las pruebas de movimiento muestrean opacidad y transformación a través de fotogramas renderizados. Verifican etapas iniciales/intermedias/finales y que el logo se perciba antes que el nombre, además del contador de llamadas.

## Encabezado de acceso compacto

El bloque verde móvil se redujo a unos 154px a 390px de ancho, aproximadamente la mitad de su altura anterior. Se eliminó «Tu espacio en el kolel». Se conservan el logotipo, nombre, «Bienvenido» y «Registra tu llegada y consulta tu mes». El texto ampliado sigue pudiendo aumentar la altura para no recortarse.

## Sikum conectado al servidor

La propuesta aislada anterior fue sustituida en producción por la integración descrita en `SIKUM.md`: documentos privados PDF/Word/Pages/texto o notas escritas, revisión, adicional por aprobación, cierre y reporte mensual. Los HTML antiguos de `review` son muestras históricas y no se usan como versión productiva.

## Pras y motivo obligatorio al registrar tarde

La sección productiva se llama Pras. Sus requisitos de entrega se editan en Configuración → Reglas de Pras. Se mantienen los documentos e importes anteriores; no hay un bono automático de puntualidad en esta versión. Ver `PRAS.md`.

El registro tardío exige un motivo no vacío y lo guarda en la misma transacción que la llegada. Cerrar la ventana cancela el registro, no pospone un registro ya creado. Los motivos y notas no tienen mínimo arbitrario de caracteres. Las pruebas HTTP y de navegador cubren el texto de un carácter, texto vacío, cancelación, GPS y la conservación de los cierres.
