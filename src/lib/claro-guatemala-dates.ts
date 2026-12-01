/** Límites de día calendario para reportes Claro (America/Guatemala). */
const GT_TZ = 'America/Guatemala';

/** YYYY-MM-DD del instante en zona Guatemala. */
export function toGuatemalaCalendarDay(iso: string | null | undefined): string {
  if (!iso?.trim()) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: GT_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** Inclusión en rango [startDate, endDate] (inclusive), fechas YYYY-MM-DD en calendario GT. */
export function guatemalaDayInRange(
  iso: string,
  start?: string,
  end?: string,
): boolean {
  const day = toGuatemalaCalendarDay(iso);
  if (!day) return false;
  if (start && day < start) return false;
  if (end && day > end) return false;
  return true;
}

/** Fin de día local GT en UTC ISO (para consultas PostgREST por changed_at). */
export function guatemalaEndOfDayUtcIso(endDateYmd: string): string {
  // 23:59:59 en Guatemala ≈ offset UTC-6 (sin DST)
  return `${endDateYmd}T23:59:59.999-06:00`;
}

/** Mes calendario actual en GT: día 1 → hoy (predeterminado explícito del Claro maestro). */
export function defaultClaroMonthlyReportRange(refDate = new Date()): { startDate: string; endDate: string } {
  const endDate =
    toGuatemalaCalendarDay(refDate.toISOString()) || toGuatemalaCalendarDay(new Date().toISOString());
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: GT_TZ,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(refDate);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const startDate = `${year}-${month}-01`;
  return { startDate, endDate };
}

/** Formato estable del Excel Claro: YYYY-MM-DD HH:mm en America/Guatemala (no depende del TZ del servidor). */
export function formatClaroReportDateTime(iso: string | null | undefined): string {
  if (!iso?.trim()) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).trim();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: GT_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${pick('year')}-${pick('month')}-${pick('day')} ${pick('hour')}:${pick('minute')}`;
}

export function resolveClaroMasterReportDateRange(
  startDate?: string,
  endDate?: string,
): { startDate: string; endDate: string; defaulted: boolean } {
  const s = startDate?.trim();
  const e = endDate?.trim();
  if (s && e) return { startDate: s, endDate: e, defaulted: false };
  const fallback = defaultClaroMonthlyReportRange();
  return {
    startDate: s || fallback.startDate,
    endDate: e || fallback.endDate,
    defaulted: !(s && e),
  };
}