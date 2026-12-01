import { getBackofficePrealertRowsFromGoogleSheets } from '../src/lib/supabase-store';

async function main() {
  const rows = await getBackofficePrealertRowsFromGoogleSheets();
  const byClient = new Map<string, number>();
  for (const row of rows) {
    byClient.set(row.client, (byClient.get(row.client) || 0) + 1);
  }
  console.log('Current client counts:', Object.fromEntries(byClient));

  const wrongClaro = rows.filter((r) => {
    if (r.client !== 'CLARO') return false;
    const cac = String(r.raw['Tienda / CAC'] || r.raw['Tienda/CAC'] || r.customer || '');
    const brand = String(r.raw.Marcas || '');
    return brand.toUpperCase().includes('XIAOMI') || /-[A-Z]{3}-\d{2,4}$/i.test(cac);
  });

  console.log('Likely misclassified as CLARO (Xiaomi CAC):', wrongClaro.length);
  console.log(
    'Sample agencies:',
    [...new Set(wrongClaro.slice(0, 20).map((r) => r.customer))].slice(0, 10),
  );
}

main().catch(console.error);
