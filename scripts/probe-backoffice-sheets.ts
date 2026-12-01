const SHEET_ID = '1parq_eAadR7i6em9gwj5rCQTRJApdj3N0ELFV5LnSSM';

async function probeGid(gid: string) {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${gid}`;
  try {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
    if (!r.ok) return null;
    const text = await r.text();
    if (text.includes('<!DOCTYPE') || text.length < 20) return null;
    const header = (text.split('\n')[0] || '').slice(0, 120);
    const lower = text.toLowerCase();
    const rows = text.split('\n').filter((l) => l.trim()).length - 1;
    return {
      gid,
      rows,
      header,
      hasMarca: lower.includes('marca temporal'),
      hasAgencia: lower.includes('agencia') || lower.includes('cac'),
      hasRetailer: lower.includes('retailer'),
      hasG201: text.includes('G201'),
      hasOakland: text.includes('Oakland'),
      hasRecoleccionTienda: lower.includes('recoleccion en tienda'),
    };
  } catch {
    return null;
  }
}

async function main() {
  const seeds = [
    0, 1, 2, 3, 4, 5, 10, 100, 1000,
    394499655, 394499654, 394499656,
    1876689627, 1876689626, 1876689628,
    1234567890, 1414213562, 987654321,
  ];

  for (let i = 0; i < 200; i += 1) seeds.push(i);

  const unique = [...new Set(seeds.map(String))];
  const hits = [];

  for (const gid of unique) {
    const hit = await probeGid(gid);
    if (hit && hit.rows > 0) hits.push(hit);
  }

  console.log(JSON.stringify(hits.sort((a, b) => b.rows - a.rows), null, 2));
}

main().catch(console.error);
