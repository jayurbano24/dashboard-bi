/** Normaliza IMEI/serial para comparación (solo A-Z0-9). */
export function normalizeIdentifier(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/** Variantes de búsqueda (pistola con prefijo de almacén, guiones, etc.). */
export function imeiSearchKeys(raw: string): string[] {
  const trimmed = String(raw ?? '').trim().toUpperCase();
  const keys = new Set<string>();

  const full = normalizeIdentifier(trimmed);
  if (full.length >= 4) keys.add(full);

  for (const part of trimmed.split(/[\s\-_/\\]+/)) {
    const p = normalizeIdentifier(part);
    if (p.length >= 4) keys.add(p);
  }

  const warehouseBarcode = trimmed.match(/^(\d{5})[\s\-_/\\]+([A-Z0-9]+)$/i);
  if (warehouseBarcode) {
    const prefix = warehouseBarcode[1];
    const serialPart = normalizeIdentifier(warehouseBarcode[2]);
    if (serialPart.length >= 8) keys.add(serialPart);
    keys.add(normalizeIdentifier(`${prefix}/${warehouseBarcode[2]}`));
    keys.add(`${prefix}/${serialPart}`);
  }

  if (full.length > 5 && /^\d{5}/.test(full)) {
    const sinPrefijo = full.slice(5);
    if (sinPrefijo.length >= 8) keys.add(sinPrefijo);
  }

  if (full.length >= 14) {
    keys.add(full.slice(-15));
  }
  if (full.length >= 12) {
    keys.add(full.slice(-14));
    keys.add(full.slice(-12));
  }

  return [...keys].filter((k) => k.length >= 4 && /\d/.test(k));
}

export function identifierMatches(candidate: string, searchKeys: string[]): boolean {
  const c = normalizeIdentifier(candidate);
  if (!c || c.length < 4) return false;

  for (const key of searchKeys) {
    if (c === key) return true;
    const minLen = Math.min(c.length, key.length);
    if (minLen >= 8 && (c.endsWith(key) || key.endsWith(c) || c.includes(key) || key.includes(c))) {
      return true;
    }
  }
  return false;
}

export function anyIdentifierMatches(candidates: string[], searchKeys: string[]): boolean {
  return candidates.some((c) => identifierMatches(c, searchKeys));
}

/** Extrae serial/IMEI desde fila ordery_orders (columnas + snapshot_json + custom fields). */
export function serialCandidatesFromOrderRow(row: {
  imei?: string | null;
  serial?: string | null;
  snapshot_json?: unknown;
}): string[] {
  const out = new Set<string>();
  for (const raw of [row.imei, row.serial]) {
    const n = normalizeIdentifier(raw);
    if (n.length >= 8) out.add(n);
  }
  const snap = row.snapshot_json;
  if (snap && typeof snap === 'object' && !Array.isArray(snap)) {
    const rec = snap as Record<string, unknown>;
    const asset = rec.asset as Record<string, unknown> | undefined;
    const cf = rec.custom_fields as Record<string, unknown> | undefined;
    const values: unknown[] = [
      asset?.uid,
      asset?.serial,
      asset?.imei,
      asset?.serial_number,
      rec.serial_number,
      rec.imei,
    ];
    if (cf) {
      for (const [k, v] of Object.entries(cf)) {
        if (/imei|serial|serie|uid|barcode/i.test(k)) values.push(v);
      }
      values.push(...Object.values(cf));
    }
    for (const v of values) {
      const n = normalizeIdentifier(v);
      if (n.length >= 8 && /\d/.test(n)) out.add(n);
    }
  }
  return [...out];
}

export function pickBestDisplaySerial(
  row: { imei?: string | null; serial?: string | null; snapshot_json?: unknown },
  fallback = '',
): string {
  const candidates = serialCandidatesFromOrderRow(row);
  return candidates.sort((a, b) => b.length - a.length)[0] ?? normalizeIdentifier(fallback);
}