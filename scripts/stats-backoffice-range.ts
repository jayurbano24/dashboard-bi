import { loadBackofficePrealertSheets } from '../src/lib/supabase-store';

async function main() {
  const { rows: prealerts } = await loadBackofficePrealertSheets();
  console.log('Total pre-alertas Sheets:', prealerts.length);

  const byClient = new Map<string, number>();
  for (const row of prealerts) {
    byClient.set(row.client, (byClient.get(row.client) || 0) + 1);
  }
  console.log('Por cliente (raw):', Object.fromEntries(byClient));
}

main().catch(console.error);
