# EMVP PC — amenazas

Modelo inicial para el centro de activos, bodegas, ventas y garantías. Cada ítem está **Propuesto** salvo donde se cita evidencia del repositorio. No es una auditoría ISO ni un pentest.

## Activos a proteger

- Seriales, custodia y estado de equipos.
- Catálogos de costo, IVA y clasificación RECC.
- Facturas comerciales y su numeración, cuando exista la librería.
- Sesión de usuario, roles y el registro de auditoría.
- Secretos de Supabase, Orderry y de un futuro proveedor de IA.

## Amenazas

| ID | Amenaza | Qué la hace plausible hoy | Control pedido por la spec | Estado |
| --- | --- | --- | --- | --- |
| T1 | Lectura o escritura amplia de seriales por una política RLS abierta. | La migración `2026-despacho-sap-equipos.sql` define `USING (true)`. | Denegar por defecto; permisos por rol y recurso en servidor y en Postgres. | Pendiente de validación en la base viva |
| T2 | Doble venta o doble factura por reintento. | No hay idempotencia ni outbox. La unicidad actual cubre IMEI y conduce, no una venta. | `idempotency_key` + hash; outbox después del commit; consumidor idempotente. | Propuesto |
| T3 | Reescritura de una factura o de un costo histórico. | No hay factura. Los catálogos actuales no guardan vigencia ni instantánea. | Desactivar en lugar de borrar; `transaction_snapshot`; nota de crédito para lo emitido. | Propuesto |
| T4 | Catálogo envenenado (HTML, fórmula de hoja de cálculo, código duplicado). | Marca y modelo de Separación SAP son texto. La spec pide importación CSV. | Texto no confiable, unicidad, vista previa de CSV y rechazo de filas. | Propuesto |
| T5 | Edición concurrente que pisa un costo o una tasa de IVA. | No hay columna de versión en los catálogos existentes. | `version` y conflicto si la versión no coincide. | Propuesto |
| T6 | Un modelo de IA escribe inventario, ventas o facturas. | No hay servicio de IA de producto. Python actual son scripts con acceso a datos si alguien les pasa credenciales. | Proceso aislado, solo lectura, salida validada y aprobación humana. | Propuesto |
| T7 | Filtración por logs o por documentos enviados a un modelo. | Rutas API registran errores. No hay política de minimización ni lista de proveedores de IA. | Allowlist de metadata; prohibido token, secreto y payload sensible completo. | Pendiente de política |
| T8 | Usuario de Despacho o Separación SAP entra al EMVP de costos e impuestos solo porque ve el botón PC. | `middleware.ts` autoriza `/pc` también por las áreas Separación SAP y Despacho. | Perfiles separados: consulta, edición y aprobación. | Verificado como hueco del cascarón actual |
| T9 | Dependencia vulnerable sin parche ni rollback. | `package-lock.json` existe; no hay SBOM ni runbook de parches. | Inventario, severidad, prueba aislada, aprobación y rollback. | Pendiente |
| T10 | Afirmar “cumplimos ISO 27001” a partir de esta spec. | La spec lo prohíbe. No hay alcance certificado ni auditoría. | Matriz con responsable, evidencia y estado. Ver `matriz-iso.md`. | Verificado como prohibición |

## Abuso que el diseño debe rechazar

Misma clave de idempotencia con otro payload: conflicto, sin crear una segunda venta. Serial ya reservado: la transacción de base falla por unicidad y la API responde sin detalle interno. Catálogo referenciado: desactivar, no borrar. Factura emitida: no hay update silencioso; solo el flujo de reversión de la librería, cuando esa librería exista.
