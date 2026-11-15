begin;
alter table public.perfiles
  add column if not exists seguimiento_turno_semana text not null default 'libre' check (seguimiento_turno_semana in ('manana','tarde','libre')),
  add column if not exists seguimiento_sabado text not null default 'libre' check (seguimiento_sabado in ('manana','rotativo','libre')),
  add column if not exists seguimiento_rotacion_orden integer not null default 999;

create table if not exists public.seguimiento_turnos_config (
  id boolean primary key default true check (id),
  sabado_ancla date not null check (extract(dow from sabado_ancla) = 6),
  aviso_minutos integer not null default 30 check (aviso_minutos between 5 and 120)
);
with inicial as (
  insert into public.seguimiento_turnos_config (id, sabado_ancla) values (true, '2026-11-14') on conflict do nothing returning id
)
update public.perfiles set
  seguimiento_turno_semana = case when email in ('esteban@rapiboy.com','candelaria@rapiboy.com') then 'manana' else 'tarde' end,
  seguimiento_sabado = case when email='esteban@rapiboy.com' then 'manana' else 'rotativo' end,
  seguimiento_rotacion_orden = case when email='marianela@rapiboy.com' then 1 when email='agustin@rapiboy.com' then 2 else 0 end
where email in ('esteban@rapiboy.com','candelaria@rapiboy.com','marianela@rapiboy.com','agustin@rapiboy.com') and exists(select 1 from inicial);
alter table public.seguimiento_turnos_config enable row level security;
revoke all on public.seguimiento_turnos_config from anon, authenticated;
grant all on public.seguimiento_turnos_config to service_role;

alter table public.seguimiento
  add column if not exists flujo_etapa text not null default 'por_retomar' check (flujo_etapa in ('por_retomar','en_atencion','en_espera')),
  add column if not exists flujo_version bigint not null default 0,
  add column if not exists proximo_paso text,
  add column if not exists revisar_en timestamptz,
  add column if not exists destino_turno text check (destino_turno in ('manana','tarde')),
  add column if not exists destino_fecha date,
  add column if not exists destino_persona text;
update public.seguimiento set flujo_etapa = 'en_atencion' where tomado_por is not null and flujo_version=0 and flujo_etapa='por_retomar';

create table if not exists public.seguimiento_actividad (
  id uuid primary key default gen_random_uuid(),
  seguimiento_id uuid not null references public.seguimiento(id) on delete cascade,
  tipo text not null check (tipo in ('INICIAL','COMENTARIO','PASE','CONTINUAR','ESPERA','CIERRE','REAPERTURA','EDICION')),
  texto text not null default '' check (length(texto) <= 4000),
  actor text not null,
  creada_en timestamptz not null default clock_timestamp()
);
create unique index if not exists seguimiento_actividad_inicial on public.seguimiento_actividad(seguimiento_id) where tipo = 'INICIAL';
create index if not exists seguimiento_actividad_caso on public.seguimiento_actividad(seguimiento_id, creada_en desc, id);
alter table public.notificaciones drop constraint if exists notificaciones_tipo_check;
alter table public.notificaciones add constraint notificaciones_tipo_check
  check(tipo in ('mencion','demora_paquete','seguimiento_vencido','tienda_sin_grupo','seguimiento_actualizacion'));
create table if not exists public.seguimiento_lecturas (
  seguimiento_id uuid not null references public.seguimiento(id) on delete cascade,
  usuario text not null,
  visto_hasta timestamptz not null,
  primary key (seguimiento_id, usuario)
);
alter table public.seguimiento_actividad enable row level security;
alter table public.seguimiento_lecturas enable row level security;
revoke all on public.seguimiento_actividad, public.seguimiento_lecturas from anon, authenticated;
grant select, insert on public.seguimiento_actividad to service_role;
grant select, insert, update on public.seguimiento_lecturas to service_role;
insert into public.seguimiento_actividad (seguimiento_id,tipo,texto,actor,creada_en)
select id,'INICIAL',left(comentario_original,4000),creado_por,created_at from public.seguimiento
on conflict do nothing;

-- Audita también los formularios y botones anteriores, conservando compatibilidad.
create or replace function public.seguimiento_auditar_cambios() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if TG_OP = 'INSERT' then
    insert into public.seguimiento_actividad(seguimiento_id,tipo,texto,actor)
    values(new.id,'INICIAL',left(new.comentario_original,4000),new.creado_por);
  else
    if new.comentario_original is distinct from old.comentario_original then
      insert into public.seguimiento_actividad(seguimiento_id,tipo,texto,actor)
      values(new.id,'EDICION',left(new.comentario_original,4000),coalesce(new.comentario_actualizado_por,new.creado_por));
    end if;
    if new.estado is distinct from old.estado then
      insert into public.seguimiento_actividad(seguimiento_id,tipo,texto,actor)
      values(new.id,case when new.estado::text = 'cerrado' then 'CIERRE' else 'REAPERTURA' end,'',coalesce(nullif(current_setting('rapiboy.seguimiento_actor',true),''),new.atendido_por,old.atendido_por,new.creado_por));
    end if;
  end if;
  return new;
end; $$;
drop trigger if exists seguimiento_auditar_cambios on public.seguimiento;
create trigger seguimiento_auditar_cambios after insert or update of comentario_original,estado on public.seguimiento
for each row execute function public.seguimiento_auditar_cambios();

create or replace function public.seguimiento_sincronizar_flujo() returns trigger
language plpgsql set search_path = public as $$
begin
  if new is distinct from old and new.flujo_version = old.flujo_version then new.flujo_version := old.flujo_version+1; end if;
  if new.tomado_por is distinct from old.tomado_por and new.flujo_etapa=old.flujo_etapa then
    new.flujo_etapa := case when new.tomado_por is null then 'por_retomar' else 'en_atencion' end;
  end if;
  if new.estado::text='abierto' and old.estado::text='cerrado' then
    new.flujo_etapa := 'por_retomar'; new.proximo_paso := null; new.revisar_en := null;
    new.destino_turno := null; new.destino_fecha := null; new.destino_persona := null;
  end if;
  return new;
end; $$;
drop trigger if exists seguimiento_sincronizar_flujo on public.seguimiento;
create trigger seguimiento_sincronizar_flujo before update on public.seguimiento for each row execute function public.seguimiento_sincronizar_flujo();

create or replace function public.seguimiento_operar_turno(
  p_id uuid, p_actor text, p_accion text, p_version bigint,
  p_texto text default '', p_proximo text default null, p_revision timestamptz default null,
  p_turno text default null, p_fecha date default null, p_persona text default null,
  p_destinatarios text[] default '{}'
) returns jsonb language plpgsql security definer set search_path = public as $$
declare s public.seguimiento%rowtype; v_actor text := lower(btrim(p_actor)); v_admin boolean; v_evento uuid;
begin
  select rol = 'admin' into v_admin from public.perfiles where email = v_actor and activo and rol in ('admin','operador');
  if not found then raise exception 'Sin permiso'; end if;
  if p_accion not in ('COMENTARIO','PASE','CONTINUAR','ESPERA','CIERRE','REAPERTURA') then raise exception 'Acción inválida'; end if;
  if length(coalesce(p_texto,'')) > 4000 or length(coalesce(p_proximo,'')) > 1000 then raise exception 'Texto demasiado largo'; end if;
  select * into s from public.seguimiento where id = p_id for update;
  if not found then return jsonb_build_object('ok',false,'error','El caso ya no existe.'); end if;
  if p_accion <> 'COMENTARIO' and s.flujo_version <> p_version then
    return jsonb_build_object('ok',false,'error','El caso cambió. Actualizá antes de continuar.');
  end if;
  if s.estado::text = 'cerrado' and p_accion not in ('COMENTARIO','REAPERTURA') then
    return jsonb_build_object('ok',false,'error','El caso está cerrado.');
  end if;
  if p_accion='REAPERTURA' and s.estado::text <> 'cerrado' then return jsonb_build_object('ok',true); end if;
  perform set_config('rapiboy.seguimiento_actor',v_actor,true);
  if p_accion in ('PASE','ESPERA') and (nullif(btrim(p_proximo),'') is null or p_revision is null or p_revision < now()) then
    return jsonb_build_object('ok',false,'error','Indicá el próximo paso y una revisión futura.');
  end if;
  if p_accion in ('PASE','ESPERA') and s.tomado_por is not null and s.tomado_por <> v_actor and not v_admin then
    return jsonb_build_object('ok',false,'error','Solo el responsable o un admin puede dejar el pase.');
  end if;
  if p_accion = 'PASE' and (p_turno is null or p_turno not in ('manana','tarde') or p_fecha is null or extract(dow from p_fecha) = 0) then
    return jsonb_build_object('ok',false,'error','El pase requiere un turno operativo.');
  end if;
  if p_persona is not null and not exists(select 1 from public.perfiles where email = p_persona and activo and rol in ('admin','operador')) then raise exception 'Destinatario inválido'; end if;
  if p_accion = 'COMENTARIO' then
    if nullif(btrim(p_texto),'') is null then raise exception 'Escribí un comentario'; end if;
  elsif p_accion = 'CONTINUAR' then
    if s.flujo_etapa = 'en_atencion' and s.tomado_por is not null and s.tomado_por <> v_actor and not v_admin then
      return jsonb_build_object('ok',false,'error','Otra persona está gestionando el caso. Pedile el pase.');
    end if;
    update public.seguimiento set tomado_por=v_actor,tomado_en=now(),flujo_etapa='en_atencion',destino_persona=null,destino_turno=null,destino_fecha=null where id=p_id;
  elsif p_accion in ('PASE','ESPERA') then
    update public.seguimiento set proximo_paso=btrim(p_proximo),revisar_en=p_revision,
      flujo_etapa=case when p_accion='PASE' then 'por_retomar' else 'en_espera' end,
      tomado_por=case when p_accion='PASE' then null else tomado_por end,
      tomado_en=case when p_accion='PASE' then null else tomado_en end,
      destino_turno=case when p_accion='PASE' then p_turno else null end,
      destino_fecha=case when p_accion='PASE' then p_fecha else null end,
      destino_persona=case when p_accion='PASE' then p_persona else null end where id=p_id;
  elsif p_accion = 'CIERRE' then
    update public.seguimiento set estado='cerrado',atendido_por=v_actor,atendido_en=now() where id=p_id;
  elsif p_accion = 'REAPERTURA' then
    update public.seguimiento set estado='abierto',atendido_por=null,atendido_en=null,abierto_en=now(),tomado_por=null,tomado_en=null,
      flujo_etapa='por_retomar',destino_persona=null,destino_turno=null,destino_fecha=null where id=p_id;
  end if;
  update public.seguimiento set flujo_version=flujo_version+1 where id=p_id;
  -- Cierre/reapertura ya se auditan por el trigger compatible.
  if p_accion not in ('CIERRE','REAPERTURA') then
    insert into public.seguimiento_actividad(seguimiento_id,tipo,texto,actor)
    values(p_id,p_accion,case when p_accion in ('PASE','ESPERA') then concat_ws(E'\n',nullif(btrim(p_texto),''),'Próximo paso: '||btrim(p_proximo)) else btrim(p_texto) end,v_actor)
    returning id into v_evento;
  end if;
  if v_evento is not null then
    insert into public.notificaciones(destinatario,tipo,autor,seguimiento_id,caso_id,extracto,clave)
    select distinct p.email,'seguimiento_actualizacion',v_actor,p_id,s.caso_id,
      case when p_accion='PASE' then 'Pase de turno: '||left(p_proximo,180) else 'Nueva actividad en el seguimiento' end,
      'seguimiento-evento:'||v_evento
    from public.perfiles p
    where p.activo and p.rol in ('admin','operador') and p.email <> v_actor
      and (p.email=s.creado_por or p.email=s.tomado_por or p.email=p_persona or p.email=any(coalesce(p_destinatarios,'{}')))
    on conflict(destinatario,clave) do nothing;
  end if;
  return jsonb_build_object('ok',true,'evento',v_evento);
end; $$;

create or replace function public.seguimiento_marcar_leido(p_id uuid,p_usuario text,p_hasta timestamptz)
returns void language sql security definer set search_path = public as $$
  insert into public.seguimiento_lecturas(seguimiento_id,usuario,visto_hasta)
  select p_id,lower(btrim(p_usuario)),least(p_hasta,now())
  where p_hasta is not null and exists(select 1 from public.perfiles where email=lower(btrim(p_usuario)) and activo and rol in ('admin','operador'))
  on conflict(seguimiento_id,usuario) do update set visto_hasta=greatest(seguimiento_lecturas.visto_hasta,excluded.visto_hasta);
$$;
revoke all on function public.seguimiento_operar_turno(uuid,text,text,bigint,text,text,timestamptz,text,date,text,text[]) from public,anon,authenticated;
grant execute on function public.seguimiento_operar_turno(uuid,text,text,bigint,text,text,timestamptz,text,date,text,text[]) to service_role;
revoke all on function public.seguimiento_marcar_leido(uuid,text,timestamptz) from public,anon,authenticated;
grant execute on function public.seguimiento_marcar_leido(uuid,text,timestamptz) to service_role;

create or replace function public.seguimiento_resumen_actividad(p_ids uuid[],p_usuario text)
returns table(seguimiento_id uuid,nuevas bigint,ultima_en timestamptz)
language sql security definer set search_path = public as $$
  select a.seguimiento_id,count(*) filter(where a.tipo <> 'INICIAL' and a.actor <> lower(p_usuario) and a.creada_en > coalesce(l.visto_hasta,'-infinity'::timestamptz)),max(a.creada_en)
  from public.seguimiento_actividad a left join public.seguimiento_lecturas l on l.seguimiento_id=a.seguimiento_id and l.usuario=lower(p_usuario)
  where a.seguimiento_id=any(p_ids) group by a.seguimiento_id;
$$;
revoke all on function public.seguimiento_resumen_actividad(uuid[],text) from public,anon,authenticated;
grant execute on function public.seguimiento_resumen_actividad(uuid[],text) to service_role;

create or replace function public.seguimiento_configurar_turnos(p_actor text,p_ancla date,p_aviso integer,p_orden uuid[])
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_indice integer := 0;
begin
  if not exists(select 1 from public.perfiles where email=lower(p_actor) and activo and rol='admin') then raise exception 'Sin permiso'; end if;
  if p_ancla is null or extract(dow from p_ancla)<>6 or p_aviso not between 5 and 120 or p_aviso is null then raise exception 'Configuración inválida'; end if;
  if cardinality(p_orden) is distinct from (select count(*)::integer from public.perfiles where activo and rol in ('admin','operador') and seguimiento_sabado='rotativo')
     or cardinality(p_orden) is distinct from (select count(distinct x)::integer from unnest(p_orden) x)
     or exists(select 1 from unnest(p_orden) x where not exists(select 1 from public.perfiles where id=x and activo and rol in ('admin','operador') and seguimiento_sabado='rotativo')) then raise exception 'La rotación cambió. Actualizá Perfiles'; end if;
  update public.seguimiento_turnos_config set sabado_ancla=p_ancla,aviso_minutos=p_aviso where id;
  foreach v_id in array p_orden loop
    update public.perfiles set seguimiento_rotacion_orden=v_indice where id=v_id;
    v_indice := v_indice+1;
  end loop;
end; $$;
revoke all on function public.seguimiento_configurar_turnos(text,date,integer,uuid[]) from public,anon,authenticated;
grant execute on function public.seguimiento_configurar_turnos(text,date,integer,uuid[]) to service_role;
commit;
