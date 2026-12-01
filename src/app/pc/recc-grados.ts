export const RECC_COSMETICA = [
  { codigo: 'C1', titulo: 'Dañado', detalle: 'Destinado a recuperación de piezas o materiales.' },
  { codigo: 'C2', titulo: 'Usado en mal estado', detalle: 'Presenta desgaste intenso y antigüedad considerable.' },
  { codigo: 'C3', titulo: 'Usado en estado regular', detalle: 'Presenta desgaste moderado y señales de uso.' },
  { codigo: 'C4', titulo: 'Usado en buen estado', detalle: 'Usado en buen estado.' },
  { codigo: 'C5', titulo: 'Usado en muy buen estado', detalle: 'Usado en muy buen estado.' },
  { codigo: 'C6', titulo: 'Usado en excelente estado', detalle: 'Usado en excelente estado.' },
  { codigo: 'C7', titulo: 'Reacondicionado certificado', detalle: 'Reacondicionado por el vendedor o el fabricante.' },
  { codigo: 'C8', titulo: 'Sin uso', detalle: 'Sin uso.' },
  { codigo: 'C9', titulo: 'Nuevo con caja abierta', detalle: 'Producto sin uso, con empaque abierto.' },
  { codigo: 'C10', titulo: 'Nuevo en caja sellada', detalle: 'Nuevo en caja sellada.' },
] as const;

export const RECC_FUNCIONALIDAD = [
  {
    codigo: 'F1',
    titulo: 'Equipo coleccionable o especializado',
    detalle: 'Equipo coleccionable o especializado.',
    cosmetica: ['C6', 'C5', 'C4', 'C3'],
  },
  {
    codigo: 'F2',
    titulo: 'Equipo electrónico especializado verificado',
    detalle: 'Equipo electrónico especializado verificado.',
    cosmetica: ['C7', 'C6'],
  },
  {
    codigo: 'F3',
    titulo: 'Funciones principales operativas',
    detalle: 'Funciones principales operativas.',
    cosmetica: ['C6', 'C5', 'C4'],
  },
  {
    codigo: 'F4',
    titulo: 'Hardware funcional',
    detalle: 'Hardware funcional.',
    cosmetica: ['C6'],
  },
  {
    codigo: 'F5',
    titulo: 'Reacondicionado',
    detalle: 'Reacondicionado.',
    cosmetica: ['C6'],
  },
  {
    codigo: 'F6',
    titulo: 'Como nuevo',
    detalle: 'Como nuevo.',
    cosmetica: ['C7'],
  },
  {
    codigo: 'F7',
    titulo: 'Nuevo en caja sellada',
    detalle: 'Nuevo en caja sellada.',
    cosmetica: ['C10'],
  },
  {
    codigo: 'F8',
    titulo: 'Dañado',
    detalle: 'Dañado.',
    cosmetica: ['C1'],
  },
] as const;

export function cosmeticasPara(funcionalidad: string) {
  if (!funcionalidad) return RECC_COSMETICA;
  const vinculo = RECC_FUNCIONALIDAD.find((grado) => grado.codigo === funcionalidad);
  if (!vinculo) return RECC_COSMETICA;
  const permitidas = new Set<string>(vinculo.cosmetica);
  return RECC_COSMETICA.filter((grado) => permitidas.has(grado.codigo));
}
