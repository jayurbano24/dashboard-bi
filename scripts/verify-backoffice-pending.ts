/**
 * Verifica conteos de pre-alertas (Pendiente ingreso) vía /api/backoffice.
 * Requiere dev server: npm run dev
 *
 *   npx tsx scripts/verify-backoffice-pending.ts
 *   npx tsx scripts/verify-backoffice-pending.ts --range=MONTH
 */
const baseUrl = process.env.BACKOFFICE_API_URL || 'http://localhost:3000';
const range = process.argv.find((arg) => arg.startsWith('--range='))?.split('=')[1] || 'MONTH';

async function main() {
  const res = await fetch(`${baseUrl}/api/backoffice?range=${encodeURIComponent(range)}`, {
    cache: 'no-store',
  });
  const data = (await res.json()) as {
    summary?: { pendingIngreso?: number; pendingCollection?: number; totalRequests?: number };
    breakdown?: Array<{ client: string; pendingIngreso?: number; total?: number }>;
    recentRows?: Array<{ status: string; client: string }>;
    sheetsConnected?: boolean;
    warning?: string;
    error?: string;
  };

  const pendingFromRows = (data.recentRows || []).filter((row) => row.status === 'Pendiente ingreso').length;
  const sumBreakdown = (data.breakdown || []).reduce((sum, row) => sum + (row.pendingIngreso ?? 0), 0);

  console.log('range', range);
  console.log('sheetsConnected', data.sheetsConnected);
  console.log('summary.pendingIngreso', data.summary?.pendingIngreso);
  console.log('breakdown sum pendingIngreso', sumBreakdown);
  console.log('breakdown', data.breakdown?.map((b) => ({ client: b.client, pending: b.pendingIngreso, inRange: b.total })));
  console.log('recentRows pendiente (max 50)', pendingFromRows);
  if (data.warning) console.log('warning', data.warning);
  if (data.error) console.log('error', data.error);

  if ((data.summary?.pendingIngreso ?? 0) !== sumBreakdown) {
    console.error('MISMATCH: summary vs breakdown sum');
    process.exitCode = 1;
  }
}

main().catch(console.error);
