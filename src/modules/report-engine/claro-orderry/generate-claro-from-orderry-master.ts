import {
  getHistorialEstadoFechasPorOrdenes,
  getHistorialOrigenByOrders,
  getSupabaseAdmin,
} from '@/lib/supabase-store';
import { orderryOrderToRawOrderData } from '@/lib/orderry-order-snapshot';
import { GenerateClaroReportUseCase } from '../application/GenerateClaroReportUseCase';
import type { ClaroReportRow, RawOrderData } from '../shared/types';
import {
  CLARO_MANDATORY_STATUS_COLUMN,
  CLARO_REPORT_STAGE_FILTER_LABELS,
  isClaroEntryChannel,
  normalizeEntryChannel,
} from '../shared/claro-stage-mapping';
import { CLARO_HISTORIAL_DATE_KEYS } from '../shared/claro-date-sources';
import { guatemalaDayInRange, guatemalaEndOfDayUtcIso } from '@/lib/claro-guatemala-dates';
import { resolveStatusDateColumnLabel } from '../shared/historial-status-columns';

export type ClaroOrderryMasterFilters = {
  startDate?: string;
  endDate?: string;
  region?: 'TODOS' | 'GAM' | 'NO GAM';
};

export type ClaroOrderryMasterMeta = {
  dataSource: 'ordery_orders+order_status_history';
  ordersScanned: number;
  claroOrders: number;
  /** Órdenes Claro con movimiento de etapa verificable en el rango (mismo criterio que filas del reporte). */
  ordersWithRelevantMovementInRange: number;
  /** Movimientos en rango en cualquier canal (informativo; no entran al reporte si no son Claro). */
  ordersWithMovementAllChannelsInRange?: number;
  inReport: number;
  truncated: boolean;
  pagesRead: number;
};

type OrderryOrderRow = {
  order_id: string;
  order_number: string;
  tipo_ingreso: string | null;
  snapshot_json: Record<string, unknown> | null;
};

const CLARO_STAGE_FILTER_LABEL_SET = new Set<string>(CLARO_REPORT_STAGE_FILTER_LABELS);

const NON_VERIFIED_STATUS_SOURCES = new Set([
  'reconciliation_snapshot',
  'synthetic_created',
  'synthetic_current',
  'backfill_incompleto',
]);

const NON_VERIFIED_DATE_TRUST = new Set(['reception_fallback', 'unavailable']);

function isVerifiedStatusEvent(source: string | null | undefined, dateTrust: string | null | undefined): boolean {
  const src = String(source ?? '').trim().toLowerCase();
  const trust = String(dateTrust ?? '').trim().toLowerCase();
  if (src && NON_VERIFIED_STATUS_SOURCES.has(src)) return false;
  if (trust && NON_VERIFIED_DATE_TRUST.has(trust)) return false;
  return true;
}

function statusMovementQualifiesForClaroPeriod(
  statusName: string | null | undefined,
  statusId: number | null | undefined,
  changedAt: string,
  start?: string,
  end?: string,
): boolean {
  if (!guatemalaDayInRange(changedAt, start, end)) return false;
  const label = resolveStatusDateColumnLabel(statusName, statusId);
  if (!label) return false;
  return CLARO_STAGE_FILTER_LABEL_SET.has(label);
}

/**
 * Inclusión mensual: órdenes con al menos un movimiento verificable de etapa Claro
 * en el período (no la primera fecha histórica acumulada).
 */
export async function fetchOrderIdsWithRelevantMovementInRange(
  start?: string,
  end?: string,
): Promise<Set<string>> {
  const ids = new Set<string>();
  if (!start && !end) return ids;

  const supabase = getSupabaseAdmin();
  const pageSize = 1000;
  const queryStart = start ? `${start}T00:00:00-06:00` : undefined;
  const queryEnd = end ? guatemalaEndOfDayUtcIso(end) : undefined;

  for (let from = 0; ; from += pageSize) {
    let q = supabase
      .from('order_status_history')
      .select('order_id, status_id, status_name, changed_at, source, date_trust')
      .order('changed_at', { ascending: true })
      .range(from, from + pageSize - 1);
    if (queryStart) q = q.gte('changed_at', queryStart);
    if (queryEnd) q = q.lte('changed_at', queryEnd);

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const page = data ?? [];
    for (const row of page) {
      if (!isVerifiedStatusEvent(row.source, row.date_trust)) continue;
      if (
        statusMovementQualifiesForClaroPeriod(
          row.status_name,
          row.status_id,
          String(row.changed_at),
          start,
          end,
        )
      ) {
        ids.add(String(row.order_id));
      }
    }
    if (page.length < pageSize) break;
  }

  for (let from = 0; ; from += pageSize) {
    let q = supabase
      .from('historial_movimientos')
      .select('orden_id, status_id_nuevo, estado_nuevo, fecha_hora_cambio, origen')
      .order('fecha_hora_cambio', { ascending: true })
      .range(from, from + pageSize - 1);
    if (queryStart) q = q.gte('fecha_hora_cambio', queryStart);
    if (queryEnd) q = q.lte('fecha_hora_cambio', queryEnd);

    const { data, error } = await q;
    if (error) {
      if (!String(error.message).includes('historial_movimientos')) break;
      throw new Error(error.message);
    }
    const page = data ?? [];
    for (const row of page) {
      const src = String(row.origen ?? '').trim().toLowerCase();
      if (src && NON_VERIFIED_STATUS_SOURCES.has(src)) continue;
      if (
        statusMovementQualifiesForClaroPeriod(
          row.estado_nuevo,
          row.status_id_nuevo,
          String(row.fecha_hora_cambio),
          start,
          end,
        )
      ) {
        ids.add(String(row.orden_id));
      }
    }
    if (page.length < pageSize) break;
  }

  return ids;
}

function listMissingStageLabels(hist: Record<string, string>): string[] {
  const required = [
    CLARO_HISTORIAL_DATE_KEYS.envioTiendaCac,
    CLARO_HISTORIAL_DATE_KEYS.reparacionCsa,
    'Fecha Envío CAC',
    'Fecha entrega CAC',
    ...Object.values(CLARO_MANDATORY_STATUS_COLUMN),
  ];
  return required.filter((label) => !hist[label]?.trim());
}

export async function fetchAllOrderryOrdersPaginated(pageSize = 1000): Promise<{
  rows: OrderryOrderRow[];
  pagesRead: number;
  truncated: boolean;
}> {
  const supabase = getSupabaseAdmin();
  const collected: OrderryOrderRow[] = [];
  let pagesRead = 0;

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('ordery_orders')
      .select('order_id, order_number, tipo_ingreso, snapshot_json')
      .order('modified_at', { ascending: false })
      .range(from, from + pageSize - 1);

    if (error) {
      throw new Error(
        error.message.includes('ordery_orders')
          ? `Tabla orderry_orders no existe. Aplique scripts/migrations/2026-claro-orderry-master.sql`
          : error.message,
      );
    }

    const page = (data ?? []) as OrderryOrderRow[];
    collected.push(...page);
    pagesRead += 1;
    if (page.length < pageSize) break;
    if (pagesRead > 500) {
      return { rows: collected, pagesRead, truncated: true };
    }
  }

  return { rows: collected, pagesRead, truncated: false };
}

export async function generateClaroReportFromOrderryMaster(
  filters: ClaroOrderryMasterFilters,
): Promise<{ report: ClaroReportRow[]; logs: unknown[]; meta: ClaroOrderryMasterMeta }> {
  const { rows: allOrders, pagesRead, truncated } = await fetchAllOrderryOrdersPaginated();

  const claroOrders = allOrders.filter((o) => isClaroEntryChannel(o.tipo_ingreso ?? ''));

  const orderIds = claroOrders.map((o) => o.order_id);
  const movementInRange = await fetchOrderIdsWithRelevantMovementInRange(
    filters.startDate,
    filters.endDate,
  );

  const filteredOrders = claroOrders.filter((o) => {
    if (!filters.startDate && !filters.endDate) return true;
    return movementInRange.has(o.order_id);
  });

  const filteredOrderIds = filteredOrders.map((o) => o.order_id);
  const [historialByOrder, historialOrigenByOrder] = await Promise.all([
    getHistorialEstadoFechasPorOrdenes(filteredOrderIds, { verifiedEventsOnly: true }),
    getHistorialOrigenByOrders(filteredOrderIds),
  ]);

  const rawRows: RawOrderData[] = filteredOrders.map((o) => {
    const snapshot = (o.snapshot_json ?? { id: o.order_id, number: o.order_number }) as Record<
      string,
      unknown
    >;
    const raw = orderryOrderToRawOrderData(snapshot) as RawOrderData;
    const tipo = normalizeEntryChannel(o.tipo_ingreso ?? raw.tipoIngreso);
    raw.tipoIngreso = tipo;
    raw.operador = tipo;
    raw.orderName = o.order_number || raw.orderName;
    raw.orderId = Number(o.order_id);
    return raw;
  });

  const useCase = new GenerateClaroReportUseCase();
  const { report, logs } = useCase.execute(rawRows, historialByOrder, historialOrigenByOrder, {
    historialOnly: true,
  });

  let finalReport = report.map((row, idx) => {
    const orderId = String(filteredOrders[idx]?.order_id ?? '');
    const hist = historialByOrder.get(orderId) ?? {};
    const missing = listMissingStageLabels(hist);
    if (missing.length > 0) {
      return {
        ...row,
        'Origen de fechas': `${row['Origen de fechas'] || ''} | Etapas faltantes: ${missing.join(', ')}`.trim(),
      };
    }
    return row;
  });

  const region = filters.region ?? 'TODOS';
  if (region !== 'TODOS') {
    finalReport = finalReport.filter((r) => r['GAM / NO GAM'] === region);
  }

  return {
    report: finalReport,
    logs,
    meta: {
      dataSource: 'ordery_orders+order_status_history',
      ordersScanned: allOrders.length,
      claroOrders: claroOrders.length,
      ordersWithRelevantMovementInRange: filteredOrders.length,
      ordersWithMovementAllChannelsInRange: movementInRange.size,
      inReport: finalReport.length,
      truncated,
      pagesRead,
    },
  };
}

export type StatusMovementRow = {
  order_id: string;
  order_number: string;
  previous_status: string | null;
  previous_status_id: number | null;
  new_status: string;
  new_status_id: number;
  event_at: string;
  received_at: string | null;
  changed_by: string | null;
  source: string;
  date_trust: string;
};

export async function listStatusMovements(options: {
  startDate?: string;
  endDate?: string;
  orderId?: string;
  limit?: number;
}): Promise<StatusMovementRow[]> {
  const supabase = getSupabaseAdmin();
  const limit = options.limit ?? 5000;
  const pageSize = 1000;
  const out: StatusMovementRow[] = [];

  for (let from = 0; out.length < limit; from += pageSize) {
    let q = supabase
      .from('order_status_history')
      .select(
        'order_id, order_name, status_id, status_name, old_status_id, old_status_name, changed_at, received_at, changed_by, source, date_trust',
      )
      .order('changed_at', { ascending: false })
      .range(from, from + pageSize - 1);

    if (options.orderId) q = q.eq('order_id', options.orderId);
    if (options.startDate) q = q.gte('changed_at', options.startDate);
    if (options.endDate) q = q.lte('changed_at', `${options.endDate}T23:59:59.999Z`);

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const page = data ?? [];
    for (const row of page) {
      out.push({
        order_id: String(row.order_id),
        order_number: String(row.order_name ?? ''),
        previous_status: row.old_status_name ?? null,
        previous_status_id: row.old_status_id ?? null,
        new_status: String(row.status_name),
        new_status_id: Number(row.status_id),
        event_at: String(row.changed_at),
        received_at: row.received_at ?? null,
        changed_by: row.changed_by ?? null,
        source: String(row.source ?? ''),
        date_trust: String(row.date_trust ?? ''),
      });
      if (out.length >= limit) break;
    }
    if (page.length < pageSize) break;
  }

  return out;
}