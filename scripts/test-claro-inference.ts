const isClaroCac = (cac: string) => /-[A-Z]{3}-\d{2,4}$/i.test(cac.trim());

function infer(row: Record<string, string>): string {
  const text = [
    row['Servicios Logístico / Pre Alerta'] || row['Servicios Logistico / Pre Alerta'] || '',
    row['Tienda / CAC'] || row['Tienda/CAC'] || '',
    row.Marcas || '',
    row.RETAILER || '',
  ]
    .join(' ')
    .toLowerCase();

  if (text.includes('xiaomi') && !text.includes('recolecci')) return 'XIAOMI';
  if (text.includes('claro') || text.includes('operador') || text.includes('distribuidor')) return 'CLARO';

  const cac = String(row['Tienda / CAC'] || row['Tienda/CAC'] || '').trim();
  const service = String(row['Servicios Logístico / Pre Alerta'] || row['Servicios Logistico / Pre Alerta'] || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (service.includes('recoleccion en tienda')) return 'CLARO';
  if (service === 'guate' && isClaroCac(cac)) return 'CLARO';
  if (isClaroCac(cac) && (service.includes('mensajeria') || service.includes('recoleccion'))) return 'CLARO';

  if (row.RETAILER || text.includes('retail') || text.includes('reteiler')) return 'RETAILER';
  if (service.includes('agencia') || service.includes('maxd') || service.includes('punto naranja')) return 'RETAILER';

  return 'UNKNOWN';
}

import { getBackofficePrealertRowsFromGoogleSheets } from '../src/lib/supabase-store';

async function main() {
  const rows = await getBackofficePrealertRowsFromGoogleSheets();
  const counts = new Map<string, number>();
  for (const row of rows) {
    const c = infer(row.raw);
    counts.set(c, (counts.get(c) || 0) + 1);
  }
  console.log('Inferred clients:', Object.fromEntries(counts));

  const claro = rows.filter((r) => infer(r.raw) === 'CLARO');
  const recent = claro.filter((r) => r.requestAt && new Date(r.requestAt) > new Date(Date.now() - 7 * 86400000));
  console.log('CLARO total', claro.length, 'last 7d', recent.length);
}

main().catch(console.error);
