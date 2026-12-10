-- Autor del alta manual. No se infiere desde editado_por: puede ser otra persona.
begin;
alter table public.mensual add column if not exists siniestro_cargado_por text;
alter table public.mensual_historico add column if not exists siniestro_cargado_por text;

create or replace function public.conservar_autor_alta_siniestro()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if old.siniestro_cargado_por is not null then
      new.siniestro_cargado_por := old.siniestro_cargado_por;
      return new;
    end if;
  end if;
  -- La rotación copia columnas explícitas y borra Mensual después de insertar.
  -- Recuperar el autor aquí conserva la atribución sin cambiar los flujos n8n.
  if tg_table_name = 'mensual_historico' then
    new.siniestro_cargado_por := coalesce(
      (select m.siniestro_cargado_por from public.mensual m where m.id = new.id),
      new.siniestro_cargado_por
    );
  end if;
  return new;
end;
$$;
revoke all on function public.conservar_autor_alta_siniestro() from public, anon, authenticated;
drop trigger if exists conservar_autor_alta_siniestro on public.mensual;
create trigger conservar_autor_alta_siniestro before insert or update on public.mensual
for each row execute function public.conservar_autor_alta_siniestro();
drop trigger if exists conservar_autor_alta_siniestro on public.mensual_historico;
create trigger conservar_autor_alta_siniestro before insert or update on public.mensual_historico
for each row execute function public.conservar_autor_alta_siniestro();
notify pgrst, 'reload schema';
commit;
