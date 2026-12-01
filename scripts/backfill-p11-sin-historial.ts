/**
 * Backfill P11: órdenes Claro sin order_status_history → timeline Orderry (Playwright).
 * Solo staging; persiste transiciones verificables (scraper / internal API).
 *
 *   npx tsx scripts/backfill-p11-sin-historial.ts --dry-run --limit 5
 *   npx tsx scripts/backfill-p11-sin-historial.ts --apply --concurrency 3 --delay-ms 400
 *   npx tsx scripts/backfill-p11-sin-historial.ts --apply --retry-from agent-tools/p11-backfill-still-out-of-report.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadEnv, requireEnv } from './lib/load-env';
import { getSupabaseAdmin } from '../src/lib/supabase-store';
import { resolveOrderryEventLogStorage } from '../src/integrations/orderry-history/fetch-event-log-web';
import { OrderryHistoryClient } from '../src/integrations/orderry-history/OrderryHistoryClient';
import { persistOrderryTimelineEvents } from '../src/integrations/orderry-history/persist-status-events';
import { createOrderryClientFromEnv } from '../src/lib/orderry/client';
import { setSyncState, getSyncState } from '../src/lib/orderry/sync-state';
import {
  generateClaroReportFromOrderryMaster,
  fetchOrderIdsWithRelevantMovementInRange,
} from '../src/modules/report-engine/claro-orderry/generate-claro-from-orderry-master';
import {
  CLARO_REPORT_STAGE_FILTER_LABELS,
  isClaroEntryChannel,
} from '../src/modules/report-engine/shared/claro-stage-mapping';
import { guatemalaDayInRange, toGuatemalaCalendarDay } from '../src/lib/claro-guatemala-dates';
import { resolveStatusDateColumnLabel } from '../src/modules/report-engine/shared/historial-status-columns';
import type { OrderryTimelineEvent } from '../src/integrations/orderry-history/types';

const REPORT_START = '2026-10-26';
const REPORT_END = '2026-11-30';
const STAGE_SET = new Set<string>(CLARO_REPORT_STAGE_FILTER_LABELS);
const SYNC_KEY = 'p11_sin_historial_backfill_v1';

type OrderOutcome = {
  tcg: string;
  order_id: string;
  events_fetched: number;
  events_persisted_inserted: number;
  qualifying_in_report_range: boolean;
  qualifying_labels_gt: string[];
  first_qualifying_day: string | null;
  motivo: string;
  warnings: string[];
  retryable: boolean;
  outcome_category:
    | 'historial_encontrado'
    | 'json_valido_sin_eventos'
    | 'consultado_sin_etapa_en_rango'
    | 'error_reintentable'
    | 'error_no_reintentable';
};

const RETRYABLE_WARNING = /Unexpected token.*html|event-log HTTP (401|403|502|503)|HTTP 401|HTTP 403|unauthorized|sesi[oó]n inv[aá]lida|Falta sesi[oó]n/i;

function isRetryableTimelineFailure(warnings: string[], workerError?: string): boolean {
  const blob = [...warnings, workerError ?? ''].join(' ');
  return RETRYABLE_WARNING.test(blob);
}

function classifyOutcome(
  eventsFetched: number,
  qualifying: boolean,
  warnings: string[],
  retryable: boolean,
): OrderOutcome['outcome_category'] {
  if (retryable) return 'error_reintentable';
  if (warnings.some((w) => /Orden no encontrada/i.test(w))) return 'error_no_reintentable';
  if (eventsFetched === 0) return 'json_valido_sin_eventos';
  if (qualifying) return 'historial_encontrado';
  return 'consultado_sin_etapa_en_rango';
}

function loadRetryFrom(file: string): Array<{ tcg: string; order_id: string; tipo_ingreso: string | null }> {
  const resolved = path.isAbsolute(file) ? file : path.resolve(process.cwd(), file);
  const json = JSON.parse(fs.readFileSync(resolved, 'utf8')) as {
    orders?: Array<{ tcg: string; order_id: string }>;
  };
  const rows = json.orders ?? [];
  return rows.map((o) => ({
    tcg: String(o.tcg).trim(),
    order_id: String(o.order_id).trim(),
    tipo_ingreso: null,
  }));
}

function arg(name: string): string | undefined {
  const eq = process.argv.find((a) => a.startsWith(`${name}=`));
  if (eq) return eq.split('=').slice(1).join('=');
  const i = process.argv.indexOf(name);
  if (i >= 0 && i + 1 < process.argv.length) {
    const next = process.argv[i + 1];
    if (next && !next.startsWith('--')) return next;
  }
  return undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(name);
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

function analyzeEvents(events: OrderryTimelineEvent[]): {
  qualifying: boolean;
  labels: string[];
  firstDay: string | null;
  motivo: string;
} {
  const labels: string[] = [];
  let firstDay: string | null = null;
  for (const ev of events) {
    if (ev.date_trust !== 'scraper') continue;
    if (!guatemalaDayInRange(ev.event_at, REPORT_START, REPORT_END)) continue;
    const label = resolveStatusDateColumnLabel(ev.status_name, ev.status_id);
    if (!label) continue;
    if (!STAGE_SET.has(label)) continue;
    if (!labels.includes(label)) labels.push(label);
    firstDay = firstDay ?? toGuatemalaCalendarDay(ev.event_at);
  }
  if (labels.length > 0) {
    return {
      qualifying: true,
      labels,
      firstDay,
      motivo: `Etapa(s) verificable(s) en rango: ${labels.join(', ')}`,
    };
  }
  const anyInRange = events.some(
    (ev) =>
      ev.date_trust === 'scraper' &&
      guatemalaDayInRange(ev.event_at, REPORT_START, REPORT_END) &&
      resolveStatusDateColumnLabel(ev.status_name, ev.status_id),
  );
  if (anyInRange) {
    return {
      qualifying: false,
      labels: [],
      firstDay: null,
      motivo: 'Hay cambios en rango pero ninguno mapea a etapa Claro del filtro mensual',
    };
  }
  const anyEvents = events.length > 0;
  return {
    qualifying: false,
    labels: [],
    firstDay: null,
    motivo: anyEvents
      ? 'Timeline sin movimiento verificable en 2026-10-26..2026-11-30 (GT)'
      : 'Sin eventos de estado en Orderry (event log vacío o no accesible)',
  };
}

async function loadP11SinHistorial(): Promise<
  Array<{ tcg: string; order_id: string; tipo_ingreso: string | null }>
> {
  const defaultDiagnosis = path.join(
    process.env.USERPROFILE || process.cwd(),
    '.cursor',
    'projects',
    'c-Users-Usuario01-Dashboard-BI',
    'agent-tools',
    'e2e-p11-diagnosis.json',
  );
  const file = arg('--diagnosis') || defaultDiagnosis;
  if (fs.existsSync(file)) {
    const json = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      diagnoses: Array<{
        tcg: string;
        order_id: string | null;
        category: string;
        tipo_ingreso: string | null;
      }>;
    };
    return (json.diagnoses ?? [])
      .filter((d) => d.category === 'sin_historial' && d.order_id)
      .map((d) => ({
        tcg: d.tcg,
        order_id: String(d.order_id),
        tipo_ingreso: d.tipo_ingreso,
      }));
  }

  const supabase = getSupabaseAdmin();
  const XLSX = require('xlsx') as typeof import('xlsx');
  const xlsxPath =
    arg('--p11-xlsx') || 'C:/Users/Usuario01/Downloads/P11-CLARO_MENSUAL_2026-11-30.xlsx';
  const wb = XLSX.readFile(xlsxPath);
  const rows = XLSX.utils.sheet_to_json<Record<string, string>>(wb.Sheets[wb.SheetNames[0]!]!);
  const tcgs = rows.map((r) => String(r.Taller ?? '').trim()).filter(Boolean);
  const out: Array<{ tcg: string; order_id: string; tipo_ingreso: string | null }> = [];
  for (let i = 0; i < tcgs.length; i += 80) {
    const chunk = tcgs.slice(i, i + 80);
    const { data } = await supabase
      .from('ordery_orders')
      .select('order_id, order_number, tipo_ingreso')
      .in('order_number', chunk);
    for (const row of data ?? []) {
      const tcg = String(row.order_number);
      const { count } = await supabase
        .from('order_status_history')
        .select('*', { count: 'exact', head: true })
        .eq('order_id', String(row.order_id));
      if ((count ?? 0) > 0) continue;
      if (!isClaroEntryChannel(row.tipo_ingreso)) continue;
      out.push({
        tcg,
        order_id: String(row.order_id),
        tipo_ingreso: row.tipo_ingreso,
      });
    }
  }
  return out;
}

async function main() {
  Object.assign(process.env, loadEnv());
  requireEnv(['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ORDERRY_API_KEY']);

  const apply = hasFlag('--apply');
  const limit = arg('--limit') ? Number(arg('--limit')) : undefined;
  const concurrency = Math.max(1, Math.min(5, Number(arg('--concurrency') || '3')));
  const delayMs = Number(arg('--delay-ms') || '400');

  const retryFrom = arg('--retry-from');
  const retryMode = Boolean(retryFrom?.trim());

  const state = (await getSyncState<{ completed?: string[] }>(SYNC_KEY)) ?? { completed: [] };
  const done = new Set(state.completed ?? []);

  let queue: Array<{ tcg: string; order_id: string; tipo_ingreso: string | null }>;
  if (retryMode) {
    queue = loadRetryFrom(retryFrom!);
  } else {
    queue = await loadP11SinHistorial();
    queue = queue.filter((q) => !done.has(q.order_id));
  }
  if (limit != null && Number.isFinite(limit)) queue = queue.slice(0, limit);

  const beforeReport = await generateClaroReportFromOrderryMaster({
    startDate: REPORT_START,
    endDate: REPORT_END,
    region: 'TODOS',
  });
  const beforeTcgt = new Set(beforeReport.report.map((r) => String(r.Taller)).filter(Boolean));

  console.log(
    JSON.stringify(
      {
        phase: 'start',
        queue: queue.length,
        retryMode,
        retryFrom: retryMode ? retryFrom : null,
        alreadyCompleted: done.size,
        reportRowsBefore: beforeReport.report.length,
        apply,
      },
      null,
      2,
    ),
  );

  if (queue.length === 0) {
    console.log('Cola vacía.');
    return;
  }

  const storage = resolveOrderryEventLogStorage(process.env.ORDERRY_PLAYWRIGHT_STORAGE);
  if (!storage) {
    console.error('Falta sesión Playwright. Ejecute: npm run orderry:playwright-login');
    process.exit(1);
  }

  let statusNameById: Map<number, string> | undefined;
  try {
    const api = createOrderryClientFromEnv(process.env);
    const statuses = await api.getOrderStatuses();
    statusNameById = new Map(statuses.map((s) => [s.id, s.name]));
  } catch (err) {
    console.warn('Catálogo estados:', err);
  }

  const playwright = await import('playwright');
  const requestContext = await playwright.request.newContext({ storageState: storage });
  const client = new OrderryHistoryClient();

  const outcomes: OrderOutcome[] = [];
  const completed: string[] = [];
  let cursor = 0;

  const worker = async () => {
    for (;;) {
      const i = cursor++;
      if (i >= queue.length) return;
      const item = queue[i]!;
      const t0 = Date.now();
      try {
        const result = await client.fetchTimelineForOrder(
          item.order_id,
          item.tcg,
          requestContext,
          statusNameById,
        );
        const analysis = analyzeEvents(result.events);
        const retryable = isRetryableTimelineFailure(result.warnings);
        const fetchSucceeded =
          !retryable &&
          (result.events.length > 0 ||
            !result.warnings.some((w) =>
              /Orden no encontrada|event-log HTTP|Unexpected token/i.test(w),
            ));
        let inserted = 0;
        if (apply && fetchSucceeded && result.events.length > 0) {
          const persisted = await persistOrderryTimelineEvents(result.events);
          inserted = persisted.inserted;
        }
        const category = classifyOutcome(
          result.events.length,
          analysis.qualifying,
          result.warnings,
          retryable,
        );
        outcomes.push({
          tcg: item.tcg,
          order_id: item.order_id,
          events_fetched: result.events.length,
          events_persisted_inserted: inserted,
          qualifying_in_report_range: analysis.qualifying,
          qualifying_labels_gt: analysis.labels,
          first_qualifying_day: analysis.firstDay,
          motivo: retryable
            ? 'Consulta no verificable (respuesta inválida o sesión); no marcada completada'
            : analysis.motivo,
          warnings: result.warnings,
          retryable,
          outcome_category: category,
        });
        if (apply && fetchSucceeded) completed.push(item.order_id);
        console.info('[p11-sin-historial]', {
          tcg: item.tcg,
          ms: Date.now() - t0,
          events: result.events.length,
          inserted,
          qualifying: analysis.qualifying,
          motivo: analysis.motivo,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const retryable = isRetryableTimelineFailure([], msg);
        outcomes.push({
          tcg: item.tcg,
          order_id: item.order_id,
          events_fetched: 0,
          events_persisted_inserted: 0,
          qualifying_in_report_range: false,
          qualifying_labels_gt: [],
          first_qualifying_day: null,
          motivo: retryable
            ? `Error reintentable: ${msg.slice(0, 100)}`
            : `Error: ${msg.slice(0, 120)}`,
          warnings: [msg],
          retryable,
          outcome_category: retryable ? 'error_reintentable' : 'error_no_reintentable',
        });
        if (apply && !retryable) completed.push(item.order_id);
        console.error('[p11-sin-historial] error', item.tcg, msg.slice(0, 160));
      }
      await sleep(delayMs);
    }
  };

  try {
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  } finally {
    await requestContext.dispose();
  }

  if (apply && (completed.length > 0 || retryMode)) {
    const retryableIds = new Set(outcomes.filter((o) => o.retryable).map((o) => o.order_id));
    const merged = new Set(done);
    for (const id of retryableIds) merged.delete(id);
    for (const id of completed) merged.add(id);
    await setSyncState(SYNC_KEY, {
      completed: [...merged],
      lastRunAt: new Date().toISOString(),
      lastRetryFrom: retryMode ? retryFrom : undefined,
      lastOutcomesSample: outcomes.slice(0, 5),
    });
  }

  const outPath = path.resolve(
    process.cwd(),
    'agent-tools',
    `p11-sin-historial-${apply ? 'apply' : 'dry'}-${new Date().toISOString().slice(0, 10)}.json`,
  );
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const qualifyingCount = outcomes.filter((o) => o.qualifying_in_report_range).length;

  let afterMeta: unknown = null;
  let newTcgt: string[] = [];
  if (apply) {
    const after = await generateClaroReportFromOrderryMaster({
      startDate: REPORT_START,
      endDate: REPORT_END,
      region: 'TODOS',
    });
    const afterTcgt = new Set(after.report.map((r) => String(r.Taller)).filter(Boolean));
    newTcgt = [...afterTcgt].filter((t) => !beforeTcgt.has(t));
    afterMeta = after.meta;
  }

  const summary = {
    processed: outcomes.length,
    eventsWithQualifyingInRange: qualifyingCount,
    reportRowsBefore: beforeReport.report.length,
    reportRowsAfter: apply ? (afterMeta as { inReport?: number })?.inReport : null,
    newTcgtInReport: newTcgt,
    categoryCounts: outcomes.reduce<Record<string, number>>((acc, o) => {
      const key = o.qualifying_in_report_range ? 'entra_en_rango' : 'no_entra_en_rango';
      acc[key] = (acc[key] ?? 0) + 1;
      acc[o.outcome_category] = (acc[o.outcome_category] ?? 0) + 1;
      return acc;
    }, {}),
    manualReviewTcgt: outcomes
      .filter((o) => o.outcome_category === 'json_valido_sin_eventos')
      .map((o) => o.tcg),
    stillRetryableTcgt: outcomes.filter((o) => o.retryable).map((o) => o.tcg),
  };

  fs.writeFileSync(outPath, JSON.stringify({ summary, outcomes }, null, 2));
  console.log('\n--- Resumen P11 sin historial ---');
  console.log(JSON.stringify({ summary, outPath }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});