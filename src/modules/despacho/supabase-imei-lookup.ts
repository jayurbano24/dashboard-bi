import { getSupabaseAdmin } from '@/lib/supabase-store';
import {
  anyIdentifierMatches,
  imeiSearchKeys,
  normalizeIdentifier,
  pickBestDisplaySerial,
  serialCandidatesFromOrderRow,
} from '@/modules/despacho/imei-identifiers';
import { bodegaOrigenModoMatchesStatus, type DespachoOrigenModo, isBodegaOrigenModo } from '@/modules/despacho/orderry-dispatch-transitions';

export type SupabaseOrderSnapshotRow = {
  order_id: string;
  order_number: string | null;
  status_name: string | null;
  tipo_ingreso: string | null;
  canal_ingreso: string | null;
  client_name: string | null;
  client_phone: string | null;
  imei: string | null;
  serial: string | null;
  brand: string | null;
  model: string | null;
  device_group: string | null;
  warranty: string | null;
  malfunction: string | null;
  engineer_name: string | null;
  created_at: string | null;
  closed_at: string | null;
  snapshot_json: Record<string, unknown> | null;
};

const SELECT_FIELDS =
  'order_id, order_number, status_name, tipo_ingreso, canal_ingreso, client_name, client_phone, imei, serial, brand, model, device_group, warranty, malfunction, engineer_name, created_at, closed_at, snapshot_json';

export function imeiLookupFragments(searchKeys: string[]): string[] {
  const frags = new Set<string>();
  for (const key of searchKeys) {
    const n = normalizeIdentifier(key);
    if (n.length < 8) continue;
    frags.add(n);
    if (n.length > 10) frags.add(n.slice(-12));
    if (n.length >= 10) frags.add(n.slice(-10));
    if (n.length >= 14) frags.add(n.slice(-14));
    if (n.length >= 15) frags.add(n.slice(-15));
  }
  return [...frags].sort((a, b) => b.length - a.length).slice(0, 10);
}

/** Patrones ilike incluyendo formato almacén Orderry `67952/B2AE7F5W…`. */
export function warehouseIlikePatterns(rawImei: string, frags: string[]): string[] {
  const patterns = new Set<string>();
  const trimmed = rawImei.trim().toUpperCase();
  const warehouse = trimmed.match(/^(\d{5})[\s\-_/\\]+([A-Z0-9]+)$/);
  for (const frag of frags) {
    patterns.add(`%${frag}%`);
    if (warehouse) {
      const [, prefix, body] = warehouse;
      const bodyNorm = normalizeIdentifier(body);
      patterns.add(`%${prefix}/${body}%`);
      patterns.add(`%${prefix}/${bodyNorm}%`);
      patterns.add(`%${prefix}-${body}%`);
      if (frag.length >= 10) patterns.add(`%${prefix}/${frag.slice(-12)}%`);
    }
  }
  return [...patterns].slice(0, 14);
}

export function liveOrderrySearchTokens(rawImei: string): string[] {
  const trimmed = rawImei.trim();
  const tokens = new Set<string>([trimmed, trimmed.toUpperCase()]);
  const warehouse = trimmed.match(/^(\d{5})[\s\-_/\\]+([A-Z0-9]+)$/i);
  if (warehouse) {
    tokens.add(`${warehouse[1]}/${warehouse[2]}`);
    tokens.add(`${warehouse[1]}/${warehouse[2].toUpperCase()}`);
    tokens.add(warehouse[2]);
    tokens.add(warehouse[2].toUpperCase());
  }
  for (const k of imeiSearchKeys(trimmed)) {
    if (k.length >= 8) tokens.add(k);
  }
  return [...tokens].slice(0, 8);
}

function rowIdentifierCandidates(row: SupabaseOrderSnapshotRow): string[] {
  return serialCandidatesFromOrderRow(row);
}

function rowMatchesKeys(row: SupabaseOrderSnapshotRow, searchKeys: string[]): boolean {
  return anyIdentifierMatches(rowIdentifierCandidates(row), searchKeys);
}

function statusAllowed(row: SupabaseOrderSnapshotRow, modo?: DespachoOrigenModo): boolean {
  if (!modo || !isBodegaOrigenModo(modo)) return true;
  const estado = String(row.status_name ?? '').trim();
  return estado.length > 0 && bodegaOrigenModoMatchesStatus(estado, modo);
}

async function queryIlikeColumn(
  column: 'imei' | 'serial',
  pattern: string,
): Promise<SupabaseOrderSnapshotRow[]> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from('ordery_orders')
    .select(SELECT_FIELDS)
    .ilike(column, pattern)
    .limit(30);
  if (error || !data?.length) return [];
  return data as SupabaseOrderSnapshotRow[];
}

async function scanSupabaseOrdersForImei(
  searchKeys: string[],
  options?: { modo?: DespachoOrigenModo; maxRows?: number },
): Promise<SupabaseOrderSnapshotRow | null> {
  const PAGE = 500;
  const maxRows = options?.maxRows ?? 30000;
  let from = 0;
  let scanned = 0;

  try {
    const supabase = getSupabaseAdmin();
    while (scanned < maxRows) {
      const { data, error } = await supabase
        .from('ordery_orders')
        .select(SELECT_FIELDS)
        .range(from, from + PAGE - 1);

      if (error || !data?.length) break;

      for (const row of data as SupabaseOrderSnapshotRow[]) {
        if (options?.modo && !statusAllowed(row, options.modo)) continue;
        if (rowMatchesKeys(row, searchKeys)) return row;
      }

      scanned += data.length;
      if (data.length < PAGE) break;
      from += PAGE;
    }
  } catch {
    return null;
  }
  return null;
}

/** Busca en snapshot local (sin paginar Orderry). */
export async function findSupabaseOrderByImeiKeys(
  rawImei: string,
  options?: { modo?: DespachoOrigenModo },
): Promise<SupabaseOrderSnapshotRow | null> {
  const searchKeys = imeiSearchKeys(rawImei);
  if (searchKeys.length === 0) return null;

  try {
    const tried = new Set<string>();
    const candidates = new Map<string, SupabaseOrderSnapshotRow>();

    const frags = imeiLookupFragments(searchKeys);
    const patterns = warehouseIlikePatterns(rawImei, frags);

    for (const pattern of patterns) {
      if (tried.has(pattern)) continue;
      tried.add(pattern);

      const [byImei, bySerial] = await Promise.all([
        queryIlikeColumn('imei', pattern),
        queryIlikeColumn('serial', pattern),
      ]);

      for (const row of [...byImei, ...bySerial]) {
        if (!rowMatchesKeys(row, searchKeys)) continue;
        if (!statusAllowed(row, options?.modo)) continue;
        candidates.set(row.order_id, row);
      }

      if (candidates.size > 0) {
        return candidates.values().next().value as SupabaseOrderSnapshotRow;
      }
    }

    return await scanSupabaseOrdersForImei(searchKeys, {
      modo: options?.modo,
      maxRows: options?.modo ? 20000 : 30000,
    });
  } catch {
    return null;
  }
}

export function orderMatchFromSupabaseRow(row: SupabaseOrderSnapshotRow): Record<string, unknown> {
  const snap = row.snapshot_json;
  if (snap && typeof snap === 'object' && !Array.isArray(snap)) {
    return { ...(snap as Record<string, unknown>), __fromSupabaseSnapshot: true };
  }

  const cf: Record<string, string> = {};
  if (row.tipo_ingreso) cf.f3129962 = row.tipo_ingreso;
  if (row.canal_ingreso) cf.f3129964 = row.canal_ingreso;
  if (row.warranty) cf.f3129961 = row.warranty;

  return {
    id: row.order_id,
    number: row.order_number ?? row.order_id,
    status: { name: row.status_name ?? '' },
    asset: {
      uid: row.imei ?? row.serial,
      serial: row.serial ?? row.imei,
      brand: row.brand,
      model: row.model,
      title: [row.brand, row.model].filter(Boolean).join(' ').trim(),
      group: row.device_group,
    },
    custom_fields: cf,
    malfunction: row.malfunction,
    engineer: row.engineer_name ? { name: row.engineer_name } : undefined,
    client: row.client_name
      ? { name: row.client_name, phone: row.client_phone ?? '' }
      : undefined,
    created_at: row.created_at,
    closed_at: row.closed_at,
    __fromSupabaseSnapshot: true,
  };
}

export function supabaseRowToAvailableOrder(row: SupabaseOrderSnapshotRow, scannedFallback = '') {
  const imei = pickBestDisplaySerial(row, scannedFallback);
  const marca = String(row.brand ?? '').trim() || 'Sin marca';
  const modelo = String(row.model ?? '').trim() || 'Sin modelo';
  const orderId = Number(row.order_id);
  return {
    imei,
    orderId: Number.isFinite(orderId) && orderId > 0 ? orderId : null,
    ordenNumero: String(row.order_number ?? row.order_id ?? ''),
    marca,
    modelo,
    producto: `${marca} ${modelo}`.trim(),
    estado: String(row.status_name ?? '').trim() || 'Sin estado',
    color: 'N/A' as const,
    canalIngreso: String(row.canal_ingreso ?? 'N/A'),
    tipoIngreso: String(row.tipo_ingreso ?? 'N/A'),
    cliente: row.client_name ?? '',
    telefono: row.client_phone ?? '',
    falla: row.malfunction ?? '',
    tecnico: row.engineer_name ?? '',
    garantia: row.warranty ?? 'SI',
  };
}