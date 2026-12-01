import { NextResponse } from 'next/server';
import { buildClaroDespachoReconciliation } from '@/modules/report-engine/claro-orderry/reconcile-despacho';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 120;

/** Conciliación informativa Orderry vs conduce (no excluye del reporte master) */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get('startDate') || undefined;
    const endDate = searchParams.get('endDate') || undefined;

    const { alerts, meta } = await buildClaroDespachoReconciliation({ startDate, endDate });
    return NextResponse.json({ ok: true, count: alerts.length, alerts, meta });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error en conciliación.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}