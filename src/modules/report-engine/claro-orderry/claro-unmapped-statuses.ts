import { getSupabaseAdmin } from '@/lib/supabase-store';
import { resolveStatusDateColumnLabel } from '../shared/historial-status-columns';
import { CLARO_MANDATORY_ORDERY_STATUS_NAMES } from '../shared/claro-stage-mapping';

export type UnmappedStatusMovement = {
  order_id: string;
  order_name: string | null;
  status_id: number;
  status_name: string;
  changed_at: string;
  source: string;
  date_trust: string;
};

export async function listClaroUnmappedStatusMovements(options?: {
  startDate?: string;
  endDate?: string;
  limit?: number;
}): Promise<{ rows: UnmappedStatusMovement[]; mandatoryMissing: string[] }> {
  const supabase = getSupabaseAdmin();
  const limit = options?.limit ?? 2000;
  const pageSize = 1000;
  const out: UnmappedStatusMovement[] = [];
  const seenStatusNames = new Set<string>();

  for (let from = 0; out.length < limit; from += pageSize) {
    let q = supabase
      .from('order_status_history')
      .select(
        'order_id, order_name, status_id, status_name, changed_at, source, date_trust',
      )
      .order('changed_at', { ascending: false })
      .range(from, from + pageSize - 1);

    if (options?.startDate) q = q.gte('changed_at', options.startDate);
    if (options?.endDate) {
      q = q.lte('changed_at', `${options.endDate}T23:59:59.999Z`);
    }

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const page = data ?? [];

    for (const row of page) {
      const statusId = Number(row.status_id);
      const statusName = String(row.status_name ?? '');
      const mapped =
        resolveStatusDateColumnLabel(statusName, statusId) !== undefined ||
        CLARO_MANDATORY_ORDERY_STATUS_NAMES.some(
          (n) => n.toUpperCase() === statusName.toUpperCase(),
        );
      seenStatusNames.add(statusName.toUpperCase());
      if (mapped) continue;

      out.push({
        order_id: String(row.order_id),
        order_name: row.order_name ?? null,
        status_id: statusId,
        status_name: statusName,
        changed_at: String(row.changed_at),
        source: String(row.source ?? ''),
        date_trust: String(row.date_trust ?? ''),
      });
      if (out.length >= limit) break;
    }
    if (page.length < pageSize) break;
  }

  const mandatoryMissing = CLARO_MANDATORY_ORDERY_STATUS_NAMES.filter(
    (name) => !seenStatusNames.has(name.toUpperCase()),
  );

  return { rows: out, mandatoryMissing };
}