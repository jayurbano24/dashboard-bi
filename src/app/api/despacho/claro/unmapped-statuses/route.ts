import { NextResponse } from 'next/server';
import { listClaroUnmappedStatusMovements } from '@/modules/report-engine/claro-orderry/claro-unmapped-statuses';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 120;

/** Movimientos cuyo estado no está mapeado a columnas Claro (control de calidad). */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get('startDate') || undefined;
    const endDate = searchParams.get('endDate') || undefined;
    const limit = Number(searchParams.get('limit') || '500');

    const { rows, mandatoryMissing } = await listClaroUnmappedStatusMovements({
      startDate,
      endDate,
      limit,
    });

    return NextResponse.json({
      ok: true,
      count: rows.length,
      rows,
      mandatoryMissing,
      hint:
        mandatoryMissing.length > 0
          ? 'Estados obligatorios sin ocurrencias en el rango consultado (puede ser normal si no hubo transiciones).'
          : undefined,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Error al listar estados no mapeados.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}