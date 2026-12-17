-- Mensual conserva el nombre histórico del driver. Normalizar el cruce y
-- descartar nombres con grupos diferentes evita destinatarios ambiguos.
with directorio as (
  select id_motoboy, nombre, grupo_jid,
         lower(regexp_replace(
           translate(btrim(nombre), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'),
           '\s+', ' ', 'g')) as clave_repartidor
  from public.drivers_activos
  where activo = true
    and grupo_jid ~ '^[0-9]+(-[0-9]+)?@g[.]us$'
)
select min(id_motoboy) as "ID", min(nombre) as "nombre ", min(nombre) as nombre,
       min(nombre) as "Repartidor",
       min(grupo_jid) as waha, min(grupo_jid) as "Id Grupo", clave_repartidor
from directorio
where clave_repartidor <> ''
group by clave_repartidor
having count(distinct grupo_jid) = 1
order by clave_repartidor;
