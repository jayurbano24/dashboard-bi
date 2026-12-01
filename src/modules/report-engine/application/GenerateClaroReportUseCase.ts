import { RawOrderData, ClaroReportRow, ValidationLog } from '../shared/types';
import { BusinessCalendarEngine } from '../domain/BusinessCalendarEngine';
import { SLAEngine } from '../domain/SLAEngine';
import { CatalogEngine } from '../domain/CatalogEngine';
import { HomologationEngine } from '../domain/HomologationEngine';
import { ValidationEngine } from '../domain/ValidationEngine';
import {
  buildClaroOrigenFechas,
  buildClaroOrigenFechasMaster,
  CLARO_HISTORIAL_DATE_KEYS,
  mergeOrderryLiveHintsIntoHistorial,
  type OrderryTimelineHintsLike,
} from '../shared/claro-date-sources';
import { isClaroEntryChannel, resolveClaroMandatoryDeliveryOutcome } from '../shared/claro-stage-mapping';

export type GenerateClaroReportOptions = {
  historialOnly?: boolean;
};

export class GenerateClaroReportUseCase {
  public execute(
    rows: RawOrderData[],
    historialDatesByOrder: Map<string, Record<string, string>> = new Map(),
    historialOrigenByOrder: Map<string, string> = new Map(),
    options: GenerateClaroReportOptions = {},
  ): { report: ClaroReportRow[]; logs: ValidationLog[] } {
    const calendar = new BusinessCalendarEngine();
    const slaEngine = new SLAEngine(calendar);
    const catalog = new CatalogEngine();
    const homologation = new HomologationEngine(catalog, slaEngine);
    const validation = new ValidationEngine();

    const report: ClaroReportRow[] = [];
    const logs: ValidationLog[] = [];

    for (const row of rows) {
      const channel = String(row.tipoIngreso || row.operador || '');
      if (!isClaroEntryChannel(channel)) {
        continue;
      }

      const orderKey = row.orderId ? String(row.orderId) : String(row.orderName || '').trim();
      const hints = options.historialOnly
        ? null
        : (row as { orderryTimelineHints?: OrderryTimelineHintsLike }).orderryTimelineHints;
      const histRaw = mergeOrderryLiveHintsIntoHistorial(historialDatesByOrder.get(orderKey) ?? {}, hints);
      const origenHistorial = historialOrigenByOrder.get(orderKey);

      const stageDates = {
        transito: histRaw[CLARO_HISTORIAL_DATE_KEYS.envioTiendaCac] ?? '',
        reparacion: histRaw[CLARO_HISTORIAL_DATE_KEYS.reparacionCsa] ?? '',
        entrega: histRaw['Fecha Entregado'] ?? '',
      };

      const deliveryOutcome = resolveClaroMandatoryDeliveryOutcome(histRaw);
      const origenFechas = options.historialOnly
        ? buildClaroOrigenFechasMaster(origenHistorial, stageDates, deliveryOutcome || undefined)
        : buildClaroOrigenFechas(origenHistorial, stageDates);

      const homologated = homologation.homologateRow(row, {
        historialDates: histRaw,
        origenFechas,
        historialOnly: options.historialOnly,
      });

      const validationLog = validation.validateRow(homologated);

      if (validationLog.issues.length > 0) {
        logs.push(validationLog);
      }

      report.push(homologated);
    }

    return { report, logs };
  }
}
