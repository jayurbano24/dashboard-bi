import { getSupabaseAdmin } from '@/lib/supabase-store';
import { resolveEstadoCatalogoBatch } from '@/lib/orderry-status-catalog';
import { OrderryClient } from './client';
import { extractOrderryOrderSnapshot } from '@/lib/orderry-order-snapshot';
import { getSyncState, setSyncState } from './sync-state';
import type { OrderryOrder } from './types';

const SYNC_KEY = 'ordery_orders_master_last_sync';

export type SyncOrderryOrdersMasterResult = {
  fetched: number;
  upserted: number;
  pages: number;
  updatedSince: string;
  finishedAt: string;
};

export function orderToMasterRow(order: OrderryOrder, statusLabel?: string) {
  const snap = extractOrderryOrderSnapshot(order as Record<string, unknown>);
  const orderId = String(order.id);
  const orderNumber = String(order.number ?? order.name ?? orderId);
  return {
    order_id: orderId,
    order_number: orderNumber,
    status_id: order.status?.id ?? null,
    status_name: statusLabel || snap.estado || order.status?.name || null,
    tipo_ingreso: snap.tipoIngreso || null,
    canal_ingreso: snap.canalIngreso || null,
    client_name: snap.cliente || null,
    client_phone: snap.telefono || null,
    imei: snap.serie || order.asset?.uid || order.imei || null,
    serial: snap.serie || null,
    brand: snap.marca || null,
    model: snap.modelo || null,
    device_group: snap.grupoDispositivo || null,
    warranty: snap.garantia || null,
    malfunction: snap.falla || null,
    engineer_name:
      String((order.engineer as { name?: string } | undefined)?.name || (order.assigned_to as { name?: string } | undefined)?.name || '').trim() ||
      null,
    created_at: order.created_at ?? null,
    modified_at: order.modified_at ?? null,
    done_at: order.done_at ?? null,
    closed_at: order.closed_at ?? null,
    snapshot_json: order as unknown as Record<string, unknown>,
    last_synced_at: new Date().toISOString(),
    updated_at_local: new Date().toISOString(),
  };
}

async function resolveUpdatedSince(explicit?: string | Date): Promise<string> {
  if (explicit) return explicit instanceof Date ? explicit.toISOString() : explicit;
  const state = await getSyncState<{ updatedSince?: string }>(SYNC_KEY);
  if (state?.updatedSince) return state.updatedSince;
  const d = new Date();
  d.setDate(d.getDate() - 90);
  return d.toISOString();
}

export async function syncOrderryOrdersMaster(options?: {
  updatedSince?: string | Date;
  pageSize?: number;
  maxPages?: number;
  client?: OrderryClient;
}): Promise<SyncOrderryOrdersMasterResult> {
  const client = options?.client ?? OrderryClient.fromEnv();
  const pageSize = options?.pageSize ?? 50;
  const maxPages = options?.maxPages ?? 400;
  const updatedSince = await resolveUpdatedSince(options?.updatedSince);
  const supabase = getSupabaseAdmin();

  let page = 1;
  let totalPages = 1;
  let fetched = 0;
  let upserted = 0;
  let maxModifiedAt = updatedSince;

  while (page <= totalPages && page <= maxPages) {
    const batch = await client.listOrders({
      page,
      pageSize,
      updatedSince,
      sort: 'modified_at',
    });

    const orders = batch.data;
    fetched += orders.length;
    totalPages = Number(batch.paging?.total_pages || 1);

    const statusIds = orders
      .map((o) => o.status?.id)
      .filter((id): id is number => typeof id === 'number' && id > 0);
    const catalog = await resolveEstadoCatalogoBatch(statusIds);

    const rows = orders.map((order) => {
      const cat = order.status?.id ? catalog.get(order.status.id) : undefined;
      if (order.modified_at && order.modified_at > maxModifiedAt) maxModifiedAt = order.modified_at;
      return orderToMasterRow(order, cat?.estado);
    });

    if (rows.length > 0) {
      const { error } = await supabase.from('ordery_orders').upsert(rows, { onConflict: 'order_id' });
      if (error) {
        if (error.message.includes('ordery_orders')) {
          throw new Error(
            `Tabla orderry_orders no existe. Ejecute scripts/migrations/2026-claro-orderry-master.sql: ${error.message}`,
          );
        }
        throw new Error(`Error upsert orderry_orders: ${error.message}`);
      }
      upserted += rows.length;
    }

    page += 1;
  }

  await setSyncState(SYNC_KEY, { updatedSince: maxModifiedAt });

  return {
    fetched,
    upserted,
    pages: page - 1,
    updatedSince,
    finishedAt: new Date().toISOString(),
  };
}