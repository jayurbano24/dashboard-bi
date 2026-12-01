import { NextResponse } from 'next/server';
import {
  deduplicateReportRowsByOrder,
  getDespachoReportRows,
  getHistorialEstadoFechasPorOrdenes,
  getHistorialOrigenByOrders,
} from '@/lib/supabase-store';
import { ReportingEngine } from '@/lib/reporting-engine';
import { GenerateClaroReportUseCase } from '@/modules/report-engine/application/GenerateClaroReportUseCase';
import { GenerateHistorialMovimientosUseCase } from '@/modules/report-engine/application/GenerateHistorialMovimientosUseCase';
import { HistorialMovimientosTemplateEngine } from '@/modules/report-engine/domain/HistorialMovimientosTemplateEngine';
import { ExcelExporter } from '@/modules/report-engine/infrastructure/ExcelExporter';
import { REPORT_TEMPLATE_HISTORIAL_MOVIMIENTOS } from '@/modules/report-engine/shared/historial-config';
import {
  fetchPronetOrdersFromOrderry,
  mergePronetReportRows,
} from '@/lib/orderry/fetch-pronet-orders';
import { enrichReportRowsFromOrderry } from '@/lib/orderry-order-snapshot';
import { captureMissingOrderryTimelines } from '@/integrations/orderry-history/capture-missing-timelines';
import { GenerateServitotalReportUseCase } from '@/modules/report-engine/application/GenerateServitotalReportUseCase';
import { ServitotalTemplateEngine } from '@/modules/report-engine/domain/ServitotalTemplateEngine';
import { GeneratePronetReportUseCase } from '@/modules/report-engine/application/GeneratePronetReportUseCase';
import { PronetTemplateEngine } from '@/modules/report-engine/domain/PronetTemplateEngine';
import {
  getPronetMarkers,
  isPronetOrder,
  REPORT_TEMPLATE_PRONET,
} from '@/modules/report-engine/shared/pronet-config';
import { isClaroEntryChannel } from '@/modules/report-engine/shared/claro-stage-mapping';
import {
  isServitotalClient,
  REPORT_TEMPLATE_SERVITOTAL,
} from '@/modules/report-engine/shared/servitotal-config';
import { resolveClaroMasterReportDateRange } from '@/lib/claro-guatemala-dates';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const maxDuration = 300;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get('startDate') || undefined;
    const endDate = searchParams.get('endDate') || undefined;
    const searchTerm = searchParams.get('searchTerm') || undefined;
    const dealer = searchParams.get('dealer') || undefined;
    const courrier = searchParams.get('courrier') || undefined;
    const marca = searchParams.get('marca') || undefined;
    const modelo = searchParams.get('modelo') || undefined;
    const doa = searchParams.get('doa') || undefined;

    const template = searchParams.get('template') || undefined;
    const region = (searchParams.get('region') || 'TODOS') as 'TODOS' | 'GAM' | 'NO GAM';
    const formatParam = searchParams.get('format') || 'json';
    const dataSource = searchParams.get('source') || 'conduce';

    const isPartnerTemplate =
      template === REPORT_TEMPLATE_PRONET || template === REPORT_TEMPLATE_SERVITOTAL;

  if (template === 'PLANTILLA_CLARO_MENSUAL' && dataSource === 'ordery_master') {
    const routeStarted = Date.now();
    const appliedRange = resolveClaroMasterReportDateRange(startDate, endDate);
    const generateStarted = Date.now();

    try {
      const { generateClaroReportFromOrderryMaster } = await import(
        '@/modules/report-engine/claro-orderry/generate-claro-from-orderry-master'
      );
      const { report, logs, meta } = await generateClaroReportFromOrderryMaster({
        startDate: appliedRange.startDate,
        endDate: appliedRange.endDate,
        region,
      });

      const generateMs = Date.now() - generateStarted;
      const routeMs = Date.now() - routeStarted;
      console.info('[api/despacho/report] claro_ordery_master ok', {
        generateMs,
        routeMs,
        startDate: appliedRange.startDate,
        endDate: appliedRange.endDate,
        rangeDefaulted: appliedRange.defaulted,
        inReport: meta.inReport,
        claroOrders: meta.claroOrders,
        ordersWithRelevantMovementInRange: meta.ordersWithRelevantMovementInRange,
      });

      if (formatParam === 'csv' || formatParam === 'xlsx') {
        const exporter = new ExcelExporter();
        const buffer = exporter.exportToBuffer(report);
        return new Response(buffer as any, {
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="Reporte_CLARO_MENSUAL_ORDERY_${new Date().toISOString().slice(0, 10)}.xlsx"`,
            'X-Claro-Applied-Start': appliedRange.startDate,
            'X-Claro-Applied-End': appliedRange.endDate,
          },
        });
      }

      return NextResponse.json({
        ok: true,
        count: report.length,
        rows: report,
        logs,
        meta: {
          ...meta,
          appliedDateRange: {
            startDate: appliedRange.startDate,
            endDate: appliedRange.endDate,
            defaulted: appliedRange.defaulted,
          },
        },
        hint:
          meta.ordersScanned === 0
            ? 'Tabla orderry_orders vacía. Ejecute POST /api/cron/sync-orderry-orders-master y aplique la migración SQL.'
            : report.length === 0 && meta.claroOrders > 0
              ? `Hay ${meta.claroOrders} órdenes Claro en snapshot; ${meta.ordersWithRelevantMovementInRange ?? 0} con movimiento verificable de etapa en el rango (${meta.ordersWithMovementAllChannelsInRange ?? '—'} incluyendo no-Claro). Amplíe fechas o verifique bitácora/webhook.`
              : appliedRange.defaulted
                ? `Rango aplicado por defecto (mes actual GT): ${appliedRange.startDate} a ${appliedRange.endDate}.`
                : undefined,
      });
    } catch (genErr: unknown) {
      const generateMs = Date.now() - generateStarted;
      const routeMs = Date.now() - routeStarted;
      const message = genErr instanceof Error ? genErr.message : String(genErr);
      console.error('[api/despacho/report] claro_ordery_master error', {
        generateMs,
        routeMs,
        startDate: appliedRange.startDate,
        endDate: appliedRange.endDate,
        errorType: genErr instanceof Error ? genErr.name : 'Error',
        message: message.slice(0, 200),
      });
      throw genErr;
    }
  }

    // Plantillas partner: filtrar por created_at de la orden, no por fecha de conduce.
    const rows = await getDespachoReportRows({
      startDate: isPartnerTemplate ? undefined : startDate,
      endDate: isPartnerTemplate ? undefined : endDate,
      searchTerm,
      dealer,
      courrier,
      marca,
      modelo,
      doa,
    });

    const filterRowsByOrderCreatedAt = <T extends { created_at?: string | null }>(list: T[]): T[] => {
      if (!isPartnerTemplate) return list;
      return list.filter((row) => {
        const day = String(row.created_at ?? '').slice(0, 10);
        if (!day) return true;
        if (startDate && day < startDate) return false;
        if (endDate && day > endDate) return false;
        return true;
      });
    };

    if (template === REPORT_TEMPLATE_HISTORIAL_MOVIMIENTOS) {
      const engine = new ReportingEngine();
      const filteredRows = engine.filterByRegion(rows as any[], region);
      const dedupedRows = deduplicateReportRowsByOrder(filteredRows);

      const orderIds = dedupedRows
        .map((row) => (row.orderId ? String(row.orderId) : ''))
        .filter(Boolean);

      const [historialByOrder, historialOrigenByOrder] = await Promise.all([
        getHistorialEstadoFechasPorOrdenes(orderIds),
        getHistorialOrigenByOrders(orderIds),
      ]);
      const useCase = new GenerateHistorialMovimientosUseCase();
      const finalReport = useCase.execute(dedupedRows as any[], historialByOrder, historialOrigenByOrder);

      if (formatParam === 'csv' || formatParam === 'xlsx') {
        const columns = HistorialMovimientosTemplateEngine.getColumns() as string[];
        const exporter = new ExcelExporter();
        const buffer = exporter.exportRowsToBuffer(finalReport, columns, 'Historial Estados');

        return new Response(buffer as any, {
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="Reporte_HISTORIAL_MOVIMIENTOS_${new Date().toISOString().slice(0, 10)}.xlsx"`,
          },
        });
      }

      return NextResponse.json({
        ok: true,
        count: finalReport.length,
        rows: finalReport,
        dataSource: 'supabase_sync',
      });
    }

    if (template === REPORT_TEMPLATE_SERVITOTAL) {
      const dedupedRows = deduplicateReportRowsByOrder(filterRowsByOrderCreatedAt(rows));
      const servitotalRows = dedupedRows.filter((row) =>
        isServitotalClient(String(row.cliente || '')),
      );

      await enrichReportRowsFromOrderry(servitotalRows as Record<string, unknown>[], {
        maxFetches: 200,
        concurrency: 10,
      });

      const servitotalOrderIds = servitotalRows
        .map((row) => (row.orderId ? String(row.orderId) : ''))
        .filter(Boolean);

      const historialByOrder = await getHistorialEstadoFechasPorOrdenes(servitotalOrderIds);

      const useCase = new GenerateServitotalReportUseCase();
      const finalReport = useCase.execute(
        servitotalRows as Parameters<typeof useCase.execute>[0],
        historialByOrder,
      );

      if (formatParam === 'csv' || formatParam === 'xlsx') {
        const columns = ServitotalTemplateEngine.getColumns() as string[];
        const exporter = new ExcelExporter();
        const buffer = exporter.exportRowsToBuffer(finalReport, columns, 'Servitotal');

        return new Response(buffer as any, {
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="Reporte_SERVITOTAL_${new Date().toISOString().slice(0, 10)}.xlsx"`,
          },
        });
      }

      return NextResponse.json({
        ok: true,
        count: finalReport.length,
        rows: finalReport,
        dataSource: 'supabase_sync',
      });
    }

    if (template === REPORT_TEMPLATE_PRONET) {
      const dedupedRows = deduplicateReportRowsByOrder(filterRowsByOrderCreatedAt(rows));
      const pronetFromSupabase = dedupedRows.filter((row) => isPronetOrder(row));

      // Si Supabase ya tiene órdenes PRONET, no escanear miles de páginas en Orderry.
      const orderryFetch =
        pronetFromSupabase.length > 0
          ? { rows: [], scannedPages: 0, scannedOrders: 0, matchedOrders: 0 }
          : await fetchPronetOrdersFromOrderry({
              startDate,
              endDate,
              maxPages: 20,
              lookbackDays: 365,
            });

      const pronetRows = mergePronetReportRows(
        pronetFromSupabase as Parameters<typeof mergePronetReportRows>[0],
        orderryFetch.rows,
      );

      await enrichReportRowsFromOrderry(pronetRows as Record<string, unknown>[], {
        maxFetches: 80,
        concurrency: 12,
        allWithOrderId: true,
      });

      const useCase = new GeneratePronetReportUseCase();
      const finalReport = useCase.execute(pronetRows as Parameters<typeof useCase.execute>[0]);

      if (formatParam === 'csv' || formatParam === 'xlsx') {
        const columns = PronetTemplateEngine.getColumns() as string[];
        const exporter = new ExcelExporter();
        const buffer = exporter.exportRowsToBuffer(finalReport, columns, 'Pronet');

        return new Response(buffer as any, {
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="Reporte_PRONET_${new Date().toISOString().slice(0, 10)}.xlsx"`,
          },
        });
      }

      return NextResponse.json({
        ok: true,
        count: finalReport.length,
        rows: finalReport,
        dataSource: 'supabase_sync+orderry_list',
        meta: {
          supabaseMatches: pronetFromSupabase.length,
          orderryMatches: orderryFetch.matchedOrders,
          orderryScanned: orderryFetch.scannedOrders,
          orderryPages: orderryFetch.scannedPages,
          markers: getPronetMarkers(),
        },
        hint:
          finalReport.length === 0
            ? `No hay órdenes con CANAL DE INGRESO ${getPronetMarkers().join(' / ')} en Supabase ni en Orderry. Amplíe el rango de fechas o verifique PRONET_REPORT_MARKERS en .env.local.`
            : undefined,
      });
    }

    if (template === 'PLANTILLA_CLARO_MENSUAL') {
      const dedupedRows = deduplicateReportRowsByOrder(rows);
      const claroRows = dedupedRows.filter((row) =>
        isClaroEntryChannel(String(row.tipoIngreso || row.operador || '')),
      );

      const enrichResult = await enrichReportRowsFromOrderry(
        claroRows as Record<string, unknown>[],
        {
          maxFetches: Math.min(claroRows.length, 300),
          concurrency: 12,
          allWithOrderId: true,
          preferOrderry: true,
        },
      );

      const claroOrderIds = claroRows
        .map((row) => (row.orderId ? String(row.orderId) : ''))
        .filter(Boolean);

      const timelineCapture = await captureMissingOrderryTimelines(
        claroRows.map((row) => ({
          orderId: row.orderId ? String(row.orderId) : '',
          orderName: String(row.orderName || ''),
        })),
      );

      const [historialByOrder, historialOrigenByOrder] = await Promise.all([
        getHistorialEstadoFechasPorOrdenes(claroOrderIds),
        getHistorialOrigenByOrders(claroOrderIds),
      ]);

      const useCase = new GenerateClaroReportUseCase();
      const { report, logs } = useCase.execute(
        claroRows as Parameters<typeof useCase.execute>[0],
        historialByOrder,
        historialOrigenByOrder,
      );

      let finalReport = report;
      if (region !== 'TODOS') {
        finalReport = report.filter((r) => r['GAM / NO GAM'] === region);
      }

      if (formatParam === 'csv' || formatParam === 'xlsx') {
        const exporter = new ExcelExporter();
        const buffer = exporter.exportToBuffer(finalReport);
        
        return new Response(buffer as any, {
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="Reporte_CLARO_MENSUAL_${new Date().toISOString().slice(0, 10)}.xlsx"`,
          },
        });
      }

      return NextResponse.json({
        ok: true,
        count: finalReport.length,
        rows: finalReport,
        logs,
        meta: {
          dataSource: 'supabase_sync+orderry_live',
          conduceRowsFetched: rows.length,
          claroCandidates: claroRows.length,
          orderryEnriched: enrichResult.enriched,
          timelineCapture,
        },
        hint: timelineCapture.skippedNoSession
          ? 'Falta la sesión de Orderry. Inicia sesión y vuelve a generar el reporte para guardar el movimiento de las órdenes.'
          : timelineCapture.capturedOrders > 0
            ? `Se guardó el movimiento de ${timelineCapture.capturedOrders} órdenes de operador y distribuidor Claro.`
            : undefined,
      });
    }

    if (template) {
      const engine = new ReportingEngine();
      const processedRows = engine.process(rows as any[], template, region);

      if (formatParam === 'xlsx') {
        const XLSX = require('xlsx');
        const worksheet = XLSX.utils.json_to_sheet(processedRows);
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Reporte');
        const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
        
        return new Response(buffer as any, {
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': `attachment; filename="Reporte_${template}_${new Date().toISOString().slice(0, 10)}.xlsx"`,
          },
        });
      } else if (formatParam === 'csv') {
        const csvContent = jsonToCsv(processedRows);
        return new Response(csvContent, {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': `attachment; filename="Reporte_${template}_${new Date().toISOString().slice(0, 10)}.csv"`,
          },
        });
      }

      return NextResponse.json({ ok: true, count: processedRows.length, rows: processedRows });
    }

    return NextResponse.json({ ok: true, count: rows.length, rows });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
  const errorType = err instanceof Error ? err.name : 'Error';
    console.error('[api/despacho/report] route_error', {
      errorType,
      message: message.slice(0, 200),
    });
    return NextResponse.json(
      { ok: false, error: message || 'Error al generar reporte de despachos.' },
      { status: 500 },
    );
  }
}

function jsonToCsv(jsonArray: Record<string, any>[]): string {
  if (jsonArray.length === 0) return '';
  const headers = Object.keys(jsonArray[0]);
  const csvRows = [headers.join(',')];
  for (const row of jsonArray) {
    const values = headers.map(header => {
      const val = row[header];
      const escaped = String(val !== undefined && val !== null ? val : '').replace(/"/g, '""');
      return `"${escaped}"`;
    });
    csvRows.push(values.join(','));
  }
  return '\ufeff' + csvRows.join('\r\n');
}
