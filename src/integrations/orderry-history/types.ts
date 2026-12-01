/** Evento normalizado listo para persistir en order_status_history (sin inferencias). */
export type OrderryTimelineEvent = {
  order_id: string;
  order_number?: string | null;
  status_id: number;
  status_name: string;
  old_status_id?: number | null;
  old_status_name?: string | null;
  event_at: string;
  source: 'orderry_internal_api' | 'orderry_timeline_scraper';
  source_event_id: string;
  changed_by?: string | null;
  date_trust: 'scraper' | 'ordery_webhook' | 'reception_fallback' | 'reconciliation_snapshot' | 'unavailable';
  /** Evidencia original (sin tokens). */
  raw_payload?: Record<string, unknown>;
  /** @deprecated usar raw_payload */
  raw_meta?: Record<string, unknown>;
};

export type OrderryTimelineFetchResult = {
  order_id: string;
  order_number: string;
  events: OrderryTimelineEvent[];
  fetch_method: 'internal_api' | 'dom_scraper' | 'none';
  warnings: string[];
};
