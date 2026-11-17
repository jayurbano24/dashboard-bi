-- Repara políticas RLS en user_roles (quedaron en cero y bloquean el alta desde Crear cuenta).

drop policy if exists "users can view own role" on public.user_roles;
drop policy if exists "users can create own viewer role" on public.user_roles;
drop policy if exists "admins can manage all roles" on public.user_roles;
drop policy if exists "admins can update roles" on public.user_roles;
drop policy if exists "admins can delete roles" on public.user_roles;
drop policy if exists "users can read role row" on public.user_roles;
drop policy if exists "admins can manage roles" on public.user_roles;

create policy "users can view own role" on public.user_roles
  for select using (auth.uid() = user_id or public.is_admin_user(auth.uid()));

create policy "users can create own viewer role" on public.user_roles
  for insert with check (
    (auth.uid() = user_id and role = 'viewer')
    or public.is_admin_user(auth.uid())
  );

create policy "admins can update roles" on public.user_roles
  for update using (public.is_admin_user(auth.uid()))
  with check (public.is_admin_user(auth.uid()));

create policy "admins can delete roles" on public.user_roles
  for delete using (public.is_admin_user(auth.uid()));

-- Usuarios en auth sin fila en user_roles (registro incompleto).
insert into public.user_roles (user_id, role)
select u.id, 'viewer'
from auth.users u
where not exists (select 1 from public.user_roles ur where ur.user_id = u.id)
on conflict (user_id) do nothing;

insert into public.user_profiles (user_id, first_name, last_name, areas)
select
  u.id,
  coalesce(
    nullif(trim(u.raw_user_meta_data->>'first_name'), ''),
    nullif(trim(split_part(coalesce(u.raw_user_meta_data->>'name', 'Usuario'), ' ', 1)), ''),
    'Usuario'
  ),
  coalesce(
    nullif(trim(u.raw_user_meta_data->>'last_name'), ''),
    nullif(trim(regexp_replace(coalesce(u.raw_user_meta_data->>'name', ''), '^\S+\s*', '')), ''),
    'Nuevo'
  ),
  coalesce(
    (
      select array_agg(value::text)
      from jsonb_array_elements_text(u.raw_user_meta_data->'areas') as value
    ),
    array[]::text[]
  )
from auth.users u
where not exists (select 1 from public.user_profiles up where up.user_id = u.id)
on conflict (user_id) do nothing;