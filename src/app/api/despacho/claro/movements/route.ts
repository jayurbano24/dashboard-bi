import { NextResponse } from 'next/server';
import { listStatusMovements } from '@/modules/report-engine/claro-orderry/generate-claro-from-orderry-master';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 120;

/** Detalle de movimientos de estado (bitácora) */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get('startDate') || undefined;
    const endDate = searchParams.get('endDate') || undefined;
    const orderId = searchParams.get('orderId') || undefined;
    const limit = Number(searchParams.get('limit') || '2000');

    const rows = await listStatusMovements({ startDate, endDate, orderId, limit });
    return NextResponse.json({ ok: true, count: rows.length, rows });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al listar movimientos.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}