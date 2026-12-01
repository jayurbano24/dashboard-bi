import { getBackofficePrealertRowsFromGoogleSheets } from '../src/lib/supabase-store';

const ORDERRY_API = 'https://api.orderry.com/v2';

async function fetchRecentOrders() {
  const key = process.env.ORDERRY_API_KEY;
  if (!key) throw new Error('ORDERRY_API_KEY missing');

  const orders: Record<string, unknown>[] = [];
  for (let page = 1; page <= 5; page++) {
    const res = await fetch(`${ORDERRY_API}/orders?page=${page}&limit=100`, {
      headers: { Authorization: `Bearer ${key}` },
      cache: 'no-store',
    });
    if (!res.ok) break;
    const data = (await res.json()) as { data?: Record<string, unknown>[] };
    const batch = data.data || [];
    orders.push(...batch);
    if (batch.length < 100) break;
  }
  return orders;
}

async function main() {
  const rows = await getBackofficePrealertRowsFromGoogleSheets();
  const retailer = rows
    .filter((r) => r.client === 'RETAILER' && r.requestAt)
    .sort((a, b) => new Date(b.requestAt!).getTime() - new Date(a.requestAt!).getTime())[0];

  if (!retailer) {
    console.log('No retailer row');
    return;
  }

  console.log('RETAILER row');
  console.log('requestAt', retailer.requestAt);
  console.log('Marca temporal', retailer.raw['Marca temporal']);
  console.log('imei', retailer.imei);
  console.log('reference', retailer.reference);

  const orders = await fetchRecentOrders();
  const imei = String(retailer.imei || '').replace(/\D/g, '');
  const hit = orders.find((o) => {
    const blob = JSON.stringify(o);
    return blob.includes(imei.slice(0, 10));
  });

  if (hit) {
    console.log('matched order', hit.number, hit.created_at);
    const req = new Date(retailer.requestAt!);
    const ord = new Date(String(hit.created_at));
    console.log('orderry before request?', ord < req, 'diff hours', (req.getTime() - ord.getTime()) / 36e5);
  } else {
    console.log('no order match in first 500');
  }
}

main().catch(console.error);
