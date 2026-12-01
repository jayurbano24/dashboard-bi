/**
 * Reconciliación: compara estado actual en orderry_orders vs último evento en bitácora.
 * No inventa transiciones intermedias — solo un snapshot si falta el estado actual.
 */
import { getSupabaseAdmin, insertOrderStatusHistory } from '@/lib/supabase-store';
import { buildOrderStatusSourceEventId } from '@/lib/order-status-history';

export type ReconcileOrderryStatusResult = {
  scanned: number;
  inserted: number;
  skipped: number;
};

export async function reconcileOrderryStatusSnapshot(options?: {
  limit?: number;
  modifiedAfter?: string;
}): Promise<ReconcileOrderryStatusResult> {
  const supabase = getSupabaseAdmin();
  const limit = options?.limit ?? 200;
  const modifiedAfter =
    options?.modifiedAfter ??
    new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const { data: orders, error } = await supabase
    .from('ordery_orders')
    .select('order_id, order_number, status_id, status_name, modified_at')
    .not('status_id', 'is', null)
    .gte('modified_at', modifiedAfter)
    .order('modified_at', { ascending: false })
    .limit(limit);

  if (error) {
    if (error.message.includes('ordery_orders')) {
      return { scanned: 0, inserted: 0, skipped: 0 };
    }
    throw new Error(error.message);
  }

  let inserted = 0;
  let skipped = 0;

  for (const order of orders ?? []) {
    const orderId = String(order.order_id);
    const statusId = Number(order.status_id);
    if (!Number.isFinite(statusId) || statusId <= 0) {
      skipped += 1;
      continue;
    }

    const { data: lastEvents } = await supabase
      .from('order_status_history')
      .select('status_id, changed_at')
      .eq('order_id', orderId)
      .order('changed_at', { ascending: false })
      .limit(1);

    const last = lastEvents?.[0];
    if (last && Number(last.status_id) === statusId) {
      skipped += 1;
      continue;
    }

    const receivedAt = new Date().toISOString();
    const changedAt = (order.modified_at as string) || receivedAt;

    await insertOrderStatusHistory({
      order_id: orderId,
      order_name: String(order.order_number || ''),
      status_id: statusId,
      status_name: String(order.status_name || 'DESCONOCIDO'),
      old_status_id: last ? Number(last.status_id) : null,
      changed_at: changedAt,
      source: 'reconciliation_snapshot',
      source_event_id: buildOrderStatusSourceEventId({
        source: 'reconciliation_snapshot',
        orderId,
        statusId,
        eventAt: changedAt,
      }),
      received_at: receivedAt,
      date_trust: 'reception_fallback',
      raw_payload: { reconcile: true, order_id: orderId, status_id: statusId },
    });
    inserted += 1;
  }

  return { scanned: orders?.length ?? 0, inserted, skipped };
}