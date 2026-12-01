const SHEET_ID = '1parq_eAadR7i6em9gwj5rCQTRJApdj3N0ELFV5LnSSM';

async function tryGid(gid: string) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${gid}`;
  try {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!r.ok) return null;
    const text = await r.text();
    if (text.includes('<!DOCTYPE') || text.length < 20) return null;
    const header = text.split('\n')[0] || '';
    if (!header.includes('Marca temporal') && !header.includes('Marca temporal ')) return null;
    const lines = text.split('\n').filter((l) => l.trim()).length - 1;
    const lower = text.toLowerCase();
    return {
      gid,
      rows: lines,
      header: header.slice(0, 90),
      claro: (lower.match(/\bclaro\b/g) || []).length,
      operador: (lower.match(/\boperador\b/g) || []).length,
      xiaomi: (lower.match(/\bxiaomi\b/g) || []).length,
      retailer: (lower.match(/\bretail/g) || []).length,
    };
  } catch {
    return null;
  }
}

async function main() {
  const candidates: string[] = [];
  for (let i = 0; i <= 50; i += 1) candidates.push(String(i));
  for (const base of [394499655, 1876689627, 1234567890, 1000000000, 2000000000]) {
    for (let d = -5; d <= 5; d += 1) candidates.push(String(base + d));
  }

  const unique = [...new Set(candidates)];
  const found: NonNullable<Awaited<ReturnType<typeof tryGid>>>[] = [];

  for (const gid of unique) {
    const hit = await tryGid(gid);
    if (hit) found.push(hit);
  }

  console.log('Valid pre-alert tabs:');
  for (const f of found.sort((a, b) => b.rows - a.rows)) {
    console.log(JSON.stringify(f));
  }
}

main().catch(console.error);
