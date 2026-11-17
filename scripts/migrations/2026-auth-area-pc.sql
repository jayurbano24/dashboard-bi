-- Área "PC" junto a Separación SAP

insert into public.role_area_access (role, area)
values
  ('despacho', 'PC'),
  ('supervisor', 'PC'),
  ('viewer', 'PC')
on conflict (role, area) do nothing;

create or replace function public.get_my_accessible_areas()
returns text[]
language plpgsql
stable
security definer
as $$
declare
  current_role text;
  profile_areas text[];
begin
  select role into current_role
  from public.user_roles
  where user_id = auth.uid()
  limit 1;

  if current_role is null then
    return array[]::text[];
  end if;

  if current_role = 'admin' then
    return array[
      'Gerencial', 'Backoffice', 'Taller', 'Bodega', 'Calidad',
      'ERP Xiaomi', 'Bono Técnico', 'Despacho', 'Separación SAP', 'PC'
    ];
  end if;

  select areas into profile_areas
  from public.user_profiles
  where user_id = auth.uid()
  limit 1;

  return coalesce(
    array(
      select distinct access.area
      from public.role_area_access access
      where access.role = current_role
        and access.area = any(coalesce(profile_areas, array[]::text[]))
      order by access.area
    ),
    array[]::text[]
  );
end;
$$;
