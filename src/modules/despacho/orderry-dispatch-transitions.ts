/**
 * Transiciones de cierre por pistoleo / conduce — alineadas a flujos Orderry
 * (estados PARA DEVOLUCIÓN* → destinos ENTREGADO / BODEGA según modal de checkboxes).
 */

export type OrderryStatusRef = { id: number; name: string; source?: string };

export function normalizeStatusName(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

export function normalizeStatusLoose(value: string): string {
  return normalizeStatusName(value).replace(/[^A-Z0-9]/g, '');
}

/** Grupo Entrega: órdenes elegibles para pistoleo (inverse = bloqueado). */
export type DespachoOrigenModo = 'entrega' | 'dti_bodega' | 'bd_bodega' | 'life_one_bodega';

export const DTI_BODEGA_SOURCE_LABEL = 'BODEGA PRODUCTO DEFECTUOSO - DTI';
/** Ortografía tal como aparece en Orderry (WAREOUSE). */
export const BAD_BD_BODEGA_SOURCE_LABEL = 'BAD WAREOUSE B+D';
export const LIFE_ONE_BODEGA_SOURCE_LABEL = 'ALMACENADO LIFE-ONE';

const DTI_ENTREGADO_TARGET_NAMES = [
  'ENTREGADO PROD. DEFECTUOSO DTI',
  'ENTREGADO PROD DEFECTUOSO DTI',
];

const BD_ENTREGADO_TARGET_NAMES = [
  'ENTREGADO: B+D',
  'ENTREGADO : B+D',
  'ENTREGADO- B+D',
  'ENTREGADO B+D',
];

const LIFE_ONE_ENTREGADO_TARGET_NAMES = [
  'ENTREGADO - LIFE-ONE',
  'ENTREGADO/LIFE-ONE',
  'ENTREGADO-LIFE-ONE',
  'ENTREGADO LIFE-ONE',
];

export function isDtiBodegaSourceStatus(statusName: string): boolean {
  const n = normalizeStatusName(statusName);
  return n.includes('BODEGA') && n.includes('DEFECTUOSO') && n.includes('DTI');
}

export function isLifeOneBodegaSourceStatus(statusName: string): boolean {
  const n = normalizeStatusName(statusName);
  if (n.includes('ALMACENADO') && n.includes('LIFE') && n.includes('ONE')) return true;
  const loose = normalizeStatusLoose(statusName);
  return loose.includes('ALMACENADOLIFEONE') || loose.includes('ALMACENADOLIFE1');
}

export function isBadBdBodegaSourceStatus(statusName: string): boolean {
  const n = normalizeStatusName(statusName);
  if (n.includes('BAD') && n.includes('B+D') && (n.includes('WAREHOUSE') || n.includes('WAREOUSE'))) {
    return true;
  }
  const loose = normalizeStatusLoose(statusName);
  return loose.includes('BADWAREHOUSEBD') || loose.includes('BADWAREOUSEBD');
}

export function isBodegaOrigenModo(modo: DespachoOrigenModo): boolean {
  return modo === 'dti_bodega' || modo === 'bd_bodega' || modo === 'life_one_bodega';
}

export function bodegaOrigenModoMatchesStatus(statusName: string, modo: DespachoOrigenModo): boolean {
  if (modo === 'dti_bodega') return isDtiBodegaSourceStatus(statusName);
  if (modo === 'bd_bodega') return isBadBdBodegaSourceStatus(statusName);
  if (modo === 'life_one_bodega') return isLifeOneBodegaSourceStatus(statusName);
  return false;
}

export function isDispatchSourceStatus(statusName: string): boolean {
  const s = normalizeStatusName(statusName);
  const tokens = [
    'DEVOL',
    'ESCALADA',
    'NOTA DE CREDITO',
    'NOTA DE CRÉDITO',
    'VALIDACION SAP',
  ];
  return tokens.some((p) => s.includes(p));
}

export function isDispatchSourceBlocked(
  statusName: string,
  modo: DespachoOrigenModo = 'entrega',
): boolean {
  if (!statusName?.trim() || statusName === 'Sin estado') return false;
  if (modo === 'dti_bodega') {
    return !isDtiBodegaSourceStatus(statusName);
  }
  if (modo === 'bd_bodega') {
    return !isBadBdBodegaSourceStatus(statusName);
  }
  if (modo === 'life_one_bodega') {
    return !isLifeOneBodegaSourceStatus(statusName);
  }
  if (
    isDtiBodegaSourceStatus(statusName) ||
    isBadBdBodegaSourceStatus(statusName) ||
    isLifeOneBodegaSourceStatus(statusName)
  ) {
    return true;
  }
  return !isDispatchSourceStatus(statusName);
}

type TargetRule = {
  id: string;
  match: (normalized: string) => boolean;
  /** Prioridad de nombres de estado destino en catálogo Orderry */
  targetNames: string[];
};

const DISPATCH_TARGET_RULES: TargetRule[] = [
  {
    id: 'bodega_sap',
    match: (n) =>
      (n.includes('DEVOLVER') || n.includes('DEVOLUCION')) &&
      (n.includes('BODEGA') || n.includes('SAP')),
    targetNames: ['BODEGA CLARO G945/G935', 'BODEGA N.C. DISTRIBUIDOR CLARO', 'BODEGA CLARO'],
  },
  {
    id: 'cambio_agencia',
    match: (n) => n.includes('CAMBIO') && n.includes('AGENCIA'),
    targetNames: [
      'ENTREGADO -- CAMBIO EN AGENCIA',
      'ENTREGADO-CAMBIO EN AGENCIA',
      'ENTREGADO CAMBIO EN AGENCIA',
    ],
  },
  {
    id: 'nota_credito',
    match: (n) => n.includes('NOTA') && n.includes('CREDITO') && (n.includes('DEVOL') || n.includes('PARA')),
    targetNames: [
      'ENTREGADO-NOTA DE CREDITO',
      'ENTREGADO NOTA DE CREDITO',
      'ENTREGADO/NOTA DE CREDITO',
    ],
  },
  {
    id: 'life_one',
    match: (n) => (n.includes('LIFE') || n.includes('ONE')) && (n.includes('DEVOL') || n.includes('PARA')),
    targetNames: ['ENTREGADO/LIFE-ONE', 'ENTREGADO-LIFE-ONE', 'ALMACENADO LIFE-ONE'],
  },
  {
    id: 'para_devolucion_generico',
    match: (n) => n.includes('DEVOL') || n.includes('PARA DEVOLVER'),
    targetNames: ['ENTREGADO', 'BODEGA N.C. DISTRIBUIDOR CLARO'],
  },
];

const DOA_TARGET_NAMES = [
  'BODEGA PRODUCTO DEFECTUOSO - DTI',
  'BODEGA N.C. DISTRIBUIDOR CLARO',
  'BAD WAREOUSE B+D',
  'BAD WAREHOUSE B+D',
];

function findInCatalog(
  catalog: OrderryStatusRef[],
  candidates: string[],
): OrderryStatusRef | null {
  const loose = (s: string) => normalizeStatusLoose(s);
  for (const name of candidates) {
    const exact = catalog.find((s) => loose(s.name) === loose(name));
    if (exact) return exact;
  }
  for (const name of candidates) {
    const nWant = normalizeStatusName(name);
    const contains = catalog.find((s) => {
      const n = normalizeStatusName(s.name);
      if (n === nWant) return true;
      if (nWant.length >= 12 && n.includes(nWant)) return true;
      return false;
    });
    if (contains) return contains;
  }
  return null;
}

export type PickDispatchTargetOptions = {
  doa?: boolean;
  /** Salida desde BODEGA PRODUCTO DEFECTUOSO - DTI → ENTREGADO PROD. DEFECTUOSO DTI */
  dtiDispatch?: boolean;
  /** Salida desde BAD WAREOUSE B+D → ENTREGADO: B+D */
  bdDispatch?: boolean;
  /** Salida desde ALMACENADO LIFE-ONE → ENTREGADO - LIFE-ONE */
  lifeOneDispatch?: boolean;
};

/**
 * Elige el estado destino de cierre según el estado actual (flujo Orderry).
 */
export function pickDispatchTargetStatus(
  catalog: OrderryStatusRef[],
  currentStatusName: string,
  options?: PickDispatchTargetOptions,
): OrderryStatusRef & { ruleId: string } {
  const n = normalizeStatusName(currentStatusName);

  if (options?.lifeOneDispatch || isLifeOneBodegaSourceStatus(currentStatusName)) {
    const lifeMatch = findInCatalog(catalog, LIFE_ONE_ENTREGADO_TARGET_NAMES);
    if (lifeMatch) {
      return { ...lifeMatch, ruleId: 'life_one_bodega_entregado' };
    }
  }

  if (options?.bdDispatch || isBadBdBodegaSourceStatus(currentStatusName)) {
    const bdMatch = findInCatalog(catalog, BD_ENTREGADO_TARGET_NAMES);
    if (bdMatch) {
      return { ...bdMatch, ruleId: 'bd_bodega_entregado' };
    }
  }

  if (options?.dtiDispatch || isDtiBodegaSourceStatus(currentStatusName)) {
    const dtiMatch = findInCatalog(catalog, DTI_ENTREGADO_TARGET_NAMES);
    if (dtiMatch) {
      return { ...dtiMatch, ruleId: 'dti_bodega_entregado' };
    }
  }

  if (options?.doa) {
    const doaMatch = findInCatalog(catalog, DOA_TARGET_NAMES);
    if (doaMatch) {
      return { ...doaMatch, ruleId: 'doa' };
    }
  }

  for (const rule of DISPATCH_TARGET_RULES) {
    if (!rule.match(n)) continue;
    const found = findInCatalog(catalog, rule.targetNames);
    if (found) {
      return { ...found, ruleId: rule.id };
    }
  }

  const fallback =
    findInCatalog(catalog, ['ENTREGADO']) ??
    catalog.find((s) => normalizeStatusName(s.name).startsWith('ENTREGADO'));
  if (fallback) {
    return { ...fallback, ruleId: 'fallback_entregado' };
  }

  return { id: 1297299, name: 'ENTREGADO', source: 'fallback', ruleId: 'hardcoded' };
}

export function statusUpdateSucceeded(
  targetStatusId: number,
  latestStatusId: number | null,
  latestStatusName: string,
  targetStatusName: string,
): boolean {
  if (latestStatusId != null && latestStatusId === targetStatusId) return true;
  return normalizeStatusLoose(latestStatusName) === normalizeStatusLoose(targetStatusName);
}