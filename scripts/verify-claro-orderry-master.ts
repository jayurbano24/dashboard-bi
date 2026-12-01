/**
 * Verificación local del pipeline Claro master (sin escribir en producción).
 *
 *   npx tsx scripts/verify-claro-orderry-master.ts --start 2026-11-01 --end 2026-11-30
 */
import { generateClaroReportFromOrderryMaster, listStatusMovements } from '../src/modules/report-engine/claro-orderry/generate-claro-from-orderry-master';
import { CLARO_MANDATORY_ORDERY_STATUS_NAMES, CLARO_MANDATORY_STATUS_COLUMN } from '../src/modules/report-engine/shared/claro-stage-mapping';
import { listClaroUnmappedStatusMovements } from '../src/modules/report-engine/claro-orderry/claro-unmapped-statuses';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  return process.argv[i + 1];
}

async function main() {
  const start = arg('--start');
  const end = arg('--end');

  const { report, meta } = await generateClaroReportFromOrderryMaster({
    startDate: start,
    endDate: end,
    region: 'TODOS',
  });

  const movements = await listStatusMovements({ startDate: start, endDate: end, limit: 500 });
  const unmapped = await listClaroUnmappedStatusMovements({ startDate: start, endDate: end, limit: 100 });

  console.log('--- Claro master meta ---');
  console.log(meta);
  console.log(`Filas reporte: ${report.length}`);
  console.log(`Movimientos listados: ${movements.length}`);
  console.log(`Estados no mapeados (muestra): ${unmapped.rows.length}`);

  for (const statusName of CLARO_MANDATORY_ORDERY_STATUS_NAMES) {
    const col = CLARO_MANDATORY_STATUS_COLUMN[statusName];
    const withDate = report.filter((r) => {
      const origen = String(r['Origen de fechas'] || '');
      return origen.includes(statusName) || origen.includes(col);
    }).length;
    const inMovements = movements.filter((m) => m.new_status.toUpperCase() === statusName.toUpperCase()).length;
    console.log(`Estado ${statusName}: movimientos=${inMovements}, filas con rastro en origen≈${withDate}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});