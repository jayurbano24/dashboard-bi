/**
 * Diagnóstico: diferencia movementInRange vs filas reporte. Solo lectura.
 */
import { loadEnv } from './lib/load-env';
import { getSyncState } from '../src/lib/orderry/sync-state';
import {
  generateClaroReportFromOrderryMaster,
  fetchOrderIdsWithRelevantMovementInRange,
  fetchAllOrderryOrdersPaginated,
} from '../src/modules/report-engine/claro-orderry/generate-claro-from-orderry-master';
import { getSupabaseAdmin } from '../src/lib/supabase-store';
import { isClaroEntryChannel, normalizeEntryChannel } from '../src/modules/report-engine/shared/claro-stage-mapping';
import { guatemalaDayInRange, toGuatemalaCalendarDay } from '../src/lib/claro-guatemala-dates';
import { resolveStatusDateColumnLabel } from '../src/modules/report-engine/shared/historial-status-columns';
import { CLARO_REPORT_STAGE_FILTER_LABELS } from '../src/modules/report-engine/shared/claro-stage-mapping';

const START = '2026-10-26';
const END = '2026-11-30';
const STAGE_LABELS = new Set<string>(CLARO_REPORT_STAGE_FILTER_LABELS);

Object.assign(process.env, loadEnv());

async function describeQualifyingEvents(orderId: string) {
  const supabase = getSupabaseAdmin();
  const { data: osh } = await supabase
    .from('order_status_history')
    .select('status_name, status_id, changed_at, source, date_trust, order_name')
    .eq('order_id', orderId)
    .gte('changed_at', `${START}T00:00:00-06:00`)
    .lte('changed_at', `${END}T23:59:59.999-06:00`);
  const { data: hm } = await supabase
    .from('historial_movimientos')
    .select('estado_nuevo, status_id_nuevo, fecha_hora_cambio, origen')
    .eq('orden_id', orderId)
    .gte('fecha_hora_cambio', `${START}T00:00:00-06:00`)
    .lte('fecha_hora_cambio', `${END}T23:59:59.999-06:00`);

  const lines: Array<Record<string, unknown>> = [];
  for (const row of osh ?? []) {
    const label = resolveStatusDateColumnLabel(row.status_name, row.status_id);
    lines.push({
      fuente: 'order_status_history',
      estado: row.status_name,
      status_id: row.status_id,
      changed_at: row.changed_at,
      dia_gt: toGuatemalaCalendarDay(row.changed_at),
      date_trust: row.date_trust,
      source: row.source,
      etapa: label,
      califica: label ? STAGE_LABELS.has(label) && guatemalaDayInRange(String(row.changed_at), START, END) : false,
    });
  }
  for (const row of hm ?? []) {
    const label = resolveStatusDateColumnLabel(row.estado_nuevo, row.status_id_nuevo);
    lines.push({
      fuente: 'historial_movimientos',
      estado: row.estado_nuevo,
      status_id: row.status_id_nuevo,
      changed_at: row.fecha_hora_cambio,
      dia_gt: toGuatemalaCalendarDay(String(row.fecha_hora_cambio)),
      origen: row.origen,
      etapa: label,
      califica: label ? STAGE_LABELS.has(label) && guatemalaDayInRange(String(row.fecha_hora_cambio), START, END) : false,
    });
  }
  return lines;
}

async function main() {
  const backfill = (await getSyncState<{ completed?: string[] }>('claro_timeline_backfill_v1')) ?? {};
  const batchIds = new Set(backfill.completed ?? []);

  const movementInRange = await fetchOrderIdsWithRelevantMovementInRange(START, END);
  const { rows: allOrders } = await fetchAllOrderryOrdersPaginated();
  const claroOrders = allOrders.filter((o) => isClaroEntryChannel(o.tipo_ingreso ?? ''));
  const claroIdSet = new Set(claroOrders.map((o) => o.order_id));

  const claroWithMovement = [...movementInRange].filter((id) => claroIdSet.has(id));
  const nonClaroWithMovement = [...movementInRange].filter((id) => !claroIdSet.has(id));

  const { report, meta } = await generateClaroReportFromOrderryMaster({
    startDate: START,
    endDate: END,
    region: 'TODOS',
  });

  const reportNames = new Set(report.map((r) => String(r.Taller || '').toUpperCase()));

  const supabase = getSupabaseAdmin();
  const batchInMovement = [...batchIds].filter((id) => movementInRange.has(id));
  const batchClaroInMovement = batchInMovement.filter((id) => claroIdSet.has(id));
  const batchNotInReport: Array<Record<string, unknown>> = [];

  for (const orderId of batchInMovement) {
    const master = (allOrders as Array<{ order_id: string; order_number: string; tipo_ingreso: string | null }>).find(
      (o) => o.order_id === orderId,
    );
    const tcg = String(master?.order_number || '').toUpperCase();
    const inReport = tcg && reportNames.has(tcg);
    if (!inReport) {
      batchNotInReport.push({
        order_id: orderId,
        tcg: tcg || null,
        canal: normalizeEntryChannel(master?.tipo_ingreso ?? ''),
        isClaro: isClaroEntryChannel(master?.tipo_ingreso ?? ''),
        inMaster: Boolean(master),
        motivo: !master
          ? 'Sin fila en orderry_orders'
          : !isClaroEntryChannel(master.tipo_ingreso ?? '')
            ? 'Canal no OPERADOR ni DISTRIBUIDOR-CLARO'
            : 'Movimiento en rango pero no generó fila (revisar región/dedupe)',
      });
    }
  }

  console.log(
    JSON.stringify(
      {
        meta,
        batchCompleted: batchIds.size,
        movementInRangeAllChannels: movementInRange.size,
        claroWithMovementInRange: claroWithMovement.length,
        nonClaroWithMovementCount: nonClaroWithMovement.length,
        reportRows: report.length,
        batchWithQualifyingMovement: batchInMovement.length,
        batchClaroQualifying: batchClaroInMovement.length,
        batchNotInReport,
        nonClaroWithMovementIds: nonClaroWithMovement,
      },
      null,
      2,
    ),
  );

  for (const orderId of nonClaroWithMovement) {
    const { data: master } = await supabase
      .from('ordery_orders')
      .select('order_number, tipo_ingreso, canal_ingreso, snapshot_json')
      .eq('order_id', orderId)
      .maybeSingle();
    const snap = (master?.snapshot_json ?? {}) as Record<string, unknown>;
    const tipoFromSnap = String(
      (snap.TIPO_DE_INGRESO as string) || (snap.tipoIngreso as string) || master?.tipo_ingreso || '',
    );
    console.log('\n--- Orden con movimiento en rango, excluida del Claro Mensual (canal) ---');
    console.log({
      order_id: orderId,
      tcg: master?.order_number,
      tipo_ingreso: master?.tipo_ingreso,
      canal_snap: tipoFromSnap,
      canal_normalizado: normalizeEntryChannel(tipoFromSnap || master?.tipo_ingreso || ''),
      es_claro: isClaroEntryChannel(master?.tipo_ingreso ?? tipoFromSnap),
      motivo_exclusion:
        'Tiene movimiento de etapa en el rango pero no cumple filtro OPERADOR / DISTRIBUIDOR-CLARO en orderry_orders (métrica antigua de 100 contaba este ID).',
    });
    console.log('Eventos:', await describeQualifyingEvents(orderId));
  }

  const gap = movementInRange.size - report.length;
  if (gap === nonClaroWithMovement.length) {
    console.log(
      `\nConclusión: diferencia ${movementInRange.size} vs ${report.length} = ${gap} orden(es) con movimiento calificado pero fuera de canal Claro.`,
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});