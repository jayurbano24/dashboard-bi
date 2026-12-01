import { NextResponse } from 'next/server';
import { PcRepositorioError, reservarOrden } from '@/modules/pc/infrastructure/pc-repository';
import { requirePc } from '@/modules/pc/infrastructure/sesion-pc';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST() {
  try {
    const sesion = await requirePc();
    if (!sesion.ok) return NextResponse.json({ ok: false, error: sesion.error }, { status: sesion.status });
    const orden = await reservarOrden(sesion.supabase);
    return NextResponse.json({ ok: true, ...orden });
  } catch (error) {
    if (error instanceof PcRepositorioError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error('[pc/orden]', error instanceof Error ? error.message : 'error');
    return NextResponse.json({ ok: false, error: 'No se pudo reservar la orden.' }, { status: 500 });
  }
}
