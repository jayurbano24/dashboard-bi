import { fetchDespachoConduceRowsPaginated } from '@/lib/supabase-store';
import { fetchAllOrderryOrdersPaginated } from './generate-claro-from-orderry-master';
import { isClaroEntryChannel, normalizeEntryChannel } from '../shared/claro-stage-mapping';

export type ClaroReconciliationAlert = {
  code:
    | 'ORDER_NO_CONDUCE'
    | 'CONDUCE_NO_ORDER'
    | 'IMEI_MISMATCH'
    | 'CHANNEL_MISMATCH'
    | 'MULTIPLE_CONDUCE';
  order_number: string;
  order_id?: string;
  detail: string;
};

export async function buildClaroDespachoReconciliation(options?: {
  startDate?: string;
  endDate?: string;
}): Promise<{ alerts: ClaroReconciliationAlert[]; meta: Record<string, number> }> {
  const { rows: conduceRows, totalFetched: conduceCount } = await fetchDespachoConduceRowsPaginated(
    {
      startDate: options?.startDate,
      endDate: options?.endDate,
    },
  );

  const { rows: orderryRows } = await fetchAllOrderryOrdersPaginated();

  const claroOrders = orderryRows.filter((o) => isClaroEntryChannel(o.tipo_ingreso ?? ''));
  const byNumber = new Map<string, (typeof orderryRows)[0]>();
  for (const o of claroOrders) {
    const key = String(o.order_number || '').toUpperCase();
    if (key) byNumber.set(key, o);
  }

  const conduceByOrder = new Map<string, typeof conduceRows>();
  for (const row of conduceRows) {
    const name = String(row.orderName || '').toUpperCase();
    if (!name) continue;
    const list = conduceByOrder.get(name) ?? [];
    list.push(row);
    conduceByOrder.set(name, list);
  }

  const alerts: ClaroReconciliationAlert[] = [];

  for (const order of claroOrders) {
    const name = String(order.order_number || '').toUpperCase();
    const conducts = conduceByOrder.get(name);
    if (!conducts?.length) {
      alerts.push({
        code: 'ORDER_NO_CONDUCE',
        order_number: name,
        order_id: order.order_id,
        detail: 'Orden Claro en orderry_orders sin filas de conduce en el rango.',
      });
      continue;
    }
    if (conducts.length > 1) {
      alerts.push({
        code: 'MULTIPLE_CONDUCE',
        order_number: name,
        order_id: order.order_id,
        detail: `${conducts.length} conduces en despacho_conduce_rows.`,
      });
    }
    const snap = (order.snapshot_json ?? {}) as Record<string, unknown>;
    const asset = snap.asset as { uid?: string; serial?: string } | undefined;
    const orderImei = String(asset?.uid || asset?.serial || '').trim();
    const conduceImei = String(conducts[0].imei || conducts[0].serie || '').trim();
    if (orderImei && conduceImei && orderImei !== conduceImei) {
      alerts.push({
        code: 'IMEI_MISMATCH',
        order_number: name,
        order_id: order.order_id,
        detail: `Orderry=${orderImei} vs conduce=${conduceImei}`,
      });
    }
    const conduceChannel = normalizeEntryChannel(
      String(conducts[0].tipoIngreso || conducts[0].operador || ''),
    );
    const orderChannel = normalizeEntryChannel(order.tipo_ingreso || '');
    if (conduceChannel && orderChannel && conduceChannel !== orderChannel) {
      alerts.push({
        code: 'CHANNEL_MISMATCH',
        order_number: name,
        order_id: order.order_id,
        detail: `Orderry=${orderChannel} vs conduce=${conduceChannel}`,
      });
    }
  }

  for (const [name, rows] of conduceByOrder) {
    const channel = normalizeEntryChannel(String(rows[0].tipoIngreso || rows[0].operador || ''));
    if (!isClaroEntryChannel(channel)) continue;
    if (!byNumber.has(name)) {
      alerts.push({
        code: 'CONDUCE_NO_ORDER',
        order_number: name,
        detail: 'Conduce Claro sin orden en orderry_orders (sync pendiente o pistoleo huérfano).',
      });
    }
  }

  return {
    alerts,
    meta: {
      conduceRows: conduceCount,
      orderryClaroOrders: claroOrders.length,
      alertCount: alerts.length,
    },
  };
}