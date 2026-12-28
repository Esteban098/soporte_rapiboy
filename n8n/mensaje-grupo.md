# Mensajes del agente a grupos operativos

El flujo 24 (`Xmr5nEK2kbQY19YR`) tiene dos webhooks POST autenticados.
No tiene cron. El servidor solo ejecuta una orden explícita del último
mensaje de un administrador u operador. Solo admite un grupo por orden.

- `asistente-redaccion-grupo` recibe un borrador si falla la redacción de la
  plataforma. Usa la conexión de OpenAI de n8n con almacenamiento desactivado.
  Esta rama termina en Texto y nunca contacta a WhatsApp.
- `asistente-mensaje-grupo` recibe el tipo, ID, grupo esperado, texto corregido,
  operador, firma de la solicitud y acción. El SQL vuelve a consultar
  `sellers_activos` y `drivers_activos` y exige un grupo activo asignado a una
  única entidad. La acción `simular` se detiene antes de WAHA. La acción
  `enviar` usa sendText. Un ID de WAHA confirma aceptación, no lectura.

La credencial Header Auth usa `X-Mensaje-Token` con el HMAC-SHA256 hexadecimal
de `mensaje-grupo-v1` y la clave `N8N_TOKEN_HISTORIAL_VIAJE`. Si se rota,
actualizar la credencial de ambos webhooks. El servidor deriva las URLs como
rutas hermanas del webhook de historial. Vincular también las credenciales
de Postgres del directorio, OpenAI y WAHA. La plantilla no contiene secretos.

Si ambas conexiones de IA fallan, no se envía el borrador. Si una respuesta
queda sin confirmar, revisar el grupo antes de repetir. Los datos estáticos
de n8n conservan la firma de cada borrador aceptado por grupo para evitar
repeticiones consecutivas durante cinco minutos. No hay exclusión mutua
para ejecuciones simultáneas. No se guardan ejecuciones con el texto.

Para regenerar la plantilla ejecutar `node n8n/mensaje-grupo.mjs`.
Pruebas locales con `node --test n8n/mensaje-grupo.test.mjs` y desde web
`node --conditions=react-server --import tsx scripts/mensaje-grupo.test.mts`.
