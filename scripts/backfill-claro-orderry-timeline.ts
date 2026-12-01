/**
 * Backfill histórico Claro → order_status_history vía event log Orderry (Playwright session).
 * No usa modified_at ni fecha actual como fecha del movimiento.
 *
 * Uso:
 *   npx tsx scripts/backfill-claro-orderry-timeline.ts --start 2026-10-26 --end 2026-11-30   # dry-run: resumen sin Orderry
 *   npx tsx scripts/backfill-claro-orderry-timeline.ts --candidates-only --start … --end …
 *   npx tsx scripts/backfill-claro-orderry-timeline.ts --apply
 *   npx tsx scripts/backfill-claro-orderry-timeline.ts --apply --limit 50 --validate
 *
 * Requiere: ORDERRY_PLAYWRIGHT_STORAGE, Orderry API key, Supabase service role.
 */
import { loadEnv, requireEnv } from './lib/load-env';
import {
  planClaroBackfillCandidates,
  type ClaroBackfillCandidatePlan,
} from '../src/integrations/orderry-history/claro-backfill-candidates';
import { resolveOrderryEventLogStorage } from '../src/integrations/orderry-history/fetch-event-log-web';
import { OrderryHistoryClient } from '../src/integrations/orderry-history/OrderryHistoryClient';
import { persistOrderryTimelineEvents } from '../src/integrations/orderry-history/persist-status-events';
import { createOrderryClientFromEnv } from '../src/lib/orderry/client';
import { getSyncState, setSyncState } from '../src/lib/orderry/sync-state';
import { guatemalaDayInRange } from '../src/lib/claro-guatemala-dates';
import { resolveStatusDateColumnLabel } from '../src/modules/report-engine/shared/historial-status-columns';
import { CLARO_REPORT_STAGE_FILTER_LABELS } from '../src/modules/report-engine/shared/claro-stage-mapping';

const SYNC_KEY = 'claro_timeline_backfill_v1';
const STAGE_LABELS = new Set<string>(CLARO_REPORT_STAGE_FILTER_LABELS);

function summarizePlan(plan: ClaroBackfillCandidatePlan, done: Set<string>) {
  const incluidosPendientes = plan.incluidos.filter((c) => !done.has(c.order_id));
  const incluidosYaHechos = plan.incluidos.filter((c) => done.has(c.order_id));
  return {
    rawTotal: plan.rawTotal,
    incluidos: plan.incluidos.length,
    incluidos_pendientes: incluidosPendientes.length,
    incluidos_ya_en_sync_state: incluidosYaHechos.length,
    excluidos_por_canal: plan.excluidos_por_canal.length,
    requiere_revision: plan.requiere_revision.length,
    muestra_excluidos: plan.excluidos_por_canal.slice(0, 10).map((c) => ({
      order_id: c.order_id,
      tcg: c.order_name,
      tipo_ingreso: c.tipo_ingreso,
      motivo: c.motivo,
    })),
    muestra_revision: plan.requiere_revision.slice(0, 10).map((c) => ({
      order_id: c.order_id,
      tcg: c.order_name,
      tipo_ingreso: c.tipo_ingreso ?? null,
      motivo: c.motivo,
    })),
  };
}

type BackfillStats = {
  candidatesTotal: number;
  ordersReviewed: number;
  historiesFound: number;
  ordersNoHistory: number;
  movementsTotal: number;
  movementsInReportRange: number;
  inserted: number;
  skippedDuplicate: number;
  errors: string[];
  skippedNoSession: boolean;
};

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

function countMovementsInRange(
  events: Array<{ status_id: number; status_name: string; event_at: string }>,
  start?: string,
  end?: string,
): number {
  if (!start && !end) return events.length;
  let n = 0;
  for (const ev of events) {
    if (!guatemalaDayInRange(ev.event_at, start, end)) continue;
    const label = resolveStatusDateColumnLabel(ev.status_name, ev.status_id);
    if (label && STAGE_LABELS.has(label)) n += 1;
  }
  return n;
}

async function main() {
  Object.assign(process.env, loadEnv());
  requireEnv(['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'ORDERRY_API_KEY']);

  const apply = hasFlag('--apply');
  const dryRun = !apply;
  const candidatesOnly = hasFlag('--candidates-only');
  const candidatesFull = hasFlag('--candidates-full');
  const validate = hasFlag('--validate');
  const conduceStart = arg('--conduce-start') || arg('--start') || '2026-10-26';
  const conduceEnd = arg('--conduce-end') || arg('--end') || '2026-11-30';
  const reportStart = arg('--report-start') || conduceStart;
  const reportEnd = arg('--report-end') || conduceEnd;
  const limitRaw = arg('--limit');
  const limit = limitRaw != null && limitRaw !== '' ? Number(limitRaw) : undefined;
  const delayMs = Number(arg('--delay-ms') || '400');
  const concurrency = Math.max(1, Math.min(6, Number(arg('--concurrency') || '3')));

  const plan = await planClaroBackfillCandidates({
    conduceStart,
    conduceEnd,
    movementStart: conduceStart,
    movementEnd: conduceEnd,
  });

  const state = (await getSyncState<{ completed?: string[] }>(SYNC_KEY)) ?? { completed: [] };
  const done = new Set(state.completed ?? []);
  let queue = plan.incluidos.filter((c) => !done.has(c.order_id));
  queue.sort((a, b) => {
    const rank = (c: (typeof plan.incluidos)[0]) => {
      if (c.sources.includes('conduce_range')) return 0;
      if (c.sources.includes('historial_movimientos_range')) return 1;
      return 2;
    };
    return rank(a) - rank(b);
  });
  if (limit != null && Number.isFinite(limit) && limit > 0) queue = queue.slice(0, limit);

  const candidateSummary = summarizePlan(plan, done);

  const stats: BackfillStats = {
    candidatesTotal: plan.incluidos.length,
    ordersReviewed: 0,
    historiesFound: 0,
    ordersNoHistory: 0,
    movementsTotal: 0,
    movementsInReportRange: 0,
    inserted: 0,
    skippedDuplicate: 0,
    errors: [],
    skippedNoSession: false,
  };

  if (candidatesOnly) {
    const payload: Record<string, unknown> = { candidatos: candidateSummary };
    if (candidatesFull) payload.plan = plan;
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  console.log(
    JSON.stringify(
      {
        mode: dryRun ? 'dry-run' : 'apply',
        conduceRange: [conduceStart, conduceEnd],
        reportRange: [reportStart, reportEnd],
        candidatos: candidateSummary,
        queuedIncluidos: queue.length,
        alreadyCompletedSyncState: done.size,
        nota:
          'Las órdenes en sync_state.completed no se vuelven a consultar en Orderry. Excluidos/revisión no entran a la cola.',
        concurrency,
        delayMs,
      },
      null,
      2,
    ),
  );

  if (dryRun) {
    console.log('\n--- Dry-run: sin llamadas Orderry (solo resumen de cola) ---');
    console.log(
      JSON.stringify(
        {
          ...stats,
          colaMuestra: queue.slice(0, Math.min(15, queue.length)).map((c) => ({
            order_id: c.order_id,
            tcg: c.order_name,
            sources: c.sources,
          })),
        },
        null,
        2,
      ),
    );
    return;
  }

  if (queue.length === 0) {
    console.log('Nada en cola (todos completados o sin candidatos).');
    return;
  }

  const storage = resolveOrderryEventLogStorage(process.env.ORDERRY_PLAYWRIGHT_STORAGE);
  if (!storage) {
    stats.skippedNoSession = true;
    console.error(
      'Falta sesión Playwright (ORDERRY_PLAYWRIGHT_STORAGE). Exporte storageState tras login en Orderry.',
    );
    console.log(JSON.stringify(stats, null, 2));
    process.exit(1);
  }

  let statusNameById: Map<number, string> | undefined;
  try {
    const api = createOrderryClientFromEnv(process.env);
    const statuses = await api.getOrderStatuses();
    statusNameById = new Map(statuses.map((s) => [s.id, s.name]));
  } catch (err) {
    console.warn('Catálogo estados no cargado:', err);
  }

  const playwright = await import('playwright');
  const requestContext = await playwright.request.newContext({ storageState: storage });
  const client = new OrderryHistoryClient();

  let cursor = 0;
  const completedThisRun: string[] = [];

  const worker = async () => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= queue.length) return;

      const cand = queue[index]!;
      stats.ordersReviewed += 1;

      try {
        const result = await client.fetchTimelineForOrder(
          cand.order_id,
          cand.order_name,
          requestContext,
          statusNameById,
        );

        if (result.warnings.length) {
          const warn = result.warnings.join('; ');
          if (/401|403|unauthorized|sesi/i.test(warn)) {
            stats.errors.push(`${cand.order_id}: auth ${warn}`);
            stats.skippedNoSession = true;
            return;
          }
        }

        if (result.events.length === 0) {
          stats.ordersNoHistory += 1;
          completedThisRun.push(cand.order_id);
          await sleep(delayMs);
          continue;
        }

        stats.historiesFound += 1;
        stats.movementsTotal += result.events.length;
        stats.movementsInReportRange += countMovementsInRange(
          result.events,
          reportStart,
          reportEnd,
        );

        if (apply) {
          const persisted = await persistOrderryTimelineEvents(result.events);
          stats.inserted += persisted.inserted;
          stats.skippedDuplicate += persisted.skipped;
          stats.errors.push(...persisted.errors);
        }

        completedThisRun.push(cand.order_id);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        stats.errors.push(`${cand.order_id}: ${msg}`);
      }

      await sleep(delayMs);
    }
  };

  try {
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
  } finally {
    await requestContext.dispose();
  }

  if (apply && completedThisRun.length > 0) {
    const merged = [...done, ...completedThisRun];
    await setSyncState(SYNC_KEY, {
      completed: merged,
      lastRunAt: new Date().toISOString(),
      lastStats: stats,
    });
  }

  console.log('\n--- Resumen backfill ---');
  console.log(JSON.stringify(stats, null, 2));

  if (validate && apply) {
    const { generateClaroReportFromOrderryMaster } = await import(
      '../src/modules/report-engine/claro-orderry/generate-claro-from-orderry-master'
    );
    const { report, meta } = await generateClaroReportFromOrderryMaster({
      startDate: reportStart,
      endDate: reportEnd,
      region: 'TODOS',
    });
    console.log('\n--- Claro Mensual tras backfill ---');
    console.log(JSON.stringify({ ...meta, reportRows: report.length }, null, 2));
    const sampleIn = report.slice(0, 3).map((r) => ({
      taller: r.Taller,
      motivo: 'incluida: movimiento verificable en rango',
      origen: r['Origen de fechas'],
    }));
    console.log('Ejemplos incluidas:', sampleIn);
    console.log(
      'Ejemplos excluidas: órdenes Claro sin transición de etapa mapeada en el rango (ver ordersWithRelevantMovementInRange en meta).',
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});