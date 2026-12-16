# Kolel Melajim — Piloto con diseño aprobado
Estado: preparado localmente, sin publicación.
Versión base: 1.0 RC1 más ajustes aprobados hasta Pagos Simples.

Validación local final: 109 comprobaciones HTTP + 100 de calendario/pagos + 30 de auditoría. Calendario cotejado en 36,525 fechas.
La aprobación visual del usuario se basa en las vistas HTML y capturas compartidas. No equivale a pruebas de extremo a extremo en Android/iPhone.

Orden pendiente para activar:
1. Actualizar el repositorio privado Kolel-Melajim con este código y conservar el workflow manual.
2. Desde Chrome del teléfono: guardar la clave de despliegue en GitHub Settings > Secrets and variables > Actions, nombre CLOUDFLARE_API_TOKEN. Si se regeneró previamente, no regenerar de nuevo sin comprobar el estado. No enviar el valor por chat.
3. Verificar disponibilidad gratuita y límites/bloqueo de gasto antes de ejecutar GitHub Actions. No activar planes pagos.
4. Desplegar sin dirección pública y configurar los secretos de la aplicación. CODE_SECRET, SETUP_SECRET y ADMIN_TOTP_SECRET son distintos del token de despliegue.
5. Preparar acceso de administración y autenticador con el usuario. Retirar SETUP_SECRET tras la inicialización.
6. Habilitar la dirección del piloto cuando la configuración esté completa.
7. Probar con cuentas ficticias desde el teléfono: llegada por Wi-Fi, otra conexión autorizada, datos móviles con ubicación, fuera del perímetro, permiso denegado, huella/PIN y Excel.
8. Verificar límites reales del plan gratuito y restauración de respaldo antes de usar empleados reales.

Los archivos de pruebas usan datos y credenciales ficticios. No importar las bases de pruebas en D1.
Los horarios admiten hasta 10 empleados seleccionados y varios días en una operación.
Las reglas de calendario editables entran en vigor el siguiente mes hebreo; los meses finalizados conservan sus reportes.
Configuración de publicación: workers_dev=false y preview_urls=false.
