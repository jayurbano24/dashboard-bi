import { getBackofficePrealertRowsFromGoogleSheets } from '../src/lib/supabase-store';

async function main() {
  const rows = await getBackofficePrealertRowsFromGoogleSheets();
  const candidates = rows.filter((r) => {
    const blob = JSON.stringify(r.raw).toUpperCase();
    return (
      blob.includes('CLARO') ||
      blob.includes('OPERADOR') ||
      blob.includes('DISTRIBUIDOR') ||
      blob.includes('RECOLECCI') ||
      String(r.raw['Servicios Logístico / Pre Alerta'] || '').toUpperCase().includes('GUATE')
    );
  });

  const byService = new Map<string, number>();
  for (const r of candidates.slice(0, 500)) {
    const svc = String(r.raw['Servicios Logístico / Pre Alerta'] || '').trim();
    byService.set(svc, (byService.get(svc) || 0) + 1);
  }

  console.log('Candidates:', candidates.length);
  console.log('Services in candidates:', [...byService.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20));

  for (const r of candidates.slice(0, 8)) {
    console.log('---');
    console.log('client', r.client, 'cac', r.customer);
    console.log('service', r.raw['Servicios Logístico / Pre Alerta']);
    console.log('conduce', r.raw['Números de Conduce']);
    console.log('marca', r.raw.Marcas, 'request', r.requestAt);
  }
}

main().catch(console.error);
