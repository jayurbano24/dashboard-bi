import { formatClaroReportDateTime } from '@/lib/claro-guatemala-dates';
import { RawOrderData, ClaroReportRow } from '../shared/types';
import { CatalogEngine } from './CatalogEngine';
import { SLAEngine } from './SLAEngine';
import {
  CLARO_HISTORIAL_DATE_KEYS,
  resolveClaroDevolverDate,
  resolveClaroEntregaCacDate,
  resolveClaroEnvioCacDate,
  resolveClaroFolioCreacionDate,
  resolveClaroRecepcionTallerDate,
  resolveClaroReparacionCsaDate,
} from '../shared/claro-date-sources';

export type ClaroHomologationContext = {
  /** Fechas agregadas desde historial_movimientos (labels de historial-status-columns). */
  historialDates?: Record<string, string>;
  origenFechas?: string;
  /** Reporte Orderry master: no usar created_at / closed_at / done_at como sustituto. */
  historialOnly?: boolean;
};

export class HomologationEngine {
  private catalog: CatalogEngine;
  private slaEngine: SLAEngine;

  constructor(catalog: CatalogEngine, slaEngine: SLAEngine) {
    this.catalog = catalog;
    this.slaEngine = slaEngine;
  }

  /** Lógica legacy (payload / campos duplicados) — solo para scripts de comparación SLA. */
  public homologateRowLegacy(row: RawOrderData): ClaroReportRow {
    const created = row.created_at || row.fecha;
    return this.buildRow(row, {
      createdAt: created,
      fechaRecepcionTaller: created,
      closedAt: row.closed_at ?? null,
      fechaEnvioTienda: row.fechaEnvioTienda,
      fechaReparacion: row.done_at || row.fecha_reparacion || null,
      fechaEnvioCac: row.closed_at ?? null,
      fechaEntregaCac: row.fecha_entrega ?? null,
      fechaGrupoGanado: null,
      fechaDevolver: null,
      origenFechas: '(legacy payload)',
    });
  }

  public homologateRow(row: RawOrderData, context: ClaroHomologationContext = {}): ClaroReportRow {
    const hist = context.historialDates ?? {};
    const opts = context.historialOnly ? { historialOnly: true as const } : undefined;

    const fechaEntregaCac = resolveClaroEntregaCacDate(hist, row.closed_at ?? null, opts);

    return this.buildRow(row, {
      createdAt: resolveClaroFolioCreacionDate(hist, row.created_at ?? null, opts),
      fechaRecepcionTaller: resolveClaroRecepcionTallerDate(hist, row.created_at ?? null, opts),
      closedAt: fechaEntregaCac,
      fechaEnvioTienda: hist[CLARO_HISTORIAL_DATE_KEYS.envioTiendaCac] || null,
      fechaReparacion: resolveClaroReparacionCsaDate(hist, row, opts),
      fechaEnvioCac: resolveClaroEnvioCacDate(row, hist),
      fechaEntregaCac,
      fechaGrupoGanado: hist[CLARO_HISTORIAL_DATE_KEYS.grupoGanado] || null,
      fechaDevolver: resolveClaroDevolverDate(row, hist, opts),
      origenFechas: context.origenFechas ?? '',
    });
  }

  private buildRow(
    row: RawOrderData,
    dates: {
      createdAt: unknown;
      fechaRecepcionTaller: unknown;
      closedAt: unknown;
      fechaEnvioTienda: unknown;
      fechaReparacion: unknown;
      fechaEnvioCac: unknown;
      fechaEntregaCac: unknown;
      fechaGrupoGanado: unknown;
      fechaDevolver: unknown;
      origenFechas: string;
    },
  ): ClaroReportRow {
    const getStr = (val: unknown): string => (val !== undefined && val !== null ? String(val).trim() : '');
    const parseDate = (val: unknown): Date | null => {
      if (!val) return null;
      const d = new Date(String(val));
      return Number.isNaN(d.getTime()) ? null : d;
    };
    const formatDate = (val: unknown): string => {
      if (val === undefined || val === null || val === '') return '';
      if (val instanceof Date) {
        return Number.isNaN(val.getTime()) ? '' : formatClaroReportDateTime(val.toISOString());
      }
      return formatClaroReportDateTime(String(val));
    };

    const canalIngreso = getStr(row.canalIngreso || row.origen || row.dealer || row.sucursal);
    const tipoIngreso = getStr(row.tipoIngreso || row.operador || row.retail || row.dealer);

    const prefixMatch = canalIngreso.match(/^([A-Za-z0-9]+)/);
    const agencyPrefix = prefixMatch ? prefixMatch[1].toUpperCase() : '';
    const oficinaVentas = agencyPrefix.slice(0, 4).toUpperCase();

    const region = this.catalog.getRegion(agencyPrefix);
    const gamNoGam = this.catalog.isGam(region) ? 'GAM' : 'NO GAM';

    const createdDate = parseDate(dates.createdAt);
    const recepcionTallerDate = parseDate(dates.fechaRecepcionTaller ?? dates.createdAt);
    const closedDate = parseDate(dates.fechaEntregaCac ?? dates.closedAt);
    const formatInstant = (val: unknown) => formatDate(val);

    const slaResult = this.slaEngine.calculateSLA(recepcionTallerDate, closedDate, gamNoGam);

    const estadoOriginal = getStr(row.estado).toUpperCase();
    const estatus = ['ENTREGADO', 'CLOSED', 'CERRADO'].includes(estadoOriginal) ? 'REPARADO' : getStr(row.estado);

    const tipoOrden = getStr(row.tipo_orden || row.grupo);
    const garantiaVal = getStr(row.garantia).toUpperCase();
    let tiposDeGarantia = '';
    if (tipoOrden.toUpperCase().includes('REPARACION IW') || garantiaVal === 'SI' || garantiaVal === 'IW') {
      tiposDeGarantia = 'GARANTIA FABRICANTE';
    } else if (garantiaVal === 'NO' || garantiaVal === 'OW') {
      tiposDeGarantia = 'FUERA DE GARANTIA';
    }

    return {
      Taller: getStr(row.orderName),
      'Oficina Ventas': oficinaVentas,
      'CAC o Canal': canalIngreso,
      'Tipo Cliente': tipoIngreso,
      Cliente: getStr(row.cliente),
      Teléfono: getStr(row.telefono),
      'Fecha creación Folio': formatInstant(dates.createdAt),
      'Fecha envío por parte tienda CAC': formatInstant(dates.fechaEnvioTienda),
      'Fecha Recepción Taller CSA': formatInstant(dates.fechaRecepcionTaller ?? dates.createdAt),
      'Fecha reparación CSA': formatInstant(dates.fechaReparacion),
      'Fecha Envío CAC': formatInstant(dates.fechaEnvioCac),
      'Fecha entrega CAC': formatInstant(dates.fechaEntregaCac),
      'Fecha Grupo Ganado': formatInstant(dates.fechaGrupoGanado),
      'Fecha Devolver': formatInstant(dates.fechaDevolver),
      'Origen de fechas': dates.origenFechas,
      SLA: slaResult.slaReal,
      'GAM / NO GAM': gamNoGam,
      Folio: getStr(row.folioPdv),
      IMEI: getStr(row.imei || row.serie),
      'Código SAP': getStr(row.modeloSap),
      'Fecha Activación': getStr(row.fechaFacturacion || row.fechaActivacion),
      Marca: getStr(row.marcaDispositivo || row.marca),
      'Modelo SAP': getStr(row.modeloSap || row.modelo),
      'Fecha Facturación': getStr(row.fechaFacturacion),
      Falla: getStr(row.falla),
      Garantía: getStr(row.garantia) || 'IW',
      'Motivo por que no aplica': getStr(row.motivoNoAplica),
      'Usuario o Técnico': getStr(row.tecnico),
      'No Guía envío CAC': getStr(row.numeroGuia),
      'No Guía recibió Taller': getStr(row.guiaRecibio),
      'Falla reportada por Tienda': getStr(row.falla || row.serviciosObras),
      'Reparación realizada': getStr(row.serviciosObras),
      Estatus: estatus,
      'Justificación fuera SLA': getStr(row.justificacionTiempo),
      'Tipos de Garantía': tiposDeGarantia,

      'SLA Objetivo': slaResult.slaObjetivo,
      'SLA Real': slaResult.slaReal,
      'Diferencia SLA': slaResult.diferenciaSla,
      'Horas Excedidas': slaResult.horasExcedidas,
      'Estado SLA': slaResult.estadoSla,
      Cumplimiento: slaResult.cumplimiento,
      'Tiempo Restante': slaResult.tiempoRestante,
    };
  }
}
