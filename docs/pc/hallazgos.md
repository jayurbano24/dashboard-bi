# EMVP PC — hallazgos de inspección

Estado de cada afirmación: **Verificado** (hay evidencia en el repositorio), **Propuesto** o **Pendiente de validación**. Nada de esto declara certificación ISO/IEC 27001.

Inspección hecha sobre el código y las migraciones de `dashboard-bi`. No se consultó el proyecto Supabase en vivo ni se ejecutó SQL.

## Stack

| Afirmación | Estado | Evidencia |
| --- | --- | --- |
| El aplicativo es Next.js 15.5, React 19 y TypeScript 5. | Verificado | `package.json`: `next`, `react`, `typescript`. |
| La UI usa Tailwind 3.4, Tremor, Lucide, TanStack Table y Zod. | Verificado | `package.json`. |
| No hay aplicación PHP, Go ni un servidor Python de producto. | Verificado | El árbol de lenguajes de aplicación es TypeScript. Python existe solo en `scripts/` (reportes, importaciones, scrapers). |
| La ruta `/pc` es un cascarón Next.js/TypeScript. | Verificado | `src/app/pc/page.tsx`, `src/app/pc/PcModule.tsx`. Incumple CA-01 si se toma como el EMVP. |
| La exclusión de Next.js/TypeScript aplica solo a este módulo, o a todo el aplicativo. | Pendiente | La spec lo exige confirmar antes de programar. |

## Autenticación y autorización

| Afirmación | Estado | Evidencia |
| --- | --- | --- |
| La sesión es Supabase Auth, renovada en middleware. | Verificado | `middleware.ts`, `@supabase/ssr`. |
| Los roles de ruta son `admin`, `supervisor`, `despacho` y `viewer`. | Verificado | `ROLE_ACCESS` en `middleware.ts`. |
| El acceso fino es por área (`user_profiles.areas` ∩ `role_area_access`). | Verificado | `scripts/migrations/2026-auth-role-area-access.sql`, `src/lib/auth-areas.ts`. |
| Existe un área llamada `PC`, visible para admin y para quien ya ve Separación SAP o Despacho. | Verificado | `src/lib/auth-areas.ts`, `middleware.ts`. La fila en base depende de aplicar `scripts/migrations/2026-auth-area-pc.sql`. Eso está **Pendiente**. |
| Esos roles no separan consulta, edición y aprobación de catálogos, costos e IVA. | Verificado | No hay perfiles de Módulo Maestro en el código. |

## Base de datos

| Afirmación | Estado | Evidencia |
| --- | --- | --- |
| El motor previsto es Postgres en Supabase, con `pgcrypto`, claves únicas y RLS en varias tablas. | Verificado | `scripts/supabase_schema.sql`, migraciones `separacion_sap_*`. |
| Postgres de Supabase soporta transacciones, constraints y un outbox en tablas. | Propuesto | Capacidad del motor; no hay outbox implementado. |
| El esquema en producción coincide con estos SQL. | Pendiente | No se inspeccionó el proyecto remoto. |
| No hay `tenant_id` de EMVP. El ámbito existente es país `GT` \| `CR` en movimientos de técnicos y webhooks. | Verificado | `scripts/supabase_schema.sql`, `src/app/api/webhooks/route.ts`. |

## Lo que ya existe y no debe duplicarse

| Dominio de la spec | Qué hay hoy | Estado |
| --- | --- | --- |
| Activos / seriales | `despacho_sap_equipos` (IMEI único, marca y modelo en texto) y `separacion_sap_bsd_equipos` (serial normalizado único por bodega/centro). | Verificado |
| Catálogos | `separacion_sap_marcas` y `separacion_sap_modelos` (marca, modelo, tipo de producto, longitud de serie). Sin vigencias, sin desactivación, sin historial de cambios. | Verificado |
| “Ventas” | No hay pedido, reserva ni venta comercial. Despacho registra conduces y filas de salida de servicio. | Verificado |
| Contabilidad / factura | No hay librería, tabla de factura, impuesto ni nota de crédito en dependencias ni en migraciones. | Verificado |
| Auditoría de negocio | Historial de estados Orderry y movimientos. No hay `audit_event` append-only con `correlation_id`. | Verificado |
| Idempotencia | Unicidad de IMEI, de conduce y de serial BSD. No hay `idempotency_key` ni outbox. | Verificado |

## Seguridad observada

| Afirmación | Estado | Evidencia |
| --- | --- | --- |
| La migración de ingreso SAP crea RLS `FOR ALL USING (true)` sobre `despacho_sap_equipos`. | Verificado | `scripts/migrations/2026-despacho-sap-equipos.sql`. Si esa política está aplicada, cualquier rol de la API puede leer y escribir esos IMEI. **Pendiente** confirmarlo en el proyecto vivo. |
| Secretos de Orderry y Supabase viven en entorno, no en el ZIP del módulo. | Verificado | Uso de `process.env` en rutas API. Inventario formal de secretos: **Pendiente**. |
| No hay SBOM ni procedimiento de parches con aprobación y rollback. | Verificado | No existe ese documento en `docs/`. |

## Contabilidad y país

Guatemala aparece como país operativo del centro de servicio. No hay integración FEL, SAT, Digifact ni otra librería de factura comercial. CA-06 no puede cumplirse hasta identificar nombre, versión, licencia, dueño, moneda, impuestos, secuencia y reversión.

## Decisión de esta inspección

**Propuesto:** no programar el EMVP, no crear tablas y no sustituir el cascarón `/pc` hasta cerrar las decisiones de la sección 14 de la especificación. El registro de esa decisión está en `docs/adr/0001-pc-emvp-stack-pendiente.md`.
