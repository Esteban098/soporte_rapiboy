-- Aditiva. No cambia usuarios, paquetes, RLS ni horarios de los workflows.
alter type public.rol_perfil add value if not exists 'bodeguero';

-- Retiro observado en la reserva actualmente asociada al viaje.
-- NULL significa que todavía no se encontró ese evento, nunca «salió».
alter table public.tracker_paquetes add column if not exists fecha_retirado timestamptz;
comment on column public.tracker_paquetes.fecha_retirado is
  'FechaCambioEstado observada en estado Retirado. Se conserva por jornada/reserva; una visita acredita salida sin inventar hora.';

create or replace function public.tracker_conservar_retiro_bodega()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.id_reserva is not distinct from old.id_reserva
     and new.fecha_ruta is not distinct from old.fecha_ruta then
    new.fecha_retirado := coalesce(new.fecha_retirado, old.fecha_retirado);
  elsif new.fecha_retirado is not distinct from old.fecha_retirado then
    -- Los upserts de detalle anteriores no nombran la columna nueva. Si
    -- cambia la reserva/jornada, esa marca ya no pertenece a esta asignación.
    new.fecha_retirado := null;
  end if;
  return new;
end; $$;
drop trigger if exists tracker_conservar_retiro_bodega on public.tracker_paquetes;
create trigger tracker_conservar_retiro_bodega before update on public.tracker_paquetes
for each row execute function public.tracker_conservar_retiro_bodega();
notify pgrst, 'reload schema';
