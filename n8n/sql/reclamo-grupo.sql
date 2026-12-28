-- Una sola asignación activa en ambos sentidos. Una fila incluso sin grupo.
WITH destino AS (
  SELECT nombre, grupo_jid FROM public.drivers_activos
  WHERE activo AND id_motoboy = {{ Number($json.driverId || 0) }}
    AND grupo_jid ~ '^[0-9]+(-[0-9]+)?@g[.]us$'
)
SELECT min(nombre) AS driver, min(grupo_jid) AS grupo
FROM destino
HAVING count(*) = 1 AND (
  SELECT count(*) FROM public.drivers_activos d
  WHERE d.activo AND d.grupo_jid = (SELECT min(grupo_jid) FROM destino)
) = 1;
