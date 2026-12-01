# PC — centro de control de activos

Contexto del EMVP de arquitectura y seguridad para activos, bodegas, ventas y garantías de TECHCORPS. El lenguaje de abajo es el del módulo PC. No redefine Orden de servicio ni Despacho del dashboard actual.

## Language

**Activo**:
Un equipo identificado, con marca, modelo y serial, cuya custodia y estado se controlan.
_Avoid_: orden, unidad del taller, orden Orderry

**Serial**:
El identificador físico normalizado de un activo. En el aplicativo actual el equivalente operativo más cercano es el IMEI o la serie BSD, no un serial de PC todavía modelado.
_Avoid_: IMEI como sinónimo universal, número de orden

**Catálogo maestro**:
Dato de referencia vigente (marca, modelo, impuesto, bodega, estado) que la operación consulta. Un registro usado se desactiva; no se borra.
_Avoid_: texto libre, lista desplegable sin dueño

**Instantánea de transacción**:
Copia de descripción, costo, moneda e impuesto aplicados en el momento de una venta o factura emitida. Los cambios posteriores del catálogo no la reescriben.
_Avoid_: recalcular documentos históricos

**Transacción de negocio**:
La unidad auditable de un proceso (recepción, traslado, venta, factura o borrado seguro), con actor, estado y clave de idempotencia.
_Avoid_: transacción de base de datos, request HTTP

**País operativo**:
GT o CR, el ámbito que hoy usa el dashboard para órdenes y movimientos de técnicos. No es un tenant SaaS del EMVP.
_Avoid_: tenant, sede como sinónimo de país

**Factura comercial**:
Documento de venta emitido por la librería contable aprobada, con número externo y vínculo a los activos despachados. En este repositorio esa librería no está identificada.
_Avoid_: conduce, ingreso SAP, orden de reparación

**RECC**:
Clasificación controlada del activo, con criterios y checklist. C es cosmética y F es funcionalidad. YC no tiene definición aprobada y permanece inactivo.
_Avoid_: grado libre, condición en texto

**Separación SAP**:
Módulo existente de cajas y captura de series contra un inventario BSD cargado por archivo. No es el libro contable ni el EMVP de PC.
_Avoid_: SAP FI, facturación
