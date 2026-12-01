-- Módulo PC: casos, catálogos, disposición y metadatos de PDF.
-- Los binarios viven en el bucket privado storage pc-evidencias.

create or replace function public.tiene_area_pc()
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select public.is_admin_user(auth.uid())
    or exists (
      select 1
      from public.user_roles
      where user_id = auth.uid()
        and role in ('admin', 'supervisor', 'despacho', 'viewer')
    );
$$;

revoke all on function public.tiene_area_pc() from public;
grant execute on function public.tiene_area_pc() to authenticated;

create table if not exists public.pc_casos (
  id text primary key,
  orden_caso text not null,
  orden_cliente text not null default '',
  cliente text not null default '',
  empresa text not null default '',
  direccion text not null default '',
  fecha_recoleccion text not null default '',
  project_id text not null default '',
  guardado boolean not null default false,
  creado_en timestamptz not null default now(),
  constraint pc_casos_id_chk check (id ~ '^[A-Za-z0-9-]{8,80}$'),
  constraint pc_casos_orden_chk check (orden_caso ~ '^PC-[0-9]{6}$'),
  constraint pc_casos_orden_unique unique (orden_caso)
);

create index if not exists pc_casos_guardado_idx on public.pc_casos (guardado);

create table if not exists public.pc_lineas (
  id text primary key,
  caso_id text not null references public.pc_casos (id) on delete cascade,
  marca text not null default '',
  modelo text not null default '',
  tipo_producto text not null default '',
  cantidad integer not null,
  series text[] not null default '{}',
  clasificacion_recc text[] not null default '{}',
  recc_cosmetica text[] not null default '{}',
  recc_funcionalidad text[] not null default '{}',
  flujo_r2 text[] not null default '{}',
  contiene_datos text not null default '',
  notas text not null default '',
  posicion integer not null default 0,
  constraint pc_lineas_id_chk check (id ~ '^[A-Za-z0-9-]{8,80}$'),
  constraint pc_lineas_cantidad_chk check (cantidad between 1 and 500),
  constraint pc_lineas_datos_chk check (contiene_datos in ('Y', 'N', ''))
);

create index if not exists pc_lineas_caso_idx on public.pc_lineas (caso_id);

create table if not exists public.pc_contador (
  id smallint primary key default 1,
  siguiente integer not null default 1,
  constraint pc_contador_unica_chk check (id = 1),
  constraint pc_contador_siguiente_chk check (siguiente between 1 and 1000000)
);

insert into public.pc_contador (id, siguiente)
values (1, 1)
on conflict (id) do nothing;

create table if not exists public.pc_borrador (
  id smallint primary key default 1,
  payload jsonb,
  constraint pc_borrador_unica_chk check (id = 1)
);

insert into public.pc_borrador (id, payload)
values (1, null)
on conflict (id) do nothing;

create table if not exists public.pc_catalogos (
  id text primary key,
  catalogo text not null,
  valores jsonb not null default '{}'::jsonb,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  constraint pc_catalogos_id_chk check (id ~ '^[A-Za-z0-9-]{1,80}$'),
  constraint pc_catalogos_tipo_chk check (catalogo in ('marca', 'modelo', 'sd', 'memoria', 'generacion', 'pantalla', 'recc'))
);

create index if not exists pc_catalogos_tipo_idx on public.pc_catalogos (catalogo);

create table if not exists public.pc_disposiciones (
  id text primary key,
  caso_id text not null,
  linea_id text not null,
  indice integer not null,
  orden text not null default '',
  cliente text not null default '',
  empresa text not null default '',
  equipo text not null default '',
  serie text not null default '',
  cosmetica text not null default '',
  funcionalidad text not null default '',
  flujo_r2 text not null default '',
  enviado_en timestamptz not null default now(),
  constraint pc_disposiciones_id_chk check (id ~ '^[A-Za-z0-9-]{8,80}$'),
  constraint pc_disposiciones_indice_chk check (indice between 0 and 500)
);

create index if not exists pc_disposiciones_serie_idx on public.pc_disposiciones (serie);

create table if not exists public.pc_evidencias (
  id uuid primary key,
  disposicion_id text not null references public.pc_disposiciones (id) on delete cascade,
  nombre text not null,
  tamano integer not null,
  storage_path text not null,
  informe jsonb,
  creado_en timestamptz not null default now(),
  constraint pc_evidencias_tamano_chk check (tamano between 1 and 10485760),
  constraint pc_evidencias_nombre_chk check (char_length(nombre) between 1 and 140),
  constraint pc_evidencias_path_chk check (storage_path ~ '^evidencias/[0-9a-f-]{36}\.pdf$')
);

create index if not exists pc_evidencias_disposicion_idx on public.pc_evidencias (disposicion_id);

alter table public.pc_casos enable row level security;
alter table public.pc_lineas enable row level security;
alter table public.pc_contador enable row level security;
alter table public.pc_borrador enable row level security;
alter table public.pc_catalogos enable row level security;
alter table public.pc_disposiciones enable row level security;
alter table public.pc_evidencias enable row level security;

drop policy if exists pc_casos_area on public.pc_casos;
create policy pc_casos_area on public.pc_casos
for all to authenticated
using ((select public.tiene_area_pc()))
with check ((select public.tiene_area_pc()));

drop policy if exists pc_lineas_area on public.pc_lineas;
create policy pc_lineas_area on public.pc_lineas
for all to authenticated
using ((select public.tiene_area_pc()))
with check ((select public.tiene_area_pc()));

drop policy if exists pc_contador_lectura on public.pc_contador;
create policy pc_contador_lectura on public.pc_contador
for select to authenticated
using ((select public.tiene_area_pc()));

drop policy if exists pc_borrador_area on public.pc_borrador;
create policy pc_borrador_area on public.pc_borrador
for all to authenticated
using ((select public.tiene_area_pc()))
with check ((select public.tiene_area_pc()));

drop policy if exists pc_catalogos_area on public.pc_catalogos;
create policy pc_catalogos_area on public.pc_catalogos
for all to authenticated
using ((select public.tiene_area_pc()))
with check ((select public.tiene_area_pc()));

drop policy if exists pc_disposiciones_area on public.pc_disposiciones;
create policy pc_disposiciones_area on public.pc_disposiciones
for all to authenticated
using ((select public.tiene_area_pc()))
with check ((select public.tiene_area_pc()));

drop policy if exists pc_evidencias_area on public.pc_evidencias;
create policy pc_evidencias_area on public.pc_evidencias
for all to authenticated
using ((select public.tiene_area_pc()))
with check ((select public.tiene_area_pc()));

revoke all on table public.pc_casos from public, anon;
revoke all on table public.pc_lineas from public, anon;
revoke all on table public.pc_contador from public, anon;
revoke all on table public.pc_borrador from public, anon;
revoke all on table public.pc_catalogos from public, anon;
revoke all on table public.pc_disposiciones from public, anon;
revoke all on table public.pc_evidencias from public, anon;

grant select, insert, update, delete on table public.pc_casos to authenticated;
grant select, insert, update, delete on table public.pc_lineas to authenticated;
grant select on table public.pc_contador to authenticated;
grant select, insert, update, delete on table public.pc_borrador to authenticated;
grant select, insert, update, delete on table public.pc_catalogos to authenticated;
grant select, insert, update, delete on table public.pc_disposiciones to authenticated;
grant select, insert, update, delete on table public.pc_evidencias to authenticated;

create or replace function public.pc_reservar_orden()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if not public.tiene_area_pc() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  update public.pc_contador
  set siguiente = siguiente + 1
  where id = 1
  returning siguiente - 1 into n;

  if n is null then
    raise exception 'contador' using errcode = '55000';
  end if;

  return 'PC-' || lpad(n::text, 6, '0');
end;
$$;

create or replace function public.pc_alinear_contador(minimo integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.tiene_area_pc() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if minimo is null or minimo < 1 or minimo > 1000000 then
    raise exception 'minimo' using errcode = '22023';
  end if;

  update public.pc_contador
  set siguiente = greatest(siguiente, minimo)
  where id = 1;
end;
$$;

revoke all on function public.pc_reservar_orden() from public, anon;
revoke all on function public.pc_alinear_contador(integer) from public, anon;
grant execute on function public.pc_reservar_orden() to authenticated;
grant execute on function public.pc_alinear_contador(integer) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pc-evidencias', 'pc-evidencias', false, 10485760, array['application/pdf']::text[])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists pc_evidencias_storage_select on storage.objects;
create policy pc_evidencias_storage_select on storage.objects
for select to authenticated
using (bucket_id = 'pc-evidencias' and (select public.tiene_area_pc()));

drop policy if exists pc_evidencias_storage_insert on storage.objects;
create policy pc_evidencias_storage_insert on storage.objects
for insert to authenticated
with check (bucket_id = 'pc-evidencias' and (select public.tiene_area_pc()));

drop policy if exists pc_evidencias_storage_update on storage.objects;
create policy pc_evidencias_storage_update on storage.objects
for update to authenticated
using (bucket_id = 'pc-evidencias' and (select public.tiene_area_pc()))
with check (bucket_id = 'pc-evidencias' and (select public.tiene_area_pc()));

drop policy if exists pc_evidencias_storage_delete on storage.objects;
create policy pc_evidencias_storage_delete on storage.objects
for delete to authenticated
using (bucket_id = 'pc-evidencias' and (select public.tiene_area_pc()));
