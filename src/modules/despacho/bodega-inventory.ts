import { getSupabaseAdmin } from '@/lib/supabase-store';
import {
  bodegaOrigenModoMatchesStatus,
  type DespachoOrigenModo,
  isBodegaOrigenModo,
} from '@/modules/despacho/orderry-dispatch-transitions';

export type BodegaInventarioRow = {
  orderId: number | null;
  ordenNumero: string;
  imei: string;
  marca: string;
  modelo: string;
  producto: string;
  estado: string;
  tipoIngreso: string;
  canalIngreso: string;
};

export type BodegaInventarioResult = {
  totalInBodega: number;
  orders: BodegaInventarioRow[];
  countSource: 'supabase_ordery_orders' | 'orderry_scan' | 'unavailable';
  listCap: number;
  partialList: boolean;
};

const LIST_CAP = 250;
const PAGE_SIZE = 1000;

function pickImei(row: { imei?: string | null; serial?: string | null }): string {
  const raw = String(row.imei ?? row.serial ?? '')
    .replace(/[\s\-]/g, '')
    .trim();
  return raw.length >= 8 ? raw : '';
}

export async function loadBodegaInventarioFromSupabase(
  modo: DespachoOrigenModo,
): Promise<BodegaInventarioResult | null> {
  if (!isBodegaOrigenModo(modo)) return null;

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return null;
  }

  const matches: BodegaInventarioRow[] = [];
  let from = 0;

  try {
    for (;;) {
      const { data, error } = await supabase
        .from('ordery_orders')
        .select(
          'order_id, order_number, status_name, imei, serial, brand, model, tipo_ingreso, canal_ingreso',
        )
        .range(from, from + PAGE_SIZE - 1);

      if (error) {
        if (error.message.includes('ordery_orders')) return null;
        throw error;
      }

      const page = data ?? [];
      for (const row of page) {
        const estado = String(row.status_name ?? '').trim();
        if (!bodegaOrigenModoMatchesStatus(estado, modo)) continue;
        const imei = pickImei(row);
        if (!imei) continue;

        const marca = String(row.brand ?? '').trim() || 'Sin marca';
        const modelo = String(row.model ?? '').trim() || 'Sin modelo';
        const orderId = Number(row.order_id);
        matches.push({
          orderId: Number.isFinite(orderId) && orderId > 0 ? orderId : null,
          ordenNumero: String(row.order_number ?? row.order_id ?? ''),
          imei,
          marca,
          modelo,
          producto: `${marca} ${modelo}`.trim(),
          estado,
          tipoIngreso: String(row.tipo_ingreso ?? 'N/A'),
          canalIngreso: String(row.canal_ingreso ?? 'N/A'),
        });
      }

      if (page.length < PAGE_SIZE) break;
      from += PAGE_SIZE;
    }
  } catch {
    return null;
  }

  const totalInBodega = matches.length;
  const orders: BodegaInventarioRow[] = matches.slice(0, LIST_CAP);

  return {
    totalInBodega,
    orders,
    countSource: 'supabase_ordery_orders',
    listCap: LIST_CAP,
    partialList: totalInBodega > LIST_CAP,
  };
}

/** Tras cerrar en Orderry, alinea el snapshot local para que el contador baje sin esperar el cron. */
export async function patchOrderryOrdersStatusesAfterDispatch(
  updates: Array<{ orderId: number; statusId: number; statusName: string }>,
): Promise<void> {
  if (updates.length === 0) return;
  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return;
  }

  const now = new Date().toISOString();
  await Promise.allSettled(
    updates.map(({ orderId, statusId, statusName }) =>
      supabase
        .from('ordery_orders')
        .update({
          status_id: statusId,
          status_name: statusName,
          updated_at_local: now,
          last_synced_at: now,
        })
        .eq('order_id', String(orderId)),
    ),
  );
}