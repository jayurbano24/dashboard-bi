import { getSupabaseAdmin } from '@/lib/supabase-store';
import { OrderryClient } from '@/lib/orderry/client';
import { orderToMasterRow } from '@/lib/orderry/sync-orderry-orders-master';

/** Tras cerrar conduce: snapshot completo en ordery_orders desde Orderry (no en pistoleo). */
export async function upsertOrderryOrdersFromOrderryApi(orderIds: number[]): Promise<number> {
  const unique = [...new Set(orderIds.filter((id) => Number.isFinite(id) && id > 0))];
  if (unique.length === 0) return 0;

  let client: OrderryClient;
  try {
    client = OrderryClient.fromEnv();
  } catch {
    return 0;
  }

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return 0;
  }

  const rows = [];
  for (const id of unique) {
    try {
      const order = await client.getOrderById(id);
      rows.push(orderToMasterRow(order));
    } catch {
      // orden puntual omitida
    }
  }

  if (rows.length === 0) return 0;

  const { error } = await supabase.from('ordery_orders').upsert(rows, { onConflict: 'order_id' });
  if (error && !error.message.includes('ordery_orders')) {
    throw new Error(error.message);
  }

  return rows.length;
}