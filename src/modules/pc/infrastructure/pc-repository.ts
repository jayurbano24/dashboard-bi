import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  activoEntrada,
  casoEntrada,
  catalogoEntrada,
  informeEntrada,
  type ActivoEntrada,
  type CasoEntrada,
  type CatalogoEntrada,
  type InformeEntrada,
} from '@/modules/pc/domain/contratos';
import { interpretarInforme, textoDePdf } from '@/app/pc/leer-informe-pdf';

const BUCKET = 'pc-evidencias';
const MAX_PDF = 10 * 1024 * 1024;

const casoFila = z.object({
  id: z.string(),
  orden_caso: z.string(),
  orden_cliente: z.string(),
  cliente: z.string(),
  empresa: z.string(),
  direccion: z.string(),
  fecha_recoleccion: z.string(),
  project_id: z.string(),
  guardado: z.boolean(),
  creado_en: z.string(),
});

const lineaFila = z.object({
  id: z.string(),
  caso_id: z.string(),
  marca: z.string(),
  modelo: z.string(),
  tipo_producto: z.string(),
  cantidad: z.number(),
  series: z.array(z.string()),
  clasificacion_recc: z.array(z.string()),
  recc_cosmetica: z.array(z.string()),
  recc_funcionalidad: z.array(z.string()),
  flujo_r2: z.array(z.string()),
  contiene_datos: z.enum(['Y', 'N', '']),
  notas: z.string(),
  posicion: z.number(),
});

const catalogoFila = z.object({
  id: z.string(),
  catalogo: catalogoEntrada.shape.catalogo,
  valores: z.record(z.string()),
  activo: z.boolean(),
  creado_en: z.string(),
});

const disposicionFila = z.object({
  id: z.string(),
  caso_id: z.string(),
  linea_id: z.string(),
  indice: z.number(),
  orden: z.string(),
  cliente: z.string(),
  empresa: z.string(),
  equipo: z.string(),
  serie: z.string(),
  cosmetica: z.string(),
  funcionalidad: z.string(),
  flujo_r2: z.string(),
  enviado_en: z.string(),
});

const evidenciaFila = z.object({
  id: z.string(),
  disposicion_id: z.string(),
  nombre: z.string(),
  tamano: z.number(),
  storage_path: z.string(),
  informe: z.unknown().nullable(),
  creado_en: z.string(),
});

export type EvidenciaGuardada = {
  id: string;
  nombre: string;
  tamano: number;
  informe?: InformeEntrada;
};

export type DisposicionGuardada = ActivoEntrada & {
  evidencias: EvidenciaGuardada[];
  enviadoEn: string;
};

export type EstadoGuardado = {
  casos: CasoEntrada[];
  borrador: CasoEntrada | null;
  catalogos: CatalogoEntrada[];
  disposiciones: DisposicionGuardada[];
  siguienteOrden: number;
};

export class PcRepositorioError extends Error {
  constructor(readonly status: number, mensaje: string) {
    super(mensaje);
  }
}

function fallar(error: { message: string } | null, contexto: string) {
  if (!error) return;
  console.error(`[pc/${contexto}]`, error.message);
  throw new PcRepositorioError(500, 'No se pudo guardar en la base de datos.');
}

function fechaIso(valor: string) {
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? new Date().toISOString() : fecha.toISOString();
}

function casoDesde(fila: z.infer<typeof casoFila>, lineas: z.infer<typeof lineaFila>[]): CasoEntrada {
  return {
    id: fila.id,
    ordenCaso: fila.orden_caso,
    ordenCliente: fila.orden_cliente,
    cliente: fila.cliente,
    empresa: fila.empresa,
    direccion: fila.direccion,
    fechaRecoleccion: fila.fecha_recoleccion,
    projectId: fila.project_id,
    guardado: fila.guardado,
    creadoEn: fechaIso(fila.creado_en),
    lineas: lineas
      .filter((linea) => linea.caso_id === fila.id)
      .sort((a, b) => a.posicion - b.posicion)
      .map((linea) => ({
        id: linea.id,
        marca: linea.marca,
        modelo: linea.modelo,
        tipoProducto: linea.tipo_producto,
        cantidad: linea.cantidad,
        series: linea.series,
        clasificacionRecc: linea.clasificacion_recc,
        reccCosmetica: linea.recc_cosmetica,
        reccFuncionalidad: linea.recc_funcionalidad,
        flujoR2: linea.flujo_r2,
        contieneDatos: linea.contiene_datos,
        notas: linea.notas,
      })),
  };
}

function informeDesde(valor: unknown): InformeEntrada | undefined {
  const parsed = informeEntrada.safeParse(valor);
  return parsed.success ? parsed.data : undefined;
}

async function idsDe(supabase: SupabaseClient, tabla: 'pc_casos' | 'pc_catalogos') {
  const { data, error } = await supabase.from(tabla).select('id');
  fallar(error, `leer-ids-${tabla}`);
  const filas = z.array(z.object({ id: z.string() })).safeParse(data ?? []);
  return filas.success ? filas.data.map((fila) => fila.id) : [];
}

async function borrarFueraDe(supabase: SupabaseClient, tabla: 'pc_casos' | 'pc_catalogos', conservar: string[]) {
  const existentes = await idsDe(supabase, tabla);
  const sobrantes = existentes.filter((id) => !conservar.includes(id));
  if (sobrantes.length === 0) return;
  const { error } = await supabase.from(tabla).delete().in('id', sobrantes);
  fallar(error, `borrar-${tabla}`);
}

export async function leerEstado(supabase: SupabaseClient): Promise<EstadoGuardado> {
  const [casosRes, lineasRes, borradorRes, catalogosRes, contadorRes, disposicionesRes, evidenciasRes] = await Promise.all([
    supabase.from('pc_casos').select('id, orden_caso, orden_cliente, cliente, empresa, direccion, fecha_recoleccion, project_id, guardado, creado_en').order('creado_en', { ascending: true }),
    supabase.from('pc_lineas').select('id, caso_id, marca, modelo, tipo_producto, cantidad, series, clasificacion_recc, recc_cosmetica, recc_funcionalidad, flujo_r2, contiene_datos, notas, posicion').order('posicion', { ascending: true }),
    supabase.from('pc_borrador').select('payload').eq('id', 1).maybeSingle(),
    supabase.from('pc_catalogos').select('id, catalogo, valores, activo, creado_en').order('creado_en', { ascending: true }),
    supabase.from('pc_contador').select('siguiente').eq('id', 1).maybeSingle(),
    supabase.from('pc_disposiciones').select('id, caso_id, linea_id, indice, orden, cliente, empresa, equipo, serie, cosmetica, funcionalidad, flujo_r2, enviado_en').order('enviado_en', { ascending: false }),
    supabase.from('pc_evidencias').select('id, disposicion_id, nombre, tamano, storage_path, informe, creado_en').order('creado_en', { ascending: true }),
  ]);

  fallar(casosRes.error, 'leer-casos');
  fallar(lineasRes.error, 'leer-lineas');
  fallar(borradorRes.error, 'leer-borrador');
  fallar(catalogosRes.error, 'leer-catalogos');
  fallar(contadorRes.error, 'leer-contador');
  fallar(disposicionesRes.error, 'leer-disposiciones');
  fallar(evidenciasRes.error, 'leer-evidencias');

  const casos = z.array(casoFila).parse(casosRes.data ?? []);
  const lineas = z.array(lineaFila).parse(lineasRes.data ?? []);
  const catalogos = z.array(catalogoFila).parse(catalogosRes.data ?? []);
  const disposiciones = z.array(disposicionFila).parse(disposicionesRes.data ?? []);
  const evidencias = z.array(evidenciaFila).parse(evidenciasRes.data ?? []);
  const borrador = casoEntrada.nullable().catch(null).parse(borradorRes.data?.payload ?? null);
  const siguiente = z.object({ siguiente: z.number() }).safeParse(contadorRes.data);

  return {
    casos: casos.map((caso) => casoDesde(caso, lineas)),
    borrador,
    catalogos: catalogos.map((item) => ({
      id: item.id,
      catalogo: item.catalogo,
      valores: item.valores,
      activo: item.activo,
      creadoEn: fechaIso(item.creado_en),
    })),
    disposiciones: disposiciones.map((item) => ({
      id: item.id,
      casoId: item.caso_id,
      lineaId: item.linea_id,
      indice: item.indice,
      orden: item.orden,
      cliente: item.cliente,
      empresa: item.empresa,
      equipo: item.equipo,
      serie: item.serie,
      cosmetica: item.cosmetica,
      funcionalidad: item.funcionalidad,
      flujoR2: item.flujo_r2,
      enviadoEn: fechaIso(item.enviado_en),
      evidencias: evidencias
        .filter((pdf) => pdf.disposicion_id === item.id)
        .map((pdf) => {
          const informe = informeDesde(pdf.informe);
          return {
            id: pdf.id,
            nombre: pdf.nombre,
            tamano: pdf.tamano,
            ...(informe ? { informe } : {}),
          };
        }),
    })),
    siguienteOrden: siguiente.success ? siguiente.data.siguiente : 1,
  };
}

export async function guardarEstado(
  supabase: SupabaseClient,
  entrada: {
    casos?: CasoEntrada[];
    borrador?: CasoEntrada | null;
    catalogos?: CatalogoEntrada[];
    siguienteOrden?: number;
  },
) {
  if (entrada.casos) {
    const ids = entrada.casos.map((caso) => caso.id);
    await borrarFueraDe(supabase, 'pc_casos', ids);
    if (entrada.casos.length > 0) {
      const { error } = await supabase.from('pc_casos').upsert(
        entrada.casos.map((caso) => ({
          id: caso.id,
          orden_caso: caso.ordenCaso,
          orden_cliente: caso.ordenCliente,
          cliente: caso.cliente,
          empresa: caso.empresa,
          direccion: caso.direccion,
          fecha_recoleccion: caso.fechaRecoleccion,
          project_id: caso.projectId,
          guardado: caso.guardado,
          creado_en: fechaIso(caso.creadoEn),
        })),
        { onConflict: 'id' },
      );
      fallar(error, 'guardar-casos');
      const { error: borrarLineas } = await supabase.from('pc_lineas').delete().in('caso_id', ids);
      fallar(borrarLineas, 'borrar-lineas');
      const lineas = entrada.casos.flatMap((caso) =>
        caso.lineas.map((linea, posicion) => ({
          id: linea.id,
          caso_id: caso.id,
          marca: linea.marca,
          modelo: linea.modelo,
          tipo_producto: linea.tipoProducto,
          cantidad: linea.cantidad,
          series: linea.series,
          clasificacion_recc: linea.clasificacionRecc,
          recc_cosmetica: linea.reccCosmetica,
          recc_funcionalidad: linea.reccFuncionalidad,
          flujo_r2: linea.flujoR2,
          contiene_datos: linea.contieneDatos,
          notas: linea.notas,
          posicion,
        })),
      );
      if (lineas.length > 0) {
        const { error: insertar } = await supabase.from('pc_lineas').upsert(lineas, { onConflict: 'id' });
        fallar(insertar, 'guardar-lineas');
      }
    }
  }

  if (entrada.borrador !== undefined) {
    const { error } = await supabase.from('pc_borrador').upsert({ id: 1, payload: entrada.borrador }, { onConflict: 'id' });
    fallar(error, 'guardar-borrador');
  }

  if (entrada.catalogos) {
    const ids = entrada.catalogos.map((item) => item.id);
    await borrarFueraDe(supabase, 'pc_catalogos', ids);
    if (entrada.catalogos.length > 0) {
      const { error } = await supabase.from('pc_catalogos').upsert(
        entrada.catalogos.map((item) => ({
          id: item.id,
          catalogo: item.catalogo,
          valores: item.valores,
          activo: item.activo,
          creado_en: fechaIso(item.creadoEn),
        })),
        { onConflict: 'id' },
      );
      fallar(error, 'guardar-catalogos');
    }
  }

  if (entrada.siguienteOrden !== undefined) {
    const { error } = await supabase.rpc('pc_alinear_contador', { minimo: entrada.siguienteOrden });
    fallar(error, 'alinear-contador');
  }
}

export async function reservarOrden(supabase: SupabaseClient) {
  const { data, error } = await supabase.rpc('pc_reservar_orden');
  fallar(error, 'reservar-orden');
  const orden = z.string().regex(/^PC-\d{6}$/).safeParse(data);
  if (!orden.success) throw new PcRepositorioError(500, 'No se pudo reservar la orden.');
  const numero = Number(orden.data.slice(3));
  return { orden: orden.data, siguiente: numero + 1 };
}

function nombreSeguro(nombre: string) {
  const limpio = nombre.replace(/[<>:"/\\|?*\u0000-\u001F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  const base = limpio.replace(/^=+/, '') || 'evidencia.pdf';
  return base.toLocaleLowerCase('es').endsWith('.pdf') ? base : `${base}.pdf`;
}

async function asegurarDisposicion(supabase: SupabaseClient, activo: ActivoEntrada) {
  const esperado = `${activo.casoId}-${activo.lineaId}-${activo.indice}`;
  if (activo.id !== esperado) throw new PcRepositorioError(400, 'Datos no válidos.');
  const { error } = await supabase.from('pc_disposiciones').upsert(
    {
      id: activo.id,
      caso_id: activo.casoId,
      linea_id: activo.lineaId,
      indice: activo.indice,
      orden: activo.orden,
      cliente: activo.cliente,
      empresa: activo.empresa,
      equipo: activo.equipo,
      serie: activo.serie,
      cosmetica: activo.cosmetica,
      funcionalidad: activo.funcionalidad,
      flujo_r2: activo.flujoR2,
    },
    { onConflict: 'id' },
  );
  fallar(error, 'guardar-disposicion');
}

export async function guardarPdf(
  supabase: SupabaseClient,
  activo: ActivoEntrada,
  archivo: File,
  evidenciaId?: string,
) {
  if (archivo.size <= 0 || archivo.size > MAX_PDF) throw new PcRepositorioError(400, 'Cada PDF debe pesar hasta 10 MB.');
  const tipo = archivo.type.toLocaleLowerCase('es');
  const nombre = archivo.name.toLocaleLowerCase('es');
  if (tipo !== 'application/pdf' && tipo !== 'application/x-pdf' && !nombre.endsWith('.pdf')) {
    throw new PcRepositorioError(400, 'Solo se aceptan archivos PDF.');
  }

  const id = (evidenciaId ?? crypto.randomUUID()).toLowerCase();
  if (!z.string().uuid().safeParse(id).success) throw new PcRepositorioError(400, 'Datos no válidos.');

  await asegurarDisposicion(supabase, activo);

  const { data: previa, error: buscar } = await supabase.from('pc_evidencias').select('id').eq('id', id).maybeSingle();
  fallar(buscar, 'buscar-evidencia');
  if (previa) return;

  const bytes = new Uint8Array(await archivo.arrayBuffer());
  if (bytes.byteLength !== archivo.size) throw new PcRepositorioError(400, 'No se pudo leer el PDF.');
  const ruta = `evidencias/${id}.pdf`;
  const { error: subida } = await supabase.storage.from(BUCKET).upload(ruta, bytes, {
    contentType: 'application/pdf',
    upsert: false,
  });
  if (subida) {
    const { data: ya } = await supabase.from('pc_evidencias').select('id').eq('id', id).maybeSingle();
    if (ya) return;
    console.error('[pc/subir-pdf]', subida.message);
    throw new PcRepositorioError(500, 'No se pudo guardar el PDF.');
  }

  let informe: InformeEntrada | null = null;
  try {
    const texto = await textoDePdf(new Blob([bytes], { type: 'application/pdf' }));
    const leido = interpretarInforme(texto);
    const parsed = informeEntrada.safeParse(leido);
    informe = parsed.success ? parsed.data : null;
  } catch (error) {
    console.error('[pc/leer-pdf]', error instanceof Error ? error.message : 'parse');
  }

  const { error: insertar } = await supabase.from('pc_evidencias').insert({
    id,
    disposicion_id: activo.id,
    nombre: nombreSeguro(archivo.name),
    tamano: archivo.size,
    storage_path: ruta,
    informe,
  });
  if (insertar) {
    await supabase.storage.from(BUCKET).remove([ruta]);
    const { data: ya } = await supabase.from('pc_evidencias').select('id').eq('id', id).maybeSingle();
    if (ya) return;
    console.error('[pc/insertar-evidencia]', insertar.message);
    throw new PcRepositorioError(500, 'No se pudo guardar el PDF.');
  }
}

export async function descargarPdf(supabase: SupabaseClient, id: string) {
  if (!z.string().uuid().safeParse(id).success) throw new PcRepositorioError(400, 'Datos no válidos.');
  const { data, error } = await supabase.from('pc_evidencias').select('nombre, storage_path').eq('id', id).maybeSingle();
  fallar(error, 'buscar-descarga');
  const fila = z.object({ nombre: z.string(), storage_path: z.string() }).safeParse(data);
  if (!fila.success) throw new PcRepositorioError(404, 'No se encontró el PDF.');
  const archivo = await supabase.storage.from(BUCKET).download(fila.data.storage_path);
  if (archivo.error || !archivo.data) {
    console.error('[pc/descargar-pdf]', archivo.error?.message ?? 'vacio');
    throw new PcRepositorioError(404, 'No se encontró el PDF.');
  }
  return { nombre: fila.data.nombre.replace(/["\r\n]/g, ''), archivo: archivo.data };
}

export async function guardarInforme(supabase: SupabaseClient, id: string, informe: InformeEntrada) {
  if (!z.string().uuid().safeParse(id).success) throw new PcRepositorioError(400, 'Datos no válidos.');
  const { data, error } = await supabase.from('pc_evidencias').update({ informe }).eq('id', id).select('id');
  fallar(error, 'guardar-informe');
  if (!data || data.length === 0) throw new PcRepositorioError(404, 'No se encontró el PDF.');
}
