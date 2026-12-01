import { getSupabaseAdmin } from '@/lib/supabase-store';
import {
  anyIdentifierMatches,
  imeiSearchKeys,
  normalizeIdentifier,
  pickBestDisplaySerial,
  serialCandidatesFromOrderRow,
} from '@/modules/despacho/imei-identifiers';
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

function pickImei(row: {
  imei?: string | null;
  serial?: string | null;
  snapshot_json?: unknown;
}): string {
  return pickBestDisplaySerial(row);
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
          'order_id, order_number, status_name, imei, serial, brand, model, tipo_ingreso, canal_ingreso, snapshot_json',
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

/** Resuelve un IMEI pistoleado contra todo el inventario de bodega en snapshot (no solo los 250 visibles). */
export async function findBodegaOrderByImei(
  modo: DespachoOrigenModo,
  rawImei: string,
): Promise<BodegaInventarioRow | null> {
  if (!isBodegaOrigenModo(modo)) return null;
  const searchKeys = imeiSearchKeys(rawImei);
  if (searchKeys.length === 0) return null;

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return null;
  }

  const PAGE = 500;
  let from = 0;

  try {
    for (;;) {
      const { data, error } = await supabase
        .from('ordery_orders')
        .select(
          'order_id, order_number, status_name, imei, serial, brand, model, tipo_ingreso, canal_ingreso, snapshot_json',
        )
        .range(from, from + PAGE - 1);

      if (error || !data?.length) break;

      for (const row of data) {
        const estado = String(row.status_name ?? '').trim();
        if (!bodegaOrigenModoMatchesStatus(estado, modo)) continue;
        if (!anyIdentifierMatches(serialCandidatesFromOrderRow(row), searchKeys)) continue;

        const imei = pickImei(row);
        if (!imei) continue;

        const marca = String(row.brand ?? '').trim() || 'Sin marca';
        const modelo = String(row.model ?? '').trim() || 'Sin modelo';
        const orderId = Number(row.order_id);
        return {
          orderId: Number.isFinite(orderId) && orderId > 0 ? orderId : null,
          ordenNumero: String(row.order_number ?? row.order_id ?? ''),
          imei,
          marca,
          modelo,
          producto: `${marca} ${modelo}`.trim(),
          estado,
          tipoIngreso: String(row.tipo_ingreso ?? 'N/A'),
          canalIngreso: String(row.canal_ingreso ?? 'N/A'),
        };
      }

      if (data.length < PAGE) break;
      from += PAGE;
    }
  } catch {
    return null;
  }

  return null;
}

function imeiEditDistance(a: string, b: string): number {
  const x = normalizeIdentifier(a);
  const y = normalizeIdentifier(b);
  if (!x.length) return y.length;
  if (!y.length) return x.length;
  const max = 6;
  if (Math.abs(x.length - y.length) > max) return max + 1;
  const dp = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = 0; i <= x.length; i++) dp[i][0] = i;
  for (let j = 0; j <= y.length; j++) dp[0][j] = j;
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[x.length][y.length];
}

/** Sugiere seriales en bodega con edición cercana (etiqueta mal leída). */
export async function suggestSimilarBodegaImeis(
  modo: DespachoOrigenModo,
  rawImei: string,
  limit = 3,
): Promise<Array<{ ordenNumero: string; imei: string; estado: string }>> {
  if (!isBodegaOrigenModo(modo)) return [];
  const target = normalizeIdentifier(rawImei);
  const suffix6 = target.slice(-6);
  const fuzzy4 = suffix6.slice(0, 4);
  if (fuzzy4.length < 4) return [];

  let supabase;
  try {
    supabase = getSupabaseAdmin();
  } catch {
    return [];
  }

  const pattern = `%${fuzzy4}%`;
  const [{ data: byImei }, { data: bySerial }] = await Promise.all([
    supabase
      .from('ordery_orders')
      .select('order_number, status_name, imei, serial, snapshot_json')
      .ilike('imei', pattern)
      .limit(40),
    supabase
      .from('ordery_orders')
      .select('order_number, status_name, imei, serial, snapshot_json')
      .ilike('serial', pattern)
      .limit(40),
  ]);
  const data = [...(byImei ?? []), ...(bySerial ?? [])];

  const scored: Array<{ ordenNumero: string; imei: string; estado: string; dist: number }> = [];
  for (const row of data ?? []) {
    const estado = String(row.status_name ?? '').trim();
    if (!bodegaOrigenModoMatchesStatus(estado, modo)) continue;
    const serial = pickImei(row);
    if (!serial) continue;
    const dist = imeiEditDistance(target, serial);
    if (dist > 4) continue;
    scored.push({
      ordenNumero: String(row.order_number ?? ''),
      imei: String(row.imei ?? row.serial ?? serial),
      estado,
      dist,
    });
  }

  scored.sort((a, b) => a.dist - b.dist);
  return scored.slice(0, limit).map(({ ordenNumero, imei, estado }) => ({ ordenNumero, imei, estado }));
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