import { NextRequest, NextResponse } from 'next/server';
import { findBodegaOrderByImei, suggestSimilarBodegaImeis } from '@/modules/despacho/bodega-inventory';
import {
  findSupabaseOrderByImeiKeys,
  supabaseRowToAvailableOrder,
} from '@/modules/despacho/supabase-imei-lookup';
import {
  bodegaOrigenModoMatchesStatus,
  type DespachoOrigenModo,
  isBodegaOrigenModo,
} from '@/modules/despacho/orderry-dispatch-transitions';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function parseModo(raw: string | null): DespachoOrigenModo | undefined {
  if (raw === 'dti_bodega' || raw === 'bd_bodega' || raw === 'life_one_bodega') return raw;
  return undefined;
}

/** Búsqueda rápida de IMEI/serial en snapshot Supabase (sin barrido Orderry). */
export async function GET(request: NextRequest) {
  const imei = request.nextUrl.searchParams.get('imei')?.trim() ?? '';
  const modo = parseModo(request.nextUrl.searchParams.get('modo'));

  if (!imei) {
    return NextResponse.json({ error: 'Se requiere imei', found: false }, { status: 400 });
  }

  let row = await findSupabaseOrderByImeiKeys(imei);

  if (!row && modo) {
    const bodega = await findBodegaOrderByImei(modo, imei);
    if (bodega) {
      return NextResponse.json({
        found: true,
        source: 'supabase_bodega_scan',
        order: {
          ...bodega,
          color: 'N/A',
        },
        orderId: bodega.orderId,
      });
    }
  }

  if (row) {
    const order = supabaseRowToAvailableOrder(row, imei);
    if (modo && isBodegaOrigenModo(modo) && !bodegaOrigenModoMatchesStatus(order.estado, modo)) {
      return NextResponse.json({
        found: false,
        wrongEstado: true,
        order,
        hint: `El serial existe en Orderry con estado «${order.estado}», no en la bodega seleccionada. Orden ${order.ordenNumero}.`,
      });
    }
    return NextResponse.json({
      found: true,
      source: 'supabase',
      order,
      orderId: row.order_id,
    });
  }

  const suggestions = modo ? await suggestSimilarBodegaImeis(modo, imei, 3) : [];

  return NextResponse.json({
    found: false,
    imei,
    source: 'supabase',
    suggestions,
    hint:
      suggestions.length > 0
        ? `No hay coincidencia exacta. Revise seriales similares en bodega (formato Orderry: 67952/B2AE7F5W…).`
        : undefined,
  });
}