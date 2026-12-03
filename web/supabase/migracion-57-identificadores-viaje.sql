-- Requiere la rotación de devoluciones (53) y el control de Avisado (56).
begin;

do $$
declare
  tabla text;
begin
  foreach tabla in array array['mensual','mensual_historico','ayer','devoluciones_mensuales','devoluciones_historico'] loop
    execute format('alter table public.%I add column if not exists id_flex text, add column if not exists referencia_externa text', tabla);
  end loop;
  foreach tabla in array array['cancelados','cancelados_historico'] loop
    execute format('alter table public.%I add column if not exists referencia_externa text', tabla);
  end loop;
end
$$;

alter table public.tracker_paquetes add column if not exists id_flex text;

-- Índice común para las vistas que se vinculan solo con Viaje.Id.
create table if not exists public.viajes_identificadores (
  id bigint primary key,
  id_flex text,
  referencia_externa text
);
alter table public.viajes_identificadores enable row level security;
revoke all on public.viajes_identificadores from public, anon, authenticated;
grant select, insert, update on public.viajes_identificadores to service_role;
create index if not exists viajes_identificadores_flex_idx on public.viajes_identificadores(id_flex);
create index if not exists viajes_identificadores_ref_idx on public.viajes_identificadores(referencia_externa);

create or replace function public.registrar_identificadores_viaje(p_id bigint, p_flex text, p_referencia text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  flex text := nullif(btrim(p_flex), '');
  referencia text := nullif(btrim(p_referencia), '');
begin
  if referencia = p_id::text then referencia := null; end if;
  if flex is not null or referencia is not null then
    insert into public.viajes_identificadores as i (id, id_flex, referencia_externa) values (p_id, flex, referencia)
    on conflict (id) do update set
      id_flex = coalesce(excluded.id_flex, i.id_flex),
      referencia_externa = coalesce(excluded.referencia_externa, i.referencia_externa)
    where (i.id_flex, i.referencia_externa) is distinct from
      (coalesce(excluded.id_flex, i.id_flex), coalesce(excluded.referencia_externa, i.referencia_externa));
  end if;
  return true;
end
$$;
revoke all on function public.registrar_identificadores_viaje(bigint, text, text) from public, anon, authenticated;
grant execute on function public.registrar_identificadores_viaje(bigint, text, text) to service_role;

create or replace function public.indexar_identificadores_viaje()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  fila jsonb := to_jsonb(new);
begin
  perform public.registrar_identificadores_viaje(
    coalesce(fila->>'id_viaje', fila->>'id')::bigint,
    coalesce(fila->>'id_flex', fila->>'id_meli'),
    coalesce(fila->>'referencia_externa', fila->>'tracking_id')
  );
  return new;
end
$$;
revoke all on function public.indexar_identificadores_viaje() from public, anon, authenticated;

do $$
declare
  origen record;
begin
  for origen in select * from (values
    ('mensual', 'id_flex, referencia_externa'), ('mensual_historico', 'id_flex, referencia_externa'),
    ('ayer', 'id_flex, referencia_externa'), ('cancelados', 'id_meli, referencia_externa'),
    ('cancelados_historico', 'id_meli, referencia_externa'), ('tracker_paquetes', 'id_flex, tracking_id'),
    ('devoluciones_mensuales', 'id_flex, referencia_externa'), ('devoluciones_historico', 'id_flex, referencia_externa')
  ) as fuentes(tabla, columnas) loop
    execute format('drop trigger if exists indexar_identificadores on public.%I', origen.tabla);
    execute format('create trigger indexar_identificadores after insert or update of %s on public.%I for each row execute function public.indexar_identificadores_viaje()', origen.columnas, origen.tabla);
  end loop;
end
$$;

-- Aprovecha los identificadores ya disponibles en las dos fuentes existentes.
insert into public.viajes_identificadores (id, id_flex)
select coalesce(c.id, h.id), coalesce(nullif(btrim(c.id_meli), ''), nullif(btrim(h.id_meli), ''))
from public.cancelados c full join public.cancelados_historico h on h.id = c.id
where coalesce(nullif(btrim(c.id_meli), ''), nullif(btrim(h.id_meli), '')) is not null
on conflict (id) do nothing;
insert into public.viajes_identificadores as i (id, referencia_externa)
select id_viaje, tracking_id from public.tracker_paquetes where nullif(btrim(tracking_id), '') <> id_viaje::text
on conflict (id) do update set referencia_externa = excluded.referencia_externa
where i.referencia_externa is null;

create or replace function public.mover_a_historico(fecha_corte date)
returns table (pedidos_archivados bigint, cancelados_archivados bigint)
language plpgsql
set search_path = public
as $$
#variable_conflict use_column
declare
  pedidos_movidos bigint := 0;
  cancelados_movidos bigint := 0;
begin
  if fecha_corte is null then raise exception 'fecha_corte no puede ser null'; end if;

  insert into public.mensual_historico (
    id, fecha_creacion, fecha_programado, estado, id_usuario, repartidor,
    tienda, destino, poligono, visitas, valor_producto, id_flex, referencia_externa, cobrado, siniestro_avisado,
    motivo_siniestro, comentario_siniestro, reclamo_tienda, ubicacion,
    telefono, aviso, avisado_en, foto, editado_por, editado_en
  )
  select
    id, fecha_creacion, fecha_programado, estado, id_usuario, repartidor,
    tienda, destino, poligono, visitas, valor_producto, id_flex, referencia_externa, cobrado, siniestro_avisado,
    motivo_siniestro, comentario_siniestro, reclamo_tienda, ubicacion,
    telefono, aviso, avisado_en, foto, editado_por, editado_en
  from public.mensual
  where coalesce(fecha_creacion, fecha_programado) < fecha_corte
  for update
  on conflict (id) do update set
    fecha_creacion = excluded.fecha_creacion, fecha_programado = excluded.fecha_programado,
    estado = excluded.estado, id_usuario = excluded.id_usuario,
    repartidor = excluded.repartidor, tienda = excluded.tienda,
    destino = excluded.destino, poligono = excluded.poligono, visitas = excluded.visitas,
    valor_producto = excluded.valor_producto, cobrado = excluded.cobrado,
    siniestro_avisado = excluded.siniestro_avisado,
    id_flex = excluded.id_flex, referencia_externa = excluded.referencia_externa,
    motivo_siniestro = excluded.motivo_siniestro,
    comentario_siniestro = excluded.comentario_siniestro,
    reclamo_tienda = excluded.reclamo_tienda, ubicacion = excluded.ubicacion,
    telefono = excluded.telefono, aviso = excluded.aviso, avisado_en = excluded.avisado_en,
    foto = excluded.foto, editado_por = excluded.editado_por, editado_en = excluded.editado_en;

  delete from public.mensual m
   where coalesce(m.fecha_creacion, m.fecha_programado) < fecha_corte
     and exists (select 1 from public.mensual_historico h where h.id = m.id);
  get diagnostics pedidos_movidos = row_count;

  insert into public.cancelados_historico (
    id, id_meli, referencia_externa, tienda, estado_rbp, estado_meli, fecha_colectado, fecha_cancelado
  )
  select id, id_meli, referencia_externa, tienda, estado_rbp, estado_meli, fecha_colectado, fecha_cancelado
  from public.cancelados where fecha_colectado::date < fecha_corte
  on conflict (id) do update set
    id_meli = excluded.id_meli,
    referencia_externa = excluded.referencia_externa, tienda = excluded.tienda,
    estado_rbp = excluded.estado_rbp, estado_meli = excluded.estado_meli,
    fecha_colectado = excluded.fecha_colectado, fecha_cancelado = excluded.fecha_cancelado;

  delete from public.cancelados c
   where c.fecha_colectado::date < fecha_corte
     and exists (select 1 from public.cancelados_historico h where h.id = c.id);
  get diagnostics cancelados_movidos = row_count;
  return query select pedidos_movidos, cancelados_movidos;
end;
$$;

revoke all on function public.mover_a_historico(date) from public;
grant execute on function public.mover_a_historico(date) to postgres, service_role;
create or replace function public.rotar_devoluciones_historico()
returns table (archivadas bigint, retiradas bigint)
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  limite date := date_trunc('month', now() at time zone 'America/Mexico_City')::date;
begin
  lock table public.devoluciones_mensuales in share row exclusive mode;
  lock table public.devoluciones_historico in share row exclusive mode;

  insert into public.devoluciones_historico (
    mes, id, id_flex, referencia_externa, primera_devolucion, ultima_devolucion, fecha_devuelto, estado,
    repartidor, tienda, destino, poligono, fecha_programado, visitas, actualizado_en
  )
  select mes, id, id_flex, referencia_externa, primera_devolucion, ultima_devolucion, fecha_devuelto, estado,
    repartidor, tienda, destino, poligono, fecha_programado, visitas, actualizado_en
  from public.devoluciones_mensuales
  where mes < limite
  on conflict (mes, id) do update set
    id_flex = excluded.id_flex, referencia_externa = excluded.referencia_externa,
    primera_devolucion = excluded.primera_devolucion,
    ultima_devolucion = excluded.ultima_devolucion,
    fecha_devuelto = excluded.fecha_devuelto,
    estado = excluded.estado,
    repartidor = excluded.repartidor,
    tienda = excluded.tienda,
    destino = excluded.destino,
    poligono = excluded.poligono,
    fecha_programado = excluded.fecha_programado,
    visitas = excluded.visitas,
    actualizado_en = excluded.actualizado_en;
  get diagnostics archivadas = row_count;

  delete from public.devoluciones_mensuales where mes < limite;
  get diagnostics retiradas = row_count;
  return next;
end;
$$;

revoke all on function public.rotar_devoluciones_historico() from public, anon, authenticated;
grant execute on function public.rotar_devoluciones_historico() to service_role;

commit;
