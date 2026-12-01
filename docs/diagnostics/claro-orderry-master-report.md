# Claro Mensual confiable — diagnóstico y diseño (Orderry + bitácora de estados)

**Fecha:** 2026-11-30  
**Estado:** implementación inicial en repo (sin despliegue productivo)  
**Zona horaria operativa:** America/Guatemala (filtros de fecha en UI son `YYYY-MM-DD` sin conversión TZ explícita en SQL)

---

## 1. Flujo actual del Claro Mensual

```text
UI Despacho (Motor de Reporte)
  loadReport() → GET /api/despacho/report?template=PLANTILLA_CLARO_MENSUAL&startDate&endDate&region&…
    → getDespachoReportRows()  [tabla despacho_conduce_rows, filtro columna fecha = conduce]
    → deduplicateReportRowsByOrder()
    → filtro tipoIngreso|operador ∈ { OPERADOR, DISTRIBUIDOR-CLARO }
    → enrichReportRowsFromOrderry() (enriquecimiento; no excluye filas)
    → getHistorialEstadoFechasPorOrdenes() + getHistorialOrigenByOrders()
    → GenerateClaroReportUseCase.execute()
    → filtro región GAM / NO GAM si aplica
    → ExcelExporter
```

**Evidencia:** `src/app/despacho/page.tsx` (loadReport), `src/app/api/despacho/report/route.ts` (bloque `PLANTILLA_CLARO_MENSUAL`), `src/lib/supabase-store.ts` (`getDespachoReportRows`), `src/modules/report-engine/application/GenerateClaroReportUseCase.ts`.

### Problemas confirmados

| Problema | Evidencia |
|----------|-----------|
| **Fuente principal = conduce**, no universo Orderry | Solo órdenes con fila en `despacho_conduce_rows` |
| **Filtro de fechas = fecha de conduce** | `.gte('fecha')` / `.lte('fecha')`, no `created_at` |
| **Límite efectivo ~1000 filas** | `.limit(3000)` pero PostgREST devuelve 1000 por página sin paginación en `getDespachoReportRows` |
| **Estado actual ≠ historial de transiciones** | Fechas Claro dependen de `order_status_history` / `historial_movimientos`; sin eventos → columnas vacías o backfill sintético |
| **API Orderry sin timeline REST** | `GET /v2/orders/{id}/history` → 404 (`docs/diagnostics/FASE1-orderry-history-audit.md`) |

---

## 2. Integraciones Orderry existentes

| Componente | Función |
|------------|---------|
| `POST /api/webhooks` | `Order.Status.Changed` → `orderry_webhooks` (payload crudo) + `historial_movimientos` + `order_status_history` |
| Esquema Zod webhook | `src/schemas/orderry.ts` — incluye `id`, `created_at` (evento), `metadata.old/new`, `metadata.order`, `employee` |
| `order_status_history` | Bitácora append-only con unique `(order_id, status_id, changed_at)` + `source_event_id` |
| `scripts/migrations/2026-order-status-history.sql` + `2026-order-status-timelapse.sql` | Tabla, vistas timelapse |
| `integrations/orderry-history/` | Scraper / discover timeline (UI), persiste eventos reales |
| `syncOrderryOrdersIncremental` | Orderry → **actualiza** `despacho_conduce_rows` (no sustituye modelo maestro) |
| `GET /api/cron/sync-orderry-orders` | Cron incremental |
| Mapeo columnas Claro ↔ estados | `historial-status-columns.ts`, `claro-date-sources.ts` |

### Payload webhook “Estado cambiado” (confirmado en código, no inventado)

- **`created_at`:** timestamp del evento en el payload del webhook (usado hoy como `changed_at`).
- **`metadata.old.id` / `metadata.new.id`:** IDs de estado (nombres vía catálogo `orderry_statuses`).
- **`employee.full_name`:** usuario, opcional.
- **`id`:** ID del evento webhook (usado en `source_event_id` cuando existe).
- **No hay** campo documentado en el schema para “hora exacta del cambio en servidor Orderry” distinto de `created_at`.

### Registro de actividad Orderry

- Timeline **no** expuesto en API pública v2 (404 history/events).
- Recuperación histórica: **solo** vía scraper Playwright / API interna descubierta (`discover-orderry-history.ts`), no export masivo oficial.
- Imports históricos deben marcarse `source=orderry_timeline_scraper` (o similar), `date_trust=ordery_event` solo si el parser aporta timestamp fiable.

---

## 3. Diseño objetivo (implementado en repo)

### 3.1 Fuente maestra: `ordery_orders`

Snapshot sincronizado desde Orderry API (`GET /v2/orders` / `GET /v2/orders/{id}`):

- PK: `order_id` (interno Orderry, texto)
- `order_number` (TCGT-…)
- Campos Claro: cliente, `tipo_ingreso`, `canal_ingreso`, IMEI/serie, marca/modelo, estado actual, fechas snapshot (`created_at`, `modified_at`, …)
- `snapshot_json` para auditoría

**No reemplaza** `despacho_conduce_rows` (solo conciliación).

### 3.2 Bitácora: extensión de `order_status_history`

Se **extiende** la tabla existente (no duplicar como `ordery_order_status_history` salvo alias conceptual):

- `order_name`, `old_status_id`, `old_status_name`, `received_at`, `changed_by`, `raw_payload`, `date_trust`
- Append-only; idempotencia: `source_event_id` + unique existente
- `date_trust`: `ordery_webhook` | `reception_fallback` | `scraper` | `reconciliation_snapshot` | `unavailable`

### 3.3 Webhook

1. Insertar en `orderry_webhooks` (ya existe).  
2. Insertar transición en `order_status_history` con payload y `date_trust`.  
3. Si falta catálogo de estados, sync (`sync-orderry-statuses`).

### 3.4 Reconciliación periódica

- Cron `reconcile-orderry-status`: órdenes con `modified_at` reciente; si el `status_id` actual **≠** último evento en bitácora, inserta **un solo** evento del estado actual (`reconciliation_snapshot`), sin inventar intermedios.

### 3.5 Mapeo estados → etapas Claro

SSOT: `historial-status-columns.ts` + `claro-date-sources.ts` + nuevo `claro-stage-mapping.ts` (etapas del reporte y labels usados para **filtro por movimiento**).

### 3.6 Dos vistas de reporte

| Vista | Endpoint / parámetro |
|-------|---------------------|
| **Claro Mensual consolidado** | `GET /api/despacho/report?template=PLANTILLA_CLARO_MENSUAL&source=ordery_master` |
| **Detalle de movimientos** | `GET /api/despacho/claro/movements?startDate&endDate&orderId?` |
| **Conciliación con despacho** | `GET /api/despacho/claro/reconciliation?startDate&endDate` |
| **Estados no mapeados (QA)** | `GET /api/despacho/claro/unmapped-statuses?startDate&endDate` |

Estados obligatorios con columna propia (sin equivalencias inventadas): `ENTREGADO-NOTA DE CREDITO`, `ENTREGADO -- CAMBIO EN AGENCIA`, `BODEGA N.C. DISTRIBUIDOR CLARO` → ver `claro-stage-mapping.ts` y semilla `claro_report_stage_map`.

Filtro de período en master: día calendario **America/Guatemala** sobre la fecha del movimiento (`guatemalaDayInRange`). Eventos con `date_trust=reception_fallback` o `reconciliation_snapshot` **no** alimentan columnas del reporte master.

**Legacy:** sin `source=ordery_master` se mantiene el flujo conduce (comportamiento anterior).

**Filtro de inclusión (master):** órdenes Claro (`OPERADOR` / `DISTRIBUIDOR-CLARO`) donde **alguna fecha de etapa Claro** (derivada de bitácora) cae en `[startDate, endDate]`. Etapas sin evento → columna vacía + metadato `_missingStages`.

**No usar** fecha de conduce ni `created_at` de la OS como sustituto de etapa faltante.

### 3.7 Conciliación (informativa)

Alertas: sin conduce, conduce sin orden, IMEI distinto, múltiples conduces, canal distinto. **No excluye** órdenes del reporte master.

### 3.8 Paginación

`fetchDespachoConduceRowsAll()` pagina en lotes de 1000 hasta agotar; meta incluye `totalFetched` y `truncated: false`.

---

## 4. Histórico anterior

| Fuente | Tratamiento |
|--------|-------------|
| Webhooks previos en `historial_movimientos` / `order_status_history` | Migración 2026 ya copió legado |
| Antes del corte de webhook | `date_trust=unavailable` o vacío; no rellenar etapas con `created_at` |
| Scraper sept 2026 | `source=orderry_timeline_scraper`, documentado en `integrations/orderry-history/` |

**Fecha de inicio recomendada (captura fiable):** activación de webhook `Order.Status.Changed` en producción Orderry (anotar en ops al habilitar).

---

## 5. Habilitación (pendiente ops, sin prod)

1. Aplicar `scripts/migrations/2026-claro-orderry-master.sql` en Supabase (staging).  
2. Configurar webhook Orderry → `/api/webhooks`.  
3. Cron: `POST /api/cron/sync-orderry-orders-master`, `POST /api/cron/reconcile-orderry-status` (con `CRON_SECRET`).  
4. Carga inicial: ejecutar sync master + opcional import timeline.  
5. Probar reporte: `source=ordery_master` con mismo rango que legacy y comparar conteos.  
6. Cutover: cambiar UI a `source=ordery_master` cuando negocio apruebe.

---

## 6. Archivos tocados (resumen)

Ver commit; núcleo:

- `scripts/migrations/2026-claro-orderry-master.sql`
- `src/lib/ordery/sync-orderry-orders-master.ts`
- `src/lib/ordery/reconcile-orderry-status.ts`
- `src/lib/supabase-store.ts` (paginación conduce, historial enriquecido)
- `src/modules/report-engine/claro-orderry/*`
- `src/app/api/despacho/report/route.ts` (rama `ordery_master`)
- `src/app/api/despacho/claro/movements/route.ts`
- `src/app/api/despacho/claro/reconciliation/route.ts`
- `src/app/api/cron/sync-orderry-orders-master/route.ts`
- `src/app/api/cron/reconcile-orderry-status/route.ts`
- `src/app/api/webhooks/route.ts`