import { NextResponse } from 'next/server';
import { activoEntrada } from '@/modules/pc/domain/contratos';
import { guardarPdf, leerEstado, PcRepositorioError } from '@/modules/pc/infrastructure/pc-repository';
import { requirePc } from '@/modules/pc/infrastructure/sesion-pc';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const sesion = await requirePc();
    if (!sesion.ok) return NextResponse.json({ ok: false, error: sesion.error }, { status: sesion.status });
    const form = await request.formData();
    const archivo = form.get('archivo');
    const crudo = form.get('activo');
    const evidenciaId = form.get('evidenciaId');
    if (!(archivo instanceof File) || typeof crudo !== 'string') {
      return NextResponse.json({ ok: false, error: 'Datos no válidos.' }, { status: 400 });
    }
    let json: unknown;
    try {
      json = JSON.parse(crudo);
    } catch {
      return NextResponse.json({ ok: false, error: 'Datos no válidos.' }, { status: 400 });
    }
    const activo = activoEntrada.safeParse(json);
    if (!activo.success) return NextResponse.json({ ok: false, error: 'Datos no válidos.' }, { status: 400 });
    const id = typeof evidenciaId === 'string' && evidenciaId.trim() ? evidenciaId.trim() : undefined;
    await guardarPdf(sesion.supabase, activo.data, archivo, id);
    const estado = await leerEstado(sesion.supabase);
    const disposicion = estado.disposiciones.find((item) => item.id === activo.data.id);
    if (!disposicion) return NextResponse.json({ ok: false, error: 'No se pudo pasar la línea a disposición.' }, { status: 500 });
    return NextResponse.json({ ok: true, disposicion });
  } catch (error) {
    if (error instanceof PcRepositorioError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    console.error('[pc/evidencias]', error instanceof Error ? error.message : 'error');
    return NextResponse.json({ ok: false, error: 'No se pudo guardar el PDF.' }, { status: 500 });
  }
}
