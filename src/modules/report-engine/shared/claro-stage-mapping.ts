/**
 * Etapas del reporte Claro Mensual ↔ columnas derivadas de order_status_history.
 * SSOT junto con historial-status-columns.ts y claro-date-sources.ts.
 */
import { CLARO_HISTORIAL_DATE_KEYS } from './claro-date-sources';

export const CLARO_ENTRY_CHANNELS = ['OPERADOR', 'DISTRIBUIDOR-CLARO'] as const;

export type ClaroEntryChannel = (typeof CLARO_ENTRY_CHANNELS)[number];

export function normalizeEntryChannel(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

/** Forma canónica para comparar `tipo_ingreso` (Orderry usa espacio o guión en Distribuidor Claro). */
export function canonicalEntryChannel(value: string | null | undefined): string {
  const n = normalizeEntryChannel(value);
  if (!n) return '';
  if (n === 'OPERADOR') return 'OPERADOR';
  const noSep = n.replace(/[\s-]+/g, '');
  if (noSep === 'DISTRIBUIDORCLARO') return 'DISTRIBUIDOR-CLARO';
  if (n === 'DISTRIBUIDOR-CLARO') return 'DISTRIBUIDOR-CLARO';
  return n;
}

export function isClaroEntryChannel(value: string | null | undefined): boolean {
  const c = canonicalEntryChannel(value);
  return (CLARO_ENTRY_CHANNELS as readonly string[]).includes(c);
}

/** Canales Orderry reconocidos que no entran al backfill Claro (evita scraper en retailer, etc.). */
export const KNOWN_NON_CLARO_ENTRY_CHANNELS = [
  'RETEILER',
  'RETAILER',
  'CLIENTE FINAL',
  'DISTRIBUIDOR',
  'DISTRIBUIDORES',
] as const;

export function isKnownNonClaroEntryChannel(value: string | null | undefined): boolean {
  const n = normalizeEntryChannel(value);
  if (!n) return false;
  if (isClaroEntryChannel(n)) return false;
  return (KNOWN_NON_CLARO_ENTRY_CHANNELS as readonly string[]).includes(n);
}

/** Etapas usadas para decidir si la orden entra al reporte por rango de fechas (movimiento, no created_at). */
/** Estados Orderry que el negocio exige distinguir (nombres exactos en catálogo). */
export const CLARO_MANDATORY_ORDERY_STATUS_NAMES = [
  'ENTREGADO-NOTA DE CREDITO',
  'ENTREGADO -- CAMBIO EN AGENCIA',
  'BODEGA N.C. DISTRIBUIDOR CLARO',
] as const;

export const CLARO_MANDATORY_STATUS_COLUMN: Record<
  (typeof CLARO_MANDATORY_ORDERY_STATUS_NAMES)[number],
  string
> = {
  'ENTREGADO-NOTA DE CREDITO': 'Fecha Entregado Nota de Crédito',
  'ENTREGADO -- CAMBIO EN AGENCIA': 'Fecha Entregado Cambio en Agencia',
  'BODEGA N.C. DISTRIBUIDOR CLARO': 'Fecha Bodega NC Distribuidor Claro',
};

export const CLARO_REPORT_STAGE_FILTER_LABELS = [
  CLARO_HISTORIAL_DATE_KEYS.envioTiendaCac,
  CLARO_HISTORIAL_DATE_KEYS.reparacionCsa,
  CLARO_HISTORIAL_DATE_KEYS.envioCac,
  CLARO_HISTORIAL_DATE_KEYS.grupoGanado,
  CLARO_HISTORIAL_DATE_KEYS.devolver,
  'Fecha Entregado',
  ...Object.values(CLARO_MANDATORY_STATUS_COLUMN),
] as const;

/** Semilla idempotente para claro_report_stage_map (scripts/migrations). */
export const CLARO_REPORT_STAGE_MAP_SEED: Array<{
  stage_key: string;
  display_label: string;
  orderry_status_names: string[];
  report_column: string;
}> = [
  {
    stage_key: 'entrega_nota_credito',
    display_label: 'Entregado nota de crédito',
    orderry_status_names: ['ENTREGADO-NOTA DE CREDITO'],
    report_column: CLARO_MANDATORY_STATUS_COLUMN['ENTREGADO-NOTA DE CREDITO'],
  },
  {
    stage_key: 'entrega_cambio_agencia',
    display_label: 'Entregado cambio en agencia',
    orderry_status_names: ['ENTREGADO -- CAMBIO EN AGENCIA', 'ENTREGADO - CAMBIO EN AGENCIA'],
    report_column: CLARO_MANDATORY_STATUS_COLUMN['ENTREGADO -- CAMBIO EN AGENCIA'],
  },
  {
    stage_key: 'bodega_nc_distribuidor',
    display_label: 'Bodega NC distribuidor Claro',
    orderry_status_names: ['BODEGA N.C. DISTRIBUIDOR CLARO'],
    report_column: CLARO_MANDATORY_STATUS_COLUMN['BODEGA N.C. DISTRIBUIDOR CLARO'],
  },
];

/** Último cierre entre los tres estados obligatorios (por fecha de movimiento en historial). */
export function resolveClaroMandatoryDeliveryOutcome(hist: Record<string, string>): string {
  let latestLabel: string | null = null;
  let latestTime = 0;
  for (const statusName of CLARO_MANDATORY_ORDERY_STATUS_NAMES) {
    const col = CLARO_MANDATORY_STATUS_COLUMN[statusName];
    const fecha = hist[col];
    if (!fecha) continue;
    const t = new Date(fecha).getTime();
    if (Number.isNaN(t)) continue;
    if (t >= latestTime) {
      latestTime = t;
      latestLabel = statusName;
    }
  }
  return latestLabel ?? '';
}

export const CLARO_BITACORA_CUTOVER_NOTE =
  'Fechas anteriores al webhook activo pueden estar marcadas date_trust=unavailable o vacías.';

export type ClaroStageDefinition = {
  stageKey: string;
  reportColumn: string;
  historialLabels: readonly string[];
};

export const CLARO_REPORT_STAGES: ClaroStageDefinition[] = [
  { stageKey: 'recepcion_taller', reportColumn: 'Fecha Recepción Taller CSA', historialLabels: ['Fecha En Tránsito a CSA', 'Fecha Validación SAP', 'Fecha En Diagnóstico'] },
  { stageKey: 'reparacion_csa', reportColumn: CLARO_HISTORIAL_DATE_KEYS.reparacionCsa, historialLabels: [CLARO_HISTORIAL_DATE_KEYS.reparacionCsa, 'Fecha En Control de Calidad'] },
  { stageKey: 'envio_cac', reportColumn: 'Fecha Envío CAC', historialLabels: [CLARO_HISTORIAL_DATE_KEYS.envioCac, 'Fecha Para Devolución al CAC'] },
  { stageKey: 'entrega_cac', reportColumn: 'Fecha entrega CAC', historialLabels: ['Fecha Entregado', 'Fecha Entregado Cambio en Agencia'] },
  { stageKey: 'grupo_ganado', reportColumn: CLARO_HISTORIAL_DATE_KEYS.grupoGanado, historialLabels: [CLARO_HISTORIAL_DATE_KEYS.grupoGanado] },
  { stageKey: 'devolver', reportColumn: 'Fecha Devolver', historialLabels: [CLARO_HISTORIAL_DATE_KEYS.devolver] },
];