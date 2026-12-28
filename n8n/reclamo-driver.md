# Reclamo de no recibido a driver

Flujo `nBgJK5CKwpCbFBky`. El asistente web y la extensión aceptan la orden
`Reclamo de no recibido preguntar a driver 34000000` para administrador y operador.
El número identifica el viaje. La orden completa en el último mensaje dispara
el envío directo. Nunca se acepta un destino escrito en el chat.

El servidor usa el mismo directorio de webhooks que el historial, con la ruta
`reclamo-no-recibido-driver`. La credencial HTTP Header Auth de entrada usa
`X-Reclamo-Token` con HMAC-SHA256 hexadecimal de `reclamo-driver-v1` usando
`N8N_TOKEN_HISTORIAL_VIAJE` como clave. Al rotar el token, actualizar también
esa credencial. Para reinstalar, vincular SQL Server de RapiboyData, Postgres
de Supabase y la credencial HTTP Header Auth de WAHA con `X-Api-Key`.

La consulta toma el último cambio a Entregado de la localidad 9, hora CDMX
(UTC−6), foto y reserva de ese evento, domicilio y polígono del viaje.
La reserva identifica al driver. El directorio exige una asignación activa
única en ambos sentidos. El modo `simular` procesa los mismos datos y termina
antes de WhatsApp. Solo `enviar` llama a sendImage con foto y texto juntos.

El flujo recuerda aceptaciones por evento durante 24 h en los datos estáticos
de n8n. Esto evita repeticiones sucesivas, pero no garantiza exclusión entre
ejecuciones simultáneas. Ante timeout, verificar el grupo antes de repetir.
La aceptación con ID de WAHA no confirma lectura. El servidor registra el
operador, viaje y resultado. El flujo no conserva las ejecuciones con fotos.

Regenerar la plantilla sin credenciales con `node n8n/reclamo-driver.mjs`.
Ejecutar `node --test n8n/reclamo-driver.test.mjs` y desde web
`node --conditions=react-server --import tsx scripts/reclamo-driver.test.mts`.

## Seguimiento automático

También se acepta `33916761 reclamo no recibido preguntar driver`. Antes de
llamar al flujo, el servidor comprueba el ID en Seguimiento sin caché. Conserva
cualquier reporte previo, incluso cerrado. Si falta, verifica el viaje en
RapiboyData y registra un caso abierto con el operador, ID, descripción, driver
y seller disponibles. La clave estable evita dos altas simultáneas desde el
asistente sin cambiar cómo se crean reportes manuales.

Si no se puede verificar o guardar el caso, no se intenta enviar. Si falla el
envío, el caso se conserva. La respuesta distingue ambos resultados.
