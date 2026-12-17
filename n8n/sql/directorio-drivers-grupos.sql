-- Libreta operativa por ID: los vínculos de WhatsApp viven en Supabase.
-- No depende de la hoja intermedia ni modifica los grupos manuales.
select id_motoboy as "ID", id_motoboy as "Id Chofer", id_motoboy,
       nombre as "nombre ", nombre, grupo_jid as waha,
       grupo_jid as "Id Grupo", grupo_jid
from public.drivers_activos
where activo = true
  and grupo_jid ~ '^[0-9]+(-[0-9]+)?@g[.]us$'
order by id_motoboy;
