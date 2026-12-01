import * as XLSX from 'xlsx';
import { ClaroReportRow } from '../shared/types';
import { ReportTemplateEngine } from '../domain/ReportTemplateEngine';

const CLARO_DATE_COLUMN_PREFIX = /^Fecha /;

function forceTextCells(worksheet: XLSX.WorkSheet, columns: string[]): void {
  const range = XLSX.utils.decode_range(worksheet['!ref'] ?? 'A1');
  const colIndex = new Map(columns.map((c, i) => [c, i]));
  const dateColIndexes = new Set<number>();
  for (const col of columns) {
    if (CLARO_DATE_COLUMN_PREFIX.test(col)) {
      const idx = colIndex.get(col);
      if (idx != null) dateColIndexes.add(idx);
    }
  }
  if (dateColIndexes.size === 0) return;

  for (let r = range.s.r + 1; r <= range.e.r; r += 1) {
    for (const c of dateColIndexes) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = worksheet[addr];
      if (!cell || cell.v === undefined || cell.v === '') continue;
      cell.t = 's';
      cell.v = String(cell.v);
      cell.w = String(cell.v);
    }
  }
}

export class ExcelExporter {
  public exportRowsToBuffer<T extends Record<string, unknown>>(
    rows: T[],
    columns: string[],
    sheetName = 'ORIGINAL',
  ): Buffer {
    const data = rows.map((row) => {
      const orderedRow: Record<string, unknown> = {};
      for (const col of columns) {
        orderedRow[col] = row[col] ?? '';
      }
      return orderedRow;
    });

    const worksheet = XLSX.utils.json_to_sheet(data, { header: columns });
    forceTextCells(worksheet, columns);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
    return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  }

  public exportToBuffer(rows: ClaroReportRow[]): Buffer {
    const columns = ReportTemplateEngine.getColumns();
    
    // Mapear los datos garantizando el orden estricto de columnas de la plantilla
    const data = rows.map(row => {
      const orderedRow: any = {};
      for (const col of columns) {
        orderedRow[col] = row[col];
      }
      return orderedRow;
    });

    const columnsList = columns as string[];
    const worksheet = XLSX.utils.json_to_sheet(data, { header: columnsList });
    forceTextCells(worksheet, columnsList);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'ORIGINAL');
    return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  }

  public exportToCsvString(rows: ClaroReportRow[]): string {
    const columns = ReportTemplateEngine.getColumns();
    
    const data = rows.map(row => {
      const orderedRow: any = {};
      for (const col of columns) {
        orderedRow[col] = row[col];
      }
      return orderedRow;
    });

    const worksheet = XLSX.utils.json_to_sheet(data, { header: columns as string[] });
    // \ufeff para BOM (UTF-8) en excel csv
    return '\ufeff' + XLSX.utils.sheet_to_csv(worksheet);
  }
}
