-- Solo se interpolan códigos numéricos validados. El texto nunca entra al SQL.
WITH grupos AS (
  SELECT 1 AS tipo, id_usuario AS id, nombre, grupo_jid FROM public.sellers_activos WHERE activo
  UNION ALL
  SELECT 2, id_motoboy, nombre, grupo_jid FROM public.drivers_activos WHERE activo
), destinos AS (
  SELECT *, count(*) OVER (PARTITION BY grupo_jid) AS asignaciones FROM grupos
)
SELECT nombre, grupo_jid FROM destinos
WHERE tipo = {{ Number($json.tipo) }} AND id = {{ Number($json.id) }}
  AND grupo_jid ~ '^[0-9]+(-[0-9]+)?@g[.]us$' AND asignaciones = 1;
