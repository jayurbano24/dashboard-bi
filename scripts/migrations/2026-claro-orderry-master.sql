-- Claro Mensual confiable: snapshot Orderry + extensión bitácora de estados
-- Ejecutar en Supabase SQL Editor (staging primero). No elimina despacho_conduce_rows.

-- ---------------------------------------------------------------------------
-- 1) Snapshot maestro de órdenes Orderry
-- ---------------------------------------------------------------------------
create table if not exists public.ordery_orders (
  order_id text primary key,
  order_number text not null,
  status_id integer,
  status_name text,
  tipo_ingreso text,
  canal_ingreso text,
  client_name text,
  client_phone text,
  imei text,
  serial text,
  brand text,
  model text,
  device_group text,
  warranty text,
  malfunction text,
  engineer_name text,
  created_at timestamptz,
  modified_at timestamptz,
  done_at timestamptz,
  closed_at timestamptz,
  snapshot_json jsonb,
  last_synced_at timestamptz not null default now(),
  created_at_local timestamptz not null default now(),
  updated_at_local timestamptz not null default now()
);

create index if not exists idx_ordery_orders_number on public.ordery_orders (order_number);
create index if not exists idx_ordery_orders_tipo_ingreso on public.ordery_orders (tipo_ingreso);
create index if not exists idx_ordery_orders_modified on public.ordery_orders (modified_at desc);

comment on table public.ordery_orders is
  'Fuente maestra de órdenes Orderry para reporte Claro. No reemplaza despacho_conduce_rows.';

-- ---------------------------------------------------------------------------
-- 2) Extensión bitácora order_status_history (append-only)
-- ---------------------------------------------------------------------------
alter table public.order_status_history
  add column if not exists order_name text,
  add column if not exists old_status_id integer,
  add column if not exists old_status_name text,
  add column if not exists received_at timestamptz not null default now(),
  add column if not exists changed_by text,
  add column if not exists raw_payload jsonb,
  add column if not exists date_trust text not null default 'ordery_webhook';

comment on column public.order_status_history.date_trust is
  'ordery_webhook | reception_fallback | scraper | reconciliation_snapshot | unavailable';

create index if not exists idx_order_status_history_order_name
  on public.order_status_history (order_name);

create index if not exists idx_order_status_history_received_at
  on public.order_status_history (received_at desc);

-- ---------------------------------------------------------------------------
-- 3) Configuración editable de etapas Claro (opcional; SSOT en código si vacío)
-- ---------------------------------------------------------------------------
create table if not exists public.claro_report_stage_map (
  id serial primary key,
  stage_key text not null unique,
  display_label text not null,
  orderry_status_ids integer[] default '{}',
  orderry_status_names text[] default '{}',
  report_column text not null,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

comment on table public.claro_report_stage_map is
  'Mapeo mantenible Orderry → columnas Claro. Puede sembrarse desde código; no borra historial.';

insert into public.claro_report_stage_map (stage_key, display_label, orderry_status_names, report_column, active)
values
  (
    'entrega_nota_credito',
    'Entregado nota de crédito',
    array['ENTREGADO-NOTA DE CREDITO']::text[],
    'Fecha Entregado Nota de Crédito',
    true
  ),
  (
    'entrega_cambio_agencia',
    'Entregado cambio en agencia',
    array['ENTREGADO -- CAMBIO EN AGENCIA', 'ENTREGADO - CAMBIO EN AGENCIA']::text[],
    'Fecha Entregado Cambio en Agencia',
    true
  ),
  (
    'bodega_nc_distribuidor',
    'Bodega NC distribuidor Claro',
    array['BODEGA N.C. DISTRIBUIDOR CLARO']::text[],
    'Fecha Bodega NC Distribuidor Claro',
    true
  )
on conflict (stage_key) do nothing;