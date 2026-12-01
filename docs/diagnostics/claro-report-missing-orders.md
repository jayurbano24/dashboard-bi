# Órdenes que no aparecen en el reporte Claro Mensual (Motor de Reporte)

## Qué es el “Motor de Claro”

En **Despacho → Motor de Reporte**, la plantilla **Claro Mensual (Plantilla)** llama a:

`GET /api/despacho/report?template=PLANTILLA_CLARO_MENSUAL&startDate=&endDate=&region=`

El Excel/listado **no** es “todas las OS de Orderry en el mes”; es un subconjunto definido por reglas fijas abajo.

## Embudo de inclusión

```text
despacho_conduce_rows (Supabase)
  → filtro fecha conduce (startDate / endDate)
  → máx. 3000 filas por consulta
  → deduplicar por orderId / orderName (queda la fila con fecha conduce más reciente)
  → tipoIngreso u operador ∈ { OPERADOR, DISTRIBUIDOR-CLARO }
  → motor de homologación (fechas historial + Orderry)
  → opcional: región GAM | NO GAM (si no es “TODOS”)
```

## Razones más frecuentes de “no aparece”

| # | Razón | Qué revisar |
|---|--------|-------------|
| 1 | **Fecha de conduce fuera del rango** | El filtro usa columna `fecha` del conduce, **no** `created_at` de la OS. Una orden creada en noviembre pero despachada/conduce en octubre no entra si el rango es solo noviembre. |
| 2 | **Canal no Claro operador** | Solo `OPERADOR` y `DISTRIBUIDOR-CLARO`. Retail, PRONET, cliente final, etc. se excluyen aunque digan Claro en otro campo. |
| 3 | **Sin fila en `despacho_conduce_rows`** | La OS existe en Orderry pero nunca entró al flujo pistoleo/sync de despacho. |
| 4 | **Tope de 3000 filas** | Con muchos conduces en el rango, la API puede truncar; órdenes “viejas” en el mismo rango quedan fuera. |
| 5 | **Filtro GAM / NO GAM** | Si en UI eligió GAM o NO GAM, la otra mitad desaparece del export. |
| 6 | **Huecos en numeración TCGT-54xxxx** | No cada número secuencial es Claro operador; saltos en la lista exportada no implican bug. |

## Cómo correr el análisis

1. Guarde la columna del Excel con las TCGT en un `.txt` (una por línea) o anote las OS que **esperaba** y no salieron.

2. Use el mismo **Desde / Hasta** y **Región** que en el motor:

```bash
npx tsx scripts/analyze-claro-report-coverage.ts --start 2026-11-01 --end 2026-11-30 --region TODOS
```

3. Diagnostique órdenes concretas (recomendado con Orderry):

```bash
npx tsx scripts/analyze-claro-report-coverage.ts --start 2026-11-01 --end 2026-11-30 --orders TCGT-544867,TCGT-545128 --orderry
```

4. Compare un export completo contra lo que el motor generaría hoy:

```bash
npx tsx scripts/analyze-claro-report-coverage.ts --start 2026-11-01 --end 2026-11-30 --file mi-export.txt --expect-all-in-report
```

Requisitos: `.env.local` con `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`; opcional `ORDERRY_API_KEY` para `--orderry`.

## Una sola orden

```bash
npx tsx scripts/lookup-orderry-order.ts TCGT-548123
```

## Próximos pasos de producto (si el análisis lo confirma)

- Ampliar `limit(3000)` con paginación en `getDespachoReportRows`.
- Modo reporte por **fecha creación OS** además de fecha conduce (flag explícito).
- Vista “auditoría”: OS Claro en Orderry en rango − OS en reporte = faltantes con motivo.