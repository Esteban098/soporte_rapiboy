begin;
create table if not exists public.paquetes_despachar (
  id bigint primary key check (id > 0),
  estado text not null,
  tienda text,
  repartidor text,
  domicilio text,
  poligono text,
  ubicacion text,
  telefono text,
  comentario text not null check (length(btrim(comentario)) between 1 and 2000),
  cargado_por text not null,
  actualizado_en timestamptz not null default now()
);
alter table public.paquetes_despachar enable row level security;
revoke all on public.paquetes_despachar from public, anon, authenticated;
grant select, insert, update, delete on public.paquetes_despachar to service_role;
notify pgrst, 'reload schema';
commit;
