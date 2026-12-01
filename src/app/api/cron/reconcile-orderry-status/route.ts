import { NextRequest, NextResponse } from 'next/server';
import { reconcileOrderryStatusSnapshot } from '@/lib/orderry/reconcile-orderry-status';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 300;

/** POST /api/cron/reconcile-orderry-status — estado actual sin inventar transiciones */
export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const authHeader = req.headers.get('authorization');
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
  }

  try {
    const result = await reconcileOrderryStatusSnapshot();
    return NextResponse.json({ ok: true, ...result });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error en reconciliación de estados.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  return POST(req);
}