# Backfill histórico Claro → `order_status_history`

## Objetivo

Recuperar **fechas reales** del event log de Orderry (`/app/event-log/get-object-events`) y persistirlas en `order_status_history` con `date_trust=scraper`, sin usar `modified_at` ni la fecha actual como hora del movimiento.

## Candidatos (no solo `modified_at`)

Referencias crudas desde:

1. Órdenes Claro en `ordery_orders`.
2. Todos los `order_id` con conduce en el rango (fecha conduce).
3. `orden_id` con `historial_movimientos` en el rango.

Clasificación con SSOT `ordery_orders.tipo_ingreso`:

| Bucket | Regla |
|--------|--------|
| **incluidos** | OPERADOR; DISTRIBUIDOR CLARO (`DISTRIBUIDOR CLARO` o `DISTRIBUIDOR-CLARO`) |
| **excluidos_por_canal** | RETEILER, RETAILER, CLIENTE FINAL, DISTRIBUIDOR, etc. |
| **requiere_revision** | Sin fila en master, tipo vacío o canal no reconocido |

Solo **incluidos** entran al scraper. Órdenes en `sync_state.completed` no se reconsultan.

Dry-run (`sin --apply`) imprime incluidos / excluidos / requiere_revision y una muestra de cola, **sin** llamar Orderry. `--candidates-only` hace lo mismo; añada `--candidates-full` para volcar los tres arrays completos.

## Requisitos

- `ORDERRY_PLAYWRIGHT_STORAGE` — `storageState` tras login en Orderry (mismo flujo que captura en reporte legacy).
- `ORDERRY_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.

## Comandos

```bash
# Dry-run (solo métricas, sin escritura)
npx tsx scripts/backfill-claro-orderry-timeline.ts --dry-run --start 2026-10-26 --end 2026-11-30

# Aplicar (idempotente; estado en sync_state clave claro_timeline_backfill_v1)
npx tsx scripts/backfill-claro-orderry-timeline.ts --apply --limit 100 --delay-ms 400 --concurrency 3

# Tras apply, validar reporte Claro master
npx tsx scripts/backfill-claro-orderry-timeline.ts --apply --limit 50 --validate
```

## RLS (staging)

Ejecutar `scripts/migrations/2026-claro-orderry-rls.sql` en Supabase **staging** antes de uso compartido con usuarios autenticados.