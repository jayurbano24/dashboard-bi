import { NextResponse } from 'next/server';
import { estadoEntrada } from '@/modules/pc/domain/contratos';
import { guardarEstado, leerEstado, PcRepositorioError } from '@/modules/pc/infrastructure/pc-repository';
import { requirePc } from '@/modules/pc/infrastructure/sesion-pc';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function errorDe(error: unknown) {
  if (error instanceof PcRepositorioError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
  console.error('[pc/estado]', error instanceof Error ? error.message : 'error');
  return NextResponse.json({ ok: false, error: 'No se pudo leer la base de datos.' }, { status: 500 });
}

export async function GET() {
  try {
    const sesion = await requirePc();
    if (!sesion.ok) return NextResponse.json({ ok: false, error: sesion.error }, { status: sesion.status });
    const estado = await leerEstado(sesion.supabase);
    return NextResponse.json({ ok: true, ...estado });
  } catch (error) {
    return errorDe(error);
  }
}

export async function PUT(request: Request) {
  try {
    const sesion = await requirePc();
    if (!sesion.ok) return NextResponse.json({ ok: false, error: sesion.error }, { status: sesion.status });
    const cuerpo: unknown = await request.json();
    const entrada = estadoEntrada.safeParse(cuerpo);
    if (!entrada.success) {
      console.error('[pc/estado] validacion', entrada.error.issues.map((issue) => issue.path.join('.')));
      return NextResponse.json({ ok: false, error: 'Datos no válidos.' }, { status: 400 });
    }
    await guardarEstado(sesion.supabase, entrada.data);
    const estado = await leerEstado(sesion.supabase);
    return NextResponse.json({ ok: true, ...estado });
  } catch (error) {
    return errorDe(error);
  }
}
