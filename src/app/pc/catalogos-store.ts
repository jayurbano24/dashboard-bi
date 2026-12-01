import { z } from 'zod';

export const CATALOGO_IDS = [
  'marca',
  'modelo',
  'sd',
  'memoria',
  'generacion',
  'pantalla',
  'recc',
] as const;

export type CatalogoId = (typeof CATALOGO_IDS)[number];

export type CatalogoRegistro = {
  id: string;
  catalogo: CatalogoId;
  valores: Record<string, string>;
  activo: boolean;
  creadoEn: string;
};

const STORAGE_KEY = 'pc-catalogos-v1';

const registroSchema = z.object({
  id: z.string().min(1),
  catalogo: z.enum(CATALOGO_IDS),
  valores: z.record(z.string()),
  activo: z.boolean(),
  creadoEn: z.string().min(1),
});

export function leerCatalogos(): CatalogoRegistro[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = z.array(registroSchema).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export function aplicarCatalogosRemotos(valor: unknown) {
  const parsed = z.array(registroSchema).safeParse(valor);
  if (!parsed.success) return false;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed.data));
  return true;
}

export function guardarCatalogos(registros: CatalogoRegistro[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(registros));
  void import('./pc-remoto').then(({ programarEstado }) => programarEstado('catalogos'));
}

const MODELOS_LAPTOP: { marca: string; nombre: string }[] = [
  { marca: 'Dell', nombre: 'Latitude 7430' },
  { marca: 'Dell', nombre: 'Latitude 5440' },
  { marca: 'Dell', nombre: 'Latitude 5420' },
  { marca: 'Dell', nombre: 'XPS 13' },
  { marca: 'HP', nombre: 'EliteBook 840 G8' },
  { marca: 'HP', nombre: 'EliteBook 840 G9' },
  { marca: 'HP', nombre: 'ProBook 450 G9' },
  { marca: 'Lenovo', nombre: 'ThinkPad T14' },
  { marca: 'Lenovo', nombre: 'ThinkPad T480' },
  { marca: 'Lenovo', nombre: 'ThinkPad E14' },
  { marca: 'Acer', nombre: 'Aspire 5' },
  { marca: 'Acer', nombre: 'TravelMate P2' },
  { marca: 'ASUS', nombre: 'VivoBook 15' },
  { marca: 'ASUS', nombre: 'ExpertBook B1' },
  { marca: 'Apple', nombre: 'MacBook Air 13' },
  { marca: 'Apple', nombre: 'MacBook Pro 14' },
];

function normalizar(valor: string) {
  return valor.trim().toLocaleLowerCase('es');
}

function yaExiste(registros: CatalogoRegistro[], catalogo: CatalogoId, valores: Record<string, string>) {
  return registros.some((item) => {
    if (item.catalogo !== catalogo || !item.activo) return false;
    return Object.entries(valores).every(([key, value]) => normalizar(item.valores[key] ?? '') === normalizar(value));
  });
}

export function asegurarMarcasModelosLaptop(): CatalogoRegistro[] {
  const registros = leerCatalogos();
  const agregados: CatalogoRegistro[] = [];
  const marcas = [...new Set(MODELOS_LAPTOP.map((item) => item.marca))];

  for (const marca of marcas) {
    if (yaExiste(registros, 'marca', { nombre: marca }) || yaExiste(agregados, 'marca', { nombre: marca })) continue;
    agregados.push({
      id: crypto.randomUUID(),
      catalogo: 'marca',
      valores: { nombre: marca },
      activo: true,
      creadoEn: new Date().toISOString(),
    });
  }

  for (const modelo of MODELOS_LAPTOP) {
    const valores = { marca: modelo.marca, nombre: modelo.nombre };
    if (yaExiste(registros, 'modelo', valores) || yaExiste(agregados, 'modelo', valores)) continue;
    agregados.push({
      id: crypto.randomUUID(),
      catalogo: 'modelo',
      valores,
      activo: true,
      creadoEn: new Date().toISOString(),
    });
  }

  if (agregados.length === 0) return registros;
  const siguientes = [...agregados, ...registros];
  guardarCatalogos(siguientes);
  return siguientes;
}

const CLASIFICACION_RECC = [
  { clase: 'C', codigo: 'C1', criterio: 'Dañado: destinado a recuperación de piezas o materiales.' },
  { clase: 'C', codigo: 'C2', criterio: 'Usado en mal estado: presenta desgaste intenso y antigüedad considerable.' },
  { clase: 'C', codigo: 'C3', criterio: 'Usado en estado regular: presenta desgaste moderado y señales de uso.' },
  { clase: 'C', codigo: 'C4', criterio: 'Usado en buen estado.' },
  { clase: 'C', codigo: 'C5', criterio: 'Usado en muy buen estado.' },
  { clase: 'C', codigo: 'C6', criterio: 'Usado en excelente estado.' },
  { clase: 'C', codigo: 'C7', criterio: 'Reacondicionado certificado: reacondicionado por el vendedor o el fabricante.' },
  { clase: 'C', codigo: 'C8', criterio: 'Sin uso.' },
  { clase: 'C', codigo: 'C9', criterio: 'Nuevo con caja abierta: producto sin uso, con empaque abierto.' },
  { clase: 'C', codigo: 'C10', criterio: 'Nuevo en caja sellada.' },
  { clase: 'F', codigo: 'F1', criterio: 'Equipo coleccionable o especializado.' },
  { clase: 'F', codigo: 'F2', criterio: 'Equipo electrónico especializado verificado.' },
  { clase: 'F', codigo: 'F3', criterio: 'Funciones principales operativas.' },
  { clase: 'F', codigo: 'F4', criterio: 'Hardware funcional.' },
  { clase: 'F', codigo: 'F5', criterio: 'Reacondicionado.' },
  { clase: 'F', codigo: 'F6', criterio: 'Como nuevo.' },
  { clase: 'F', codigo: 'F7', criterio: 'Nuevo en caja sellada.' },
  { clase: 'F', codigo: 'F8', criterio: 'Dañado.' },
];

export function asegurarClasificacionRecc(): CatalogoRegistro[] {
  const registros = leerCatalogos();
  const agregados: CatalogoRegistro[] = [];

  for (const item of CLASIFICACION_RECC) {
    const existe = [...registros, ...agregados].some(
      (registro) => registro.catalogo === 'recc' && registro.activo && normalizar(registro.valores.codigo ?? '') === normalizar(item.codigo),
    );
    if (existe) continue;
    agregados.push({
      id: `recc-${item.codigo.toLocaleLowerCase('es')}`,
      catalogo: 'recc',
      valores: { clase: item.clase, codigo: item.codigo, criterio: item.criterio },
      activo: true,
      creadoEn: new Date().toISOString(),
    });
  }

  if (agregados.length === 0) return registros;
  const siguientes = [...agregados, ...registros];
  guardarCatalogos(siguientes);
  return siguientes;
}

export function textoSeguro(value: string): string | null {
  const limpio = value.replace(/\s+/g, ' ').trim();
  if (!limpio) return null;
  if (/[<>]/.test(limpio) || limpio.startsWith('=')) return null;
  return limpio;
}
