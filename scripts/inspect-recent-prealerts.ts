import { getBackofficePrealertRowsFromGoogleSheets } from '../src/lib/supabase-store';

async function main() {
  const rows = await getBackofficePrealertRowsFromGoogleSheets();
  const recent = rows
    .filter((r) => r.requestAt)
    .sort((a, b) => new Date(b.requestAt!).getTime() - new Date(a.requestAt!).getTime())
    .slice(0, 5);

  for (const r of recent) {
    console.log('---', r.client, '---');
    console.log('requestAt ISO', r.requestAt);
    console.log('Marca temporal', r.raw['Marca temporal']);
    console.log('Fecha col', r.raw.Fecha);
    console.log('Estatus', r.raw.Estatus || r.raw['ESTATUS DE GARANTIA']);
    console.log('ref', r.reference, 'imei', r.imei?.slice(0, 15));
  }
}

main().catch(console.error);
