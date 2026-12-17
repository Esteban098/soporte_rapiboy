# Directorios y avisos: revisión del 17 de diciembre de 2026

El envío de información aportada por una tienda, CEDIS y Pendientes toman los
vínculos de WhatsApp de `public.drivers_activos`, la misma base usada por la
plataforma. La lectura devuelve los alias de columnas que esperan los selectores
existentes (`ID`, `Id Chofer`, `nombre ` y `waha`). Solo admite drivers activos y
JID de grupo válidos. Los SQL están en `sql/directorio-drivers-*.sql`.

Mensual conserva el nombre histórico del driver. Sus avisos cruzan nombres sin
acentos, sin diferencias entre mayúsculas y minúsculas y con espacios
normalizados. Si un nombre coincide con grupos diferentes, se excluye del envío
hasta corregir el directorio. Las otras selecciones siguen usando el ID.

## Flujos afectados

| Flujo en n8n | Corrección |
|---|---|
| `qttrWEVzpdcAsKAx` · Plataforma Soporte 1 | Los avisos y reclamos leen los grupos de Supabase; el aviso cruza el nombre normalizado. Conserva la confirmación `AVISADO` después del envío. |
| `PGHtBFcsnPtdkuDp` · Llegada CEDIS | Ambas ramas leen el directorio de Supabase y conservan las listas de planificación, exclusión de colectas y llegadas registradas. Los lectores de llegadas/colectas mantienen `alwaysOutputData` para continuar cuando no hay movimientos. |
| `w6xCmiaTXPt1RdCk` · Pendientes | Reemplaza la libreta de drivers vacía por el directorio de Supabase. |
| `dVobmDR20sQPFkDN` · DB_Webhook | Consulta el origen antes de limpiar cada hoja, conserva sus cabeceras, reemite todas las filas y usa Clear en lugar de eliminar un número fijo de filas. Las dos consultas de sellers omiten el join a `Zona`, que no aporta datos ni filtros de negocio y carece de permiso SELECT. |

`compatibilidad-directorios.mjs` aplica exclusivamente estos cambios a una copia
del flujo leído de la API. Recibe la credencial Postgres ya configurada en el
flujo principal; no contiene claves ni reemplaza nodos de envío. La plantilla
`03-whatsapp-apagado.json` conserva sus envíos deshabilitados al importarla.

## Comprobaciones

- Se revisaron 47 configuraciones de workflows, sus dependencias y las
  ejecuciones recientes de los flujos operativos.
- Se comprobaron 39 consultas activas con metadatos SQL Server. Dos fallaban
  por el permiso de `dbo.Zona`; cinco consultas con temporales o salidas de
  estructuras distintas no se pueden resolver con ese mecanismo.
- La conexión permite SELECT sobre las tablas principales de `dbo`. El esquema
  `VistasOperativas` es visible, pero sus 194 vistas no tienen permiso SELECT;
  no sustituir las tablas por esas vistas sin autorización del DBA.
- Las pruebas en n8n sustituyen envíos, escrituras y esperas por simulaciones.
  Se comprobaron avisos, las dos ramas CEDIS, Pendientes y las lecturas del directorio.
  La prueba de la hoja valida que las 108 filas de drivers y 284 de sellers
  lleguen completas hasta la salida simulada. La sincronización real posterior
  completó la limpieza y carga de ambas hojas: 108 drivers y 284 sellers. La
  relectura del directorio recuperado encontró 108 IDs y 98 grupos válidos;
  los diez registros sin coincidencia de grupo mantienen su error de búsqueda
  en la hoja, y los lectores de Supabase excluyen JID inválidos.
- Ninguna prueba de selección envía mensajes ni marca casos como avisados.

Pruebas locales: `node --test n8n/compatibilidad-directorios.test.mjs`.

## Bloqueo independiente: Asistencia

`YhE6J0J8XZ4oBp33` falla al abrir el PostgreSQL externo de votos con
`self-signed certificate in certificate chain`, antes de ejecutar el SELECT.
La reparación corresponde a la cadena de certificados de ese servidor o a la
CA de confianza configurada en n8n. No desactivar la validación TLS para ocultar
el error. Hasta corregir esa conexión, los votos no llegan a la plataforma.
