-- Requiere 56 y 58. Cargado por identifica al responsable del aviso, no del alta.
begin;

create or replace function public.conservar_autor_alta_siniestro()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- La RPC inserta primero la auditoría y después actualiza el paquete, bajo
  -- bloqueo de fila. También cubre el aviso implícito al marcar Cobrado.
  -- Conservar el último aviso humano aunque después se desmarque.
  new.siniestro_cargado_por := (
    select btrim(h.cambiado_por)
    from public.siniestrados_avisos_historial h
    where h.viaje_id = new.id and h.avisado_nuevo is true
      and h.cambiado_por <> 'migracion-56'
      and nullif(btrim(h.cambiado_por), '') is not null
    order by h.id desc
    limit 1
  );
  return new;
end;
$$;
revoke all on function public.conservar_autor_alta_siniestro() from public, anon, authenticated;

-- Los triggers de 58 siguen vigentes en ambas tablas. Recalcular también
-- atribuciones incorrectas al creador; no usar editado_por como respaldo.
update public.mensual set siniestro_cargado_por = null;
update public.mensual_historico set siniestro_cargado_por = null;

comment on column public.mensual.siniestro_cargado_por is
  'Usuario del último aviso humano auditado del siniestro; no es el autor del alta.';
comment on column public.mensual_historico.siniestro_cargado_por is
  'Usuario del último aviso humano auditado del siniestro; no es el autor del alta.';
notify pgrst, 'reload schema';
commit;
