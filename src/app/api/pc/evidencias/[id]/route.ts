import { NextResponse } from 'next/server';
import { informeEntrada } from '@/modules/pc/domain/contratos';
import { descargarPdf, guardarInforme, PcRepositorioError } from '@/modules/pc/infrastructure/pc-repository';
import { requirePc } from '@/modules/pc/infrastructure/sesion-pc';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function errorDe(error: unknown, accion: string) {
  if (error instanceof PcRepositorioError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  console.error(`[pc/evidencias/${accion}]`, error instanceof Error ? error.message : 'error');
  return NextResponse.json({ ok: false, error: 'No se pudo leer el PDF.' }, { status: 500 });
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const sesion = await requirePc();
    if (!sesion.ok) return NextResponse.json({ ok: false, error: sesion.error }, { status: sesion.status });
    const { id } = await context.params;
    const pdf = await descargarPdf(sesion.supabase, id);
    return new NextResponse(pdf.archivo, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${pdf.nombre}"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (error) {
    return errorDe(error, 'descarga');
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const sesion = await requirePc();
    if (!sesion.ok) return NextResponse.json({ ok: false, error: sesion.error }, { status: sesion.status });
    const { id } = await context.params;
    const cuerpo: unknown = await request.json();
    const informe = informeEntrada.safeParse(cuerpo && typeof cuerpo === 'object' && 'informe' in cuerpo ? cuerpo.informe : null);
    if (!informe.success) return NextResponse.json({ ok: false, error: 'Datos no válidos.' }, { status: 400 });
    await guardarInforme(sesion.supabase, id, informe.data);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return errorDe(error, 'informe');
  }
}
