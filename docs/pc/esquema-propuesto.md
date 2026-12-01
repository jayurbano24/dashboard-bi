# EMVP PC — esquema lógico propuesto

**Propuesto.** No está aplicado. No crea tablas. Reutiliza lo ya verificado y solo nombra entidades nuevas donde el repositorio no tiene equivalente.

Prefijo sugerido si se permanece en el Postgres actual: `pc_`. Esquemas separados de Postgres quedan **Pendientes** hasta confirmar el proyecto Supabase.

## Reutilizar, no copiar

| Necesidad | Entidad existente | Límite |
| --- | --- | --- |
| Identidad | `auth.users`, `user_profiles`, `user_roles`, `role_area_access` | Faltan perfiles de consulta, edición y aprobación de catálogos. |
| País | `tenant_id` GT/CR en movimientos y webhooks | No modela un tenant del EMVP. |
| Serial de bodega BSD | `separacion_sap_bsd_equipos.normalized_serial` | Único global en esa tabla; es inventario de separación, no el activo PC. |
| IMEI de ingreso | `despacho_sap_equipos.imei_fisico` | Texto de marca/modelo, RLS abierto en la migración, sin historial de custodia. |
| Marca y modelo de escaneo | `separacion_sap_marcas`, `separacion_sap_modelos` | Sin vigencia, atributos tipados ni desactivación. |
| Salida de servicio | `despacho_conduces`, `despacho_conduce_rows` | No es un pedido de venta ni una factura. |

## Entidades nuevas, solo si se aprueba el módulo

No se crean por anticipado. El orden, si más adelante hay autorización, es catálogo maestro de solo lectura controlada, después árbol de transacciones, y al final el adaptador contable.

### Catálogo

- `pc_master_catalog`: `id`, ámbito país, `catalog_type`, `code`, `name`, `description`, `status` (`active` \| `inactive`), `version`, `valid_from`, `valid_to`. Único `(ámbito, catalog_type, code)`.
- `pc_master_attribute`: `catalog_id`, `attribute_key`, `value_type`, `required`, `allowed_values`.
- `pc_master_change_audit`: `catalog_id`, `actor_id`, `action`, `before_snapshot`, `after_snapshot`, `reason`, `occurred_at`, `approval_id`. Append-only.
- Tipos iniciales de `catalog_type`: marca, modelo, disco, memoria, recc, costo, impuesto, estado, bodega, accesorio, causa, unidad, moneda.
- RECC `C` y `F` nacen inactivos hasta tener checklist aprobado. `YC` nace inactivo y sin significado.

### Árbol de transacciones

- `pc_business_transaction`: `id`, ámbito, `type`, `status`, `actor_id`, `idempotency_key`, `request_hash`, `created_at`, `completed_at`, `correlation_id`. Único `(ámbito, actor, use_case, idempotency_key)`.
- `pc_transaction_step`: `transaction_id`, `parent_step_id`, `step_type`, `status`, `started_at`, `ended_at`, `retry_count`, `safe_error_code`.
- `pc_audit_event`: `transaction_id`, `step_id`, `actor_id`, `action`, `resource_type`, `resource_id`, `outcome`, `occurred_at`, `metadata` allowlist. Sin secretos ni seriales completos si la política de minimización lo restringe.
- `pc_outbox_event`: `transaction_id`, `event_type`, `payload_ref`, `status`, `attempts`, `next_attempt_at`. Se inserta en el mismo commit local. La entrega a contabilidad ocurre después.
- `pc_transaction_snapshot`: `transaction_id`, `catalog_id`, `catalog_version`, `applied_values` (descripción, costo, moneda, impuesto).

Misma clave y mismo `request_hash`: se devuelve la transacción existente. Misma clave y hash distinto: conflicto, sin segunda fila de negocio.

## Lo que no se modela todavía

Factura, línea de impuesto, secuencia fiscal y nota de crédito. Dependen de la librería contable, que no está en el repositorio. Hasta entonces el adaptador `infrastructure/accounting` no tiene contrato real y no debe inventar numeración.

## Flujo que el código actual sí permite describir

Recepción de serie BSD o IMEI de ingreso → caja de Separación SAP o conduce de Despacho. No hay reserva de venta, confirmación comercial ni factura. Ese hueco es el mapa real; no se inventa un flujo ventas→factura encima de Orderry.
