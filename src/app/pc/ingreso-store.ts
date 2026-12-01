import { z } from 'zod';

const CASOS_KEY = 'pc-ingresos-v1';
const SEQ_KEY = 'pc-orden-caso-seq';
const BORRADOR_KEY = 'pc-ingreso-borrador';

const lineaSchema = z.object({
  id: z.string().min(1),
  marca: z.string(),
  modelo: z.string(),
  tipoProducto: z.string(),
  cantidad: z.number().int().positive(),
  series: z.array(z.string()),
  clasificacionRecc: z.array(z.string()).default([]),
  reccCosmetica: z.array(z.string()).default([]),
  reccFuncionalidad: z.array(z.string()).default([]),
  flujoR2: z.array(z.string()).default([]),
  contieneDatos: z.enum(['Y', 'N', '']),
  notas: z.string(),
});

const casoSchema = z.object({
  id: z.string().min(1),
  ordenCaso: z.string().min(1),
  ordenCliente: z.string(),
  cliente: z.string(),
  empresa: z.string(),
  direccion: z.string(),
  fechaRecoleccion: z.string(),
  projectId: z.string(),
  lineas: z.array(lineaSchema),
  creadoEn: z.string(),
  guardado: z.boolean(),
});

export type LineaIngreso = z.infer<typeof lineaSchema>;
export type CasoIngreso = z.infer<typeof casoSchema>;

export const TIPOS_PRODUCTO = ['Laptop', 'Desktop', 'Monitor', 'All-in-One', 'Servidor', 'Tablet', 'Impresora', 'Otro'] as const;

function leerJson<T>(key: string, schema: z.ZodType<T, z.ZodTypeDef, unknown>, vacio: T): T {
  if (typeof window === 'undefined') return vacio;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return vacio;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : vacio;
  } catch {
    return vacio;
  }
}

export function leerCasos(): CasoIngreso[] {
  return leerJson(CASOS_KEY, z.array(casoSchema), []);
}

export function leerSecuenciaLocal() {
  const actual = Number(window.localStorage.getItem(SEQ_KEY) || '0');
  return Number.isFinite(actual) && actual > 0 ? Math.floor(actual) : 0;
}

export function escribirSecuenciaLocal(ultima: number) {
  window.localStorage.setItem(SEQ_KEY, String(Math.max(0, Math.floor(ultima))));
}

export function aplicarCasosRemotos(valor: unknown) {
  const parsed = z.array(casoSchema).safeParse(valor);
  if (!parsed.success) return false;
  window.localStorage.setItem(CASOS_KEY, JSON.stringify(parsed.data));
  window.dispatchEvent(new Event('pc-casos'));
  return true;
}

export function aplicarBorradorRemoto(valor: unknown) {
  if (valor == null) {
    window.localStorage.removeItem(BORRADOR_KEY);
    return true;
  }
  const parsed = casoSchema.safeParse(valor);
  if (!parsed.success) return false;
  window.localStorage.setItem(BORRADOR_KEY, JSON.stringify(parsed.data));
  return true;
}

function publicar(parte: 'casos' | 'borrador' | 'catalogos') {
  void import('./pc-remoto').then(({ programarEstado }) => programarEstado(parte));
}

export function guardarCasos(casos: CasoIngreso[]) {
  window.localStorage.setItem(CASOS_KEY, JSON.stringify(casos));
  window.dispatchEvent(new Event('pc-casos'));
  publicar('casos');
}

import { RECC_COSMETICA, RECC_FUNCIONALIDAD } from './recc-grados';

export const GRADOS_COSMETICA = RECC_COSMETICA.map((grado) => grado.codigo);
export const GRADOS_FUNCIONALIDAD = RECC_FUNCIONALIDAD.map((grado) => grado.codigo);

function grado(lista: readonly string[], valor: string) {
  return lista.includes(valor) ? valor : '';
}

export function asignarRecc(casoId: string, lineaId: string, indice: number, campo: 'cosmetica' | 'funcionalidad', valor: string) {
  const casos = leerCasos();
  const siguientes = casos.map((caso) => {
    if (caso.id !== casoId) return caso;
    return {
      ...caso,
      lineas: caso.lineas.map((linea) => {
        if (linea.id !== lineaId) return linea;
        const clave = campo === 'cosmetica' ? 'reccCosmetica' : 'reccFuncionalidad';
        const lista = campo === 'cosmetica' ? GRADOS_COSMETICA : GRADOS_FUNCIONALIDAD;
        const clasificacion = [...linea[clave]];
        while (clasificacion.length < linea.series.length) clasificacion.push('');
        clasificacion[indice] = grado(lista, valor);
        return { ...linea, [clave]: clasificacion };
      }),
    };
  });
  guardarCasos(siguientes);
}

const FLUJOS_R2 = ['C', 'U'] as const;

export function asignarFlujoR2(casoId: string, lineaId: string, indice: number, valor: string) {
  const flujo = FLUJOS_R2.includes(valor as (typeof FLUJOS_R2)[number]) ? valor : '';
  const casos = leerCasos();
  const siguientes = casos.map((caso) => {
    if (caso.id !== casoId) return caso;
    return {
      ...caso,
      lineas: caso.lineas.map((linea) => {
        if (linea.id !== lineaId) return linea;
        const flujos = [...linea.flujoR2];
        while (flujos.length < linea.series.length) flujos.push('');
        flujos[indice] = flujo;
        return { ...linea, flujoR2: flujos };
      }),
    };
  });
  guardarCasos(siguientes);
}

export function leerBorrador(): CasoIngreso | null {
  return leerJson(BORRADOR_KEY, casoSchema.nullable(), null);
}

export function guardarBorrador(caso: CasoIngreso | null) {
  if (!caso) {
    window.localStorage.removeItem(BORRADOR_KEY);
    publicar('borrador');
    return;
  }
  window.localStorage.setItem(BORRADOR_KEY, JSON.stringify(caso));
  publicar('borrador');
}

export function formatearOrden(n: number): string {
  return `PC-${String(n).padStart(6, '0')}`;
}

export function reservarOrdenCaso(): string {
  const actual = Number(window.localStorage.getItem(SEQ_KEY) || '0');
  const siguiente = Number.isFinite(actual) && actual >= 0 ? actual + 1 : 1;
  window.localStorage.setItem(SEQ_KEY, String(siguiente));
  return formatearOrden(siguiente);
}

export type SeriePendiente = {
  lineaId: string;
  item: number;
  unidad: number;
  cantidad: number;
  tipoProducto: string;
  marca: string;
  modelo: string;
};

export function seriesPendientes(lineas: LineaIngreso[]): SeriePendiente[] {
  const faltantes: SeriePendiente[] = [];
  lineas.forEach((item, index) => {
    item.series.forEach((serie, unidad) => {
      if (serie.trim()) return;
      faltantes.push({
        lineaId: item.id,
        item: index + 1,
        unidad: unidad + 1,
        cantidad: item.cantidad,
        tipoProducto: item.tipoProducto,
        marca: item.marca,
        modelo: item.modelo,
      });
    });
  });
  return faltantes;
}

export async function nuevoCaso(): Promise<CasoIngreso> {
  const { reservarOrdenRemota } = await import('./pc-remoto');
  return {
    id: crypto.randomUUID(),
    ordenCaso: await reservarOrdenRemota(),
    ordenCliente: '',
    cliente: '',
    empresa: '',
    direccion: '',
    fechaRecoleccion: '',
    projectId: '',
    lineas: [],
    creadoEn: new Date().toISOString(),
    guardado: false,
  };
}
