import { getSupabaseAdmin } from '@/lib/supabase-store';
import {
  isClaroEntryChannel,
  isKnownNonClaroEntryChannel,
  normalizeEntryChannel,
} from '@/modules/report-engine/shared/claro-stage-mapping';

export type ClaroBackfillCandidate = {
  order_id: string;
  order_name: string;
  /** Orígenes que aportaron la orden (no usa solo modified_at). */
  sources: string[];
};

export type ClaroBackfillExcluded = ClaroBackfillCandidate & {
  tipo_ingreso: string;
  motivo: string;
};

export type ClaroBackfillRevision = ClaroBackfillCandidate & {
  motivo: string;
  tipo_ingreso?: string | null;
};

export type ClaroBackfillCandidatePlan = {
  incluidos: ClaroBackfillCandidate[];
  excluidos_por_canal: ClaroBackfillExcluded[];
  requiere_revision: ClaroBackfillRevision[];
  rawTotal: number;
};

function mergeCandidate(
  map: Map<string, ClaroBackfillCandidate>,
  orderId: string,
  orderName: string,
  source: string,
) {
  const id = orderId.trim();
  if (!id) return;
  const existing = map.get(id);
  if (existing) {
    if (!existing.sources.includes(source)) existing.sources.push(source);
    if (!existing.order_name && orderName) existing.order_name = orderName;
    return;
  }
  map.set(id, {
    order_id: id,
    order_name: orderName.trim() || id,
    sources: [source],
  });
}

async function loadMasterTipoByOrderId(
  orderIds: string[],
): Promise<Map<string, { order_number: string; tipo_ingreso: string | null }>> {
  const out = new Map<string, { order_number: string; tipo_ingreso: string | null }>();
  if (orderIds.length === 0) return out;
  const supabase = getSupabaseAdmin();
  const chunkSize = 80;
  for (let i = 0; i < orderIds.length; i += chunkSize) {
    const chunk = orderIds.slice(i, i + chunkSize);
    const { data, error } = await supabase
      .from('ordery_orders')
      .select('order_id, order_number, tipo_ingreso')
      .in('order_id', chunk);
    if (error) {
      if (error.message.includes('ordery_orders')) return out;
      throw new Error(error.message);
    }
    for (const row of data ?? []) {
      out.set(String(row.order_id), {
        order_number: String(row.order_number ?? ''),
        tipo_ingreso: row.tipo_ingreso ?? null,
      });
    }
  }
  return out;
}

/** Recolecta referencias de orden desde varias fuentes (sin filtrar canal en conduce/historial). */
async function collectRawCandidates(options?: {
  conduceStart?: string;
  conduceEnd?: string;
  movementStart?: string;
  movementEnd?: string;
}): Promise<Map<string, ClaroBackfillCandidate>> {
  const map = new Map<string, ClaroBackfillCandidate>();
  const supabase = getSupabaseAdmin();
  const pageSize = 1000;

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('ordery_orders')
      .select('order_id, order_number, tipo_ingreso')
      .range(from, from + pageSize - 1);
    if (error) {
      if (error.message.includes('ordery_orders')) break;
      throw new Error(error.message);
    }
    const page = data ?? [];
    for (const row of page) {
      if (!isClaroEntryChannel(row.tipo_ingreso ?? '')) continue;
      mergeCandidate(map, String(row.order_id), String(row.order_number ?? ''), 'ordery_orders');
    }
    if (page.length < pageSize) break;
  }

  const conduceStart = options?.conduceStart;
  const conduceEnd = options?.conduceEnd;
  if (conduceStart || conduceEnd) {
    for (let from = 0; ; from += pageSize) {
      let q = supabase
        .from('despacho_conduce_rows')
        .select('order_id, order_name, fecha')
        .not('order_id', 'is', null);
      if (conduceStart) q = q.gte('fecha', conduceStart);
      if (conduceEnd) q = q.lte('fecha', conduceEnd);
      const { data, error } = await q.range(from, from + pageSize - 1);
      if (error) throw new Error(`despacho_conduce_rows: ${error.message}`);
      const page = data ?? [];
      for (const row of page) {
        mergeCandidate(
          map,
          String(row.order_id),
          String(row.order_name ?? ''),
          'conduce_range',
        );
      }
      if (page.length < pageSize) break;
    }
  }

  const movStart = options?.movementStart ?? conduceStart;
  const movEnd = options?.movementEnd ?? conduceEnd;
  if (movStart || movEnd) {
    const queryStart = movStart ? `${movStart}T00:00:00-06:00` : undefined;
    const queryEnd = movEnd ? `${movEnd}T23:59:59.999-06:00` : undefined;
    for (let from = 0; ; from += pageSize) {
      let q = supabase
        .from('historial_movimientos')
        .select('orden_id, fecha_hora_cambio')
        .order('fecha_hora_cambio', { ascending: true });
      if (queryStart) q = q.gte('fecha_hora_cambio', queryStart);
      if (queryEnd) q = q.lte('fecha_hora_cambio', queryEnd);
      const { data, error } = await q.range(from, from + pageSize - 1);
      if (error) {
        if (error.message.includes('historial_movimientos')) break;
        throw new Error(error.message);
      }
      const page = data ?? [];
      for (const row of page) {
        mergeCandidate(map, String(row.orden_id), '', 'historial_movimientos_range');
      }
      if (page.length < pageSize) break;
    }
  }

  return map;
}

/**
 * Clasifica candidatos con SSOT `ordery_orders.tipo_ingreso`.
 * Incluidos: OPERADOR / DISTRIBUIDOR CLARO (espacio o guión).
 * Excluidos: canal conocido no Claro (p. ej. RETEILER).
 * Requiere revisión: sin fila en master o tipo vacío / no reconocido.
 */
export async function planClaroBackfillCandidates(options?: {
  conduceStart?: string;
  conduceEnd?: string;
  movementStart?: string;
  movementEnd?: string;
}): Promise<ClaroBackfillCandidatePlan> {
  const raw = await collectRawCandidates(options);
  const orderIds = [...raw.keys()];
  const master = await loadMasterTipoByOrderId(orderIds);

  const incluidos: ClaroBackfillCandidate[] = [];
  const excluidos_por_canal: ClaroBackfillExcluded[] = [];
  const requiere_revision: ClaroBackfillRevision[] = [];

  for (const cand of raw.values()) {
    const m = master.get(cand.order_id);
    const orderName = m?.order_number || cand.order_name;
    const enriched: ClaroBackfillCandidate = { ...cand, order_name: orderName };

    if (!m) {
      requiere_revision.push({
        ...enriched,
        motivo: 'Sin fila en orderry_orders; sync master pendiente',
        tipo_ingreso: null,
      });
      continue;
    }

    const tipoRaw = m.tipo_ingreso;
    const tipoNorm = normalizeEntryChannel(tipoRaw);

    if (!tipoNorm) {
      requiere_revision.push({
        ...enriched,
        motivo: 'tipo_ingreso vacío en orderry_orders',
        tipo_ingreso: tipoRaw,
      });
      continue;
    }

    if (isClaroEntryChannel(tipoRaw)) {
      incluidos.push(enriched);
      continue;
    }

    if (isKnownNonClaroEntryChannel(tipoRaw)) {
      excluidos_por_canal.push({
        ...enriched,
        tipo_ingreso: tipoNorm,
        motivo: `Canal conocido no Claro: ${tipoNorm}`,
      });
      continue;
    }

    requiere_revision.push({
      ...enriched,
      motivo: `Canal no reconocido; definir si entra a Claro: ${tipoNorm}`,
      tipo_ingreso: tipoRaw,
    });
  }

  incluidos.sort((a, b) => a.order_id.localeCompare(b.order_id));

  return {
    incluidos,
    excluidos_por_canal,
    requiere_revision,
    rawTotal: raw.size,
  };
}

/** Solo cola ejecutable (incluidos). */
export async function listClaroBackfillCandidates(options?: {
  conduceStart?: string;
  conduceEnd?: string;
  movementStart?: string;
  movementEnd?: string;
}): Promise<ClaroBackfillCandidate[]> {
  const plan = await planClaroBackfillCandidates(options);
  return plan.incluidos;
}