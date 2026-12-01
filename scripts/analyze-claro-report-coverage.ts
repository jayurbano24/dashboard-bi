/**
 * Analiza por qué órdenes TCGT no aparecen en el reporte Claro Mensual (Motor de Reporte).
 *
 * Misma cadena que GET /api/despacho/report?template=PLANTILLA_CLARO_MENSUAL:
 *   getDespachoReportRows (fecha conduce) → dedupe → OPERADOR|DISTRIBUIDOR-CLARO → región → motor.
 *
 * Uso:
 *   npx tsx scripts/analyze-claro-report-coverage.ts --start 2026-11-01 --end 2026-11-30
 *   npx tsx scripts/analyze-claro-report-coverage.ts --start 2026-11-01 --end 2026-11-30 --region GAM
 *   npx tsx scripts/analyze-claro-report-coverage.ts --orders TCGT-544855,TCGT-544867
 *   npx tsx scripts/analyze-claro-report-coverage.ts --file ordenes.txt --start 2026-11-01 --end 2026-11-30
 *   npx tsx scripts/analyze-claro-report-coverage.ts --file reporte-exportado.txt --expect-all-in-report
 *
 * Archivo: una TCGT-… por línea (como columna del Excel exportado).
 */
import fs from 'node:fs';
import { requireEnv } from './lib/load-env';
import {
  deduplicateReportRowsByOrder,
  getDespachoReportRows,
  getHistorialEstadoFechasPorOrdenes,
  getHistorialOrigenByOrders,
  getSupabaseAdmin,
} from '../src/lib/supabase-store';
import { GenerateClaroReportUseCase } from '../src/modules/report-engine/application/GenerateClaroReportUseCase';
import { OrderryClient } from '../src/lib/orderry/client';

type Region = 'TODOS' | 'GAM' | 'NO GAM';

type ReasonCode =
  | 'IN_REPORT'
  | 'NOT_IN_CONDUCE'
  | 'OUTSIDE_DATE_RANGE'
  | 'NOT_CLARO_INGRESO'
  | 'REGION_EXCLUDED'
  | 'NO_ORDER_ID'
  | 'DEDUPED_OTHER_ROW'
  | 'ORDERBRY_EXISTS_NOT_IN_DB'
  | 'ORDERBRY_NOT_FOUND';

type Diagnosis = {
  orderName: string;
  reason: ReasonCode;
  detail: string;
};

const CLARO_OPS = new Set(['OPERADOR', 'DISTRIBUIDOR-CLARO']);

function parseArgs(argv: string[]) {
  const args: Record<string, string | boolean> = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    }
  }
  return args;
}

function normalizeOrderName(value: string): string {
  const t = value.trim().toUpperCase();
  const m = t.match(/TCGT-?\d+/i);
  return m ? m[0].replace(/^TCGT-?/, 'TCGT-') : t;
}

function claroOp(row: { tipoIngreso?: string; operador?: string }): string {
  return String(row.tipoIngreso || row.operador || '')
    .trim()
    .toUpperCase();
}

function isClaroRow(row: { tipoIngreso?: string; operador?: string }): boolean {
  return CLARO_OPS.has(claroOp(row));
}

function loadOrderNamesFromFile(filePath: string): string[] {
  const text = fs.readFileSync(filePath, 'utf8');
  const names = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const n = normalizeOrderName(line);
    if (/^TCGT-\d+$/i.test(n)) names.add(n);
  }
  return [...names];
}

async function fetchAllConduceByNames(names: string[]) {
  const supabase = getSupabaseAdmin();
  const out: Array<Record<string, unknown>> = [];
  const unique = [...new Set(names.map(normalizeOrderName))];

  for (let i = 0; i < unique.length; i += 80) {
    const chunk = unique.slice(i, i + 80);
    const { data, error } = await supabase
      .from('despacho_conduce_rows')
      .select('*')
      .in('order_name', chunk);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
  }
  return out;
}

async function buildReportPipeline(
  startDate?: string,
  endDate?: string,
  region: Region = 'TODOS',
) {
  const rows = await getDespachoReportRows({ startDate, endDate });
  const deduped = deduplicateReportRowsByOrder(rows);
  const claroRows = deduped.filter((r) => isClaroRow(r));
  const orderIds = claroRows.map((r) => (r.orderId ? String(r.orderId) : '')).filter(Boolean);
  const [historialByOrder, historialOrigenByOrder] = await Promise.all([
    getHistorialEstadoFechasPorOrdenes(orderIds),
    getHistorialOrigenByOrders(orderIds),
  ]);
  const useCase = new GenerateClaroReportUseCase();
  const { report } = useCase.execute(
    claroRows as Parameters<typeof useCase.execute>[0],
    historialByOrder,
    historialOrigenByOrder,
  );
  const finalReport =
    region === 'TODOS' ? report : report.filter((r) => r['GAM / NO GAM'] === region);

  const inReport = new Set(
    finalReport.map((r) => normalizeOrderName(String(r.Taller || r['Orden #'] || ''))),
  );

  return {
    meta: {
      rowsFromDb: rows.length,
      afterDedupe: deduped.length,
      claroCandidates: claroRows.length,
      inFinalReport: finalReport.length,
      truncatedAt3000: rows.length >= 3000,
      startDate,
      endDate,
      region,
    },
    inReport,
    claroRows,
    deduped,
    rows,
  };
}

async function diagnoseOne(
  orderName: string,
  pipeline: Awaited<ReturnType<typeof buildReportPipeline>>,
  startDate?: string,
  endDate?: string,
  region: Region = 'TODOS',
  checkOrderry = false,
): Promise<Diagnosis> {
  const name = normalizeOrderName(orderName);
  if (pipeline.inReport.has(name)) {
    return { orderName: name, reason: 'IN_REPORT', detail: 'La orden está en el reporte final con los filtros actuales.' };
  }

  const supabaseRows = await fetchAllConduceByNames([name]);
  if (!supabaseRows.length) {
    if (checkOrderry && process.env.ORDERRY_API_KEY) {
      try {
        const client = OrderryClient.fromEnv(process.env);
        const listed = await client.listOrders({ numbers: [name], pageSize: 5 });
        if (listed.data.length > 0) {
          const o = listed.data[0];
          return {
            orderName: name,
            reason: 'ORDERBRY_EXISTS_NOT_IN_DB',
            detail: `Existe en Orderry (id=${o.id}, estado=${o.status?.name ?? '?'}) pero no hay fila en despacho_conduce_rows — no pasó por conduce/pistoleo o sync.`,
          };
        }
      } catch {
        /* ignore */
      }
      return {
        orderName: name,
        reason: 'ORDERBRY_NOT_FOUND',
        detail: 'No está en despacho_conduce_rows ni se encontró en Orderry API por número.',
      };
    }
    return {
      orderName: name,
      reason: 'NOT_IN_CONDUCE',
      detail: 'Sin filas en despacho_conduce_rows: el motor solo lee órdenes que entraron al flujo de conduce/despacho.',
    };
  }

  const mapped = supabaseRows.map((row) => ({
    fecha: String(row.fecha || ''),
    operador: String(row.operador || ''),
    tipoIngreso: String((row.payload as { tipoIngreso?: string })?.tipoIngreso || row.operador || ''),
    orderId: row.order_id ? Number(row.order_id) : null,
    orderName: String(row.order_name || ''),
  }));

  const fechas = mapped.map((m) => m.fecha.slice(0, 10)).filter(Boolean);
  if (startDate && fechas.every((f) => f && f < startDate)) {
    return {
      orderName: name,
      reason: 'OUTSIDE_DATE_RANGE',
      detail: `Fecha conduce (${fechas.join(', ')}) anterior a startDate=${startDate}. El reporte filtra por fecha de conduce, no por creación de la OS.`,
    };
  }
  if (endDate && fechas.every((f) => f && f > endDate)) {
    return {
      orderName: name,
      reason: 'OUTSIDE_DATE_RANGE',
      detail: `Fecha conduce (${fechas.join(', ')}) posterior a endDate=${endDate}.`,
    };
  }

  const anyClaro = mapped.some((m) => isClaroRow(m));
  if (!anyClaro) {
    const ops = [...new Set(mapped.map((m) => claroOp(m) || '(vacío)'))];
    return {
      orderName: name,
      reason: 'NOT_CLARO_INGRESO',
      detail: `tipoIngreso/operador no es OPERADOR ni DISTRIBUIDOR-CLARO (valores: ${ops.join(', ')}).`,
    };
  }

  if (mapped.every((m) => !m.orderId)) {
    return {
      orderName: name,
      reason: 'NO_ORDER_ID',
      detail: 'Hay conduce pero sin order_id — no puede enriquecer historial ni exportar estable.',
    };
  }

  const inClaroPool = pipeline.claroRows.some((r) => normalizeOrderName(String(r.orderName || '')) === name);
  if (!inClaroPool) {
    return {
      orderName: name,
      reason: 'DEDUPED_OTHER_ROW',
      detail: 'Existe en conduce pero quedó fuera tras deduplicar por orderId (otra fila con misma OS y fecha más reciente) o fuera del límite 3000 del query.',
    };
  }

  if (region !== 'TODOS') {
    const row = pipeline.claroRows.find((r) => normalizeOrderName(String(r.orderName || '')) === name);
    if (row) {
      const ids = row.orderId ? [String(row.orderId)] : [];
      const hist = await getHistorialEstadoFechasPorOrdenes(ids);
      const useCase = new GenerateClaroReportUseCase();
      const { report } = useCase.execute(
        [row] as Parameters<typeof useCase.execute>[0],
        hist,
        new Map(),
      );
      const gam = report[0]?.['GAM / NO GAM'];
      if (gam && gam !== region) {
        return {
          orderName: name,
          reason: 'REGION_EXCLUDED',
          detail: `Región de la orden: ${gam}; filtro activo: ${region}.`,
        };
      }
    }
  }

  return {
    orderName: name,
    reason: 'NOT_IN_CONDUCE',
    detail: 'No se pudo clasificar con certeza — revise fechas, región y si el lote Superó 3000 filas.',
  };
}

function printSummary(meta: ReturnType<typeof buildReportPipeline> extends Promise<infer T> ? T['meta'] : never) {
  console.log('\n=== Embudo (mismas reglas que Motor Claro Mensual) ===');
  console.log(`  Rango fecha conduce: ${meta.startDate ?? '(sin inicio)'} → ${meta.endDate ?? '(sin fin)'}`);
  console.log(`  Región: ${meta.region}`);
  console.log(`  Filas Supabase (max 3000): ${meta.rowsFromDb}${meta.truncatedAt3000 ? ' ⚠️ TOPE 3000 — pueden faltar OS' : ''}`);
  console.log(`  Tras dedupe por orden:     ${meta.afterDedupe}`);
  console.log(`  Candidatas Claro:          ${meta.claroCandidates}`);
  console.log(`  Filas reporte final:       ${meta.inFinalReport}`);
}

const REASON_LABEL: Record<ReasonCode, string> = {
  IN_REPORT: 'OK — en reporte',
  NOT_IN_CONDUCE: 'No en conduce / sync despacho',
  OUTSIDE_DATE_RANGE: 'Fuera del rango de fechas del reporte',
  NOT_CLARO_INGRESO: 'Canal ≠ OPERADOR / DISTRIBUIDOR-CLARO',
  REGION_EXCLUDED: 'Excluida por filtro GAM / NO GAM',
  NO_ORDER_ID: 'Sin order_id en conduce',
  DEDUPED_OTHER_ROW: 'Dedupe / límite query',
  ORDERBRY_EXISTS_NOT_IN_DB: 'En Orderry, no en conduce',
  ORDERBRY_NOT_FOUND: 'No encontrada en Orderry',
};

async function main() {
  const args = parseArgs(process.argv);
  const env = requireEnv(['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
  for (const [k, v] of Object.entries(env)) process.env[k] = v;

  const startDate = typeof args.start === 'string' ? args.start : undefined;
  const endDate = typeof args.end === 'string' ? args.end : undefined;
  const region = (typeof args.region === 'string' ? args.region : 'TODOS') as Region;
  const checkOrderry = Boolean(args.orderry);

  let orderNames: string[] = [];
  if (typeof args.file === 'string') {
    orderNames = loadOrderNamesFromFile(args.file);
  }
  if (typeof args.orders === 'string') {
    orderNames.push(...args.orders.split(/[,;\s]+/).map(normalizeOrderName).filter((n) => /^TCGT-\d+$/i.test(n)));
  }

  const pipeline = await buildReportPipeline(startDate, endDate, region);
  printSummary(pipeline.meta);

  console.log('\n=== Causas habituales (referencia) ===');
  console.log('  1. Filtro por fecha de CONDUCE (no fecha creación OS en Orderry).');
  console.log('  2. Solo OPERADOR y DISTRIBUIDOR-CLARO (retail, pronet, etc. se excluyen).');
  console.log('  3. Máximo 3000 filas por consulta en despacho_conduce_rows.');
  console.log('  4. Filtro regional GAM / NO GAM en la UI del motor.');
  console.log('  5. OS sin pistoleo/sync → no hay fila en Supabase aunque exista en Orderry.');
  console.log('  6. Huecos en numeración TCGT son normales (no todo número secuencial es Claro/operador).');

  if (orderNames.length === 0) {
    const guessStart = startDate ? parseInt(startDate.slice(0, 4), 10) : new Date().getFullYear();
    console.log(`\nNo se pasó --orders ni --file. Ejemplo para huecos en su export:`);
    console.log(`  npx tsx scripts/analyze-claro-report-coverage.ts --start ${startDate ?? '2026-11-01'} --end ${endDate ?? '2026-11-30'} --orders TCGT-544867,TCGT-545128 --orderry`);
    return;
  }

  orderNames = [...new Set(orderNames.map(normalizeOrderName))];
  console.log(`\n=== Diagnóstico de ${orderNames.length} orden(es) ===\n`);

  const byReason = new Map<ReasonCode, number>();

  for (const name of orderNames) {
    const d = await diagnoseOne(name, pipeline, startDate, endDate, region, checkOrderry);
    byReason.set(d.reason, (byReason.get(d.reason) ?? 0) + 1);
    if (d.reason !== 'IN_REPORT') {
      console.log(`${name} → ${REASON_LABEL[d.reason]}`);
      console.log(`    ${d.detail}\n`);
    }
  }

  const missing = [...byReason.entries()].filter(([k]) => k !== 'IN_REPORT');
  if (missing.length) {
    console.log('=== Resumen ===');
    for (const [k, n] of missing.sort((a, b) => b[1] - a[1])) {
      console.log(`  ${REASON_LABEL[k]}: ${n}`);
    }
  } else {
    console.log('Todas las órdenes consultadas están en el reporte con los filtros dados.');
  }

  if (typeof args.file === 'string' && args['expect-all-in-report']) {
    const inFile = loadOrderNamesFromFile(args.file);
    const notIn = inFile.filter((n) => !pipeline.inReport.has(normalizeOrderName(n)));
    console.log(`\n=== Cruzado archivo vs reporte generado ===`);
    console.log(`  En archivo: ${inFile.length} | En reporte motor: ${inFile.length - notIn.length} | Faltan en motor: ${notIn.length}`);
    if (notIn.length > 0 && notIn.length <= 40) {
      console.log('  Faltantes:', notIn.join(', '));
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});