import { z } from 'zod';

const idRegistro = z.string().regex(/^[A-Za-z0-9-]{8,80}$/);
const idCatalogo = z.string().regex(/^[A-Za-z0-9-]{1,80}$/);

function texto(max: number) {
  return z.string().max(max);
}

export const lineaEntrada = z.object({
  id: idRegistro,
  marca: texto(120),
  modelo: texto(120),
  tipoProducto: texto(80),
  cantidad: z.number().int().min(1).max(500),
  series: z.array(texto(120)).max(500),
  clasificacionRecc: z.array(texto(20)).max(500).default([]),
  reccCosmetica: z.array(texto(20)).max(500).default([]),
  reccFuncionalidad: z.array(texto(20)).max(500).default([]),
  flujoR2: z.array(texto(4)).max(500).default([]),
  contieneDatos: z.enum(['Y', 'N', '']),
  notas: texto(2000),
});

export const casoEntrada = z.object({
  id: idRegistro,
  ordenCaso: z.string().regex(/^PC-\d{6}$/),
  ordenCliente: texto(80),
  cliente: texto(300),
  empresa: texto(300),
  direccion: texto(500),
  fechaRecoleccion: texto(40),
  projectId: texto(80),
  lineas: z.array(lineaEntrada).max(100),
  creadoEn: texto(40),
  guardado: z.boolean(),
});

export const catalogoEntrada = z.object({
  id: idCatalogo,
  catalogo: z.enum(['marca', 'modelo', 'sd', 'memoria', 'generacion', 'pantalla', 'recc']),
  valores: z.record(z.string().max(1000)).refine((valores) => Object.keys(valores).length <= 20),
  activo: z.boolean(),
  creadoEn: texto(40),
});

export const discoEntrada = z.object({
  serie: texto(80),
  tamano: texto(40),
  borrado: texto(40),
  destruccion: texto(20),
});

export const informeEntrada = z.object({
  bateria: texto(120),
  lote: texto(80),
  cargador: texto(40),
  memoria: texto(40),
  condicionFuncional: texto(120),
  fechaPrueba: texto(40),
  tecnico: texto(160),
  comentarios: texto(2000),
  valorRemarket: texto(40),
  precioTecnico: texto(40),
  tarifaServicio: texto(40),
  estadoFinal: texto(40),
  serie: texto(80),
  discos: z.array(discoEntrada).max(2),
});

export const activoEntrada = z.object({
  id: idRegistro,
  casoId: idRegistro,
  lineaId: idRegistro,
  indice: z.number().int().min(0).max(500),
  orden: z.string().regex(/^PC-\d{6}$/),
  cliente: texto(300),
  empresa: texto(300),
  equipo: texto(200),
  serie: texto(120),
  cosmetica: texto(20),
  funcionalidad: texto(20),
  flujoR2: texto(4),
});

export const estadoEntrada = z
  .object({
    casos: z.array(casoEntrada).max(500).optional(),
    borrador: casoEntrada.nullable().optional(),
    catalogos: z.array(catalogoEntrada).max(2000).optional(),
    siguienteOrden: z.number().int().min(1).max(1_000_000).optional(),
  })
  .refine((valor) => valor.casos !== undefined || valor.borrador !== undefined || valor.catalogos !== undefined || valor.siguienteOrden !== undefined);

export type CasoEntrada = z.infer<typeof casoEntrada>;
export type CatalogoEntrada = z.infer<typeof catalogoEntrada>;
export type InformeEntrada = z.infer<typeof informeEntrada>;
export type ActivoEntrada = z.infer<typeof activoEntrada>;
