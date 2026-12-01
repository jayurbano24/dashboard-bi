import { getBackofficePrealertRowsFromGoogleSheets } from '../src/lib/supabase-store';

async function main() {
  const rows = await getBackofficePrealertRowsFromGoogleSheets();
  const serviceCounts = new Map<string, number>();

  for (const row of rows) {
    const service = String(
      row.raw['Servicios Logístico / Pre Alerta'] ||
        row.raw['Servicios Logistico / Pre Alerta'] ||
        row.raw['RETAILER'] ||
        '',
    )
      .trim()
      .toUpperCase()
      .slice(0, 60);
    if (!service) continue;
    serviceCounts.set(service, (serviceCounts.get(service) || 0) + 1);
  }

  const sorted = [...serviceCounts.entries()].sort((a, b) => b[1] - a[1]);
  console.log('Top service values:');
  for (const [k, v] of sorted.slice(0, 40)) {
    console.log(v, k);
  }

  const operador = rows.filter((r) =>
    JSON.stringify(r.raw).toUpperCase().includes('OPERADOR'),
  );
  console.log('\nRows mentioning OPERADOR:', operador.length);
  if (operador[0]) {
    console.log('Sample OPERADOR raw keys:', Object.keys(operador[0].raw).slice(0, 15));
    console.log('Sample OPERADOR raw:', operador[0].raw);
  }
}

main().catch(console.error);
