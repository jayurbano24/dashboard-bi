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