-- RLS para tablas Claro / Orderry master (staging). Service role conserva acceso batch.

alter table if exists public.ordery_orders enable row level security;
alter table if exists public.claro_report_stage_map enable row level security;

drop policy if exists "authenticated read orderry_orders" on public.ordery_orders;
drop policy if exists "service role manage orderry_orders" on public.ordery_orders;
drop policy if exists "authenticated read claro_report_stage_map" on public.claro_report_stage_map;
drop policy if exists "service role manage claro_report_stage_map" on public.claro_report_stage_map;

create policy "authenticated read orderry_orders" on public.ordery_orders
  for select to authenticated using (true);

create policy "service role manage orderry_orders" on public.ordery_orders
  for all to service_role using (true) with check (true);

create policy "authenticated read claro_report_stage_map" on public.claro_report_stage_map
  for select to authenticated using (true);

create policy "service role manage claro_report_stage_map" on public.claro_report_stage_map
  for all to service_role using (true) with check (true);

grant select on public.ordery_orders to authenticated;
grant select on public.claro_report_stage_map to authenticated;