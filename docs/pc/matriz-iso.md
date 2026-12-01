# EMVP PC — matriz de controles ISO/IEC 27001:2022

Marco de selección. **No es una certificación** ni una declaración de cumplimiento. Cada fila está **Pendiente de validación** hasta que haya responsable, alcance y evidencia.

Anexo usado solo como referencia de controles aplicables al sistema interno. El alcance organizacional no está definido.

| Control de referencia | Requisito para este sistema | Evidencia que faltaría | Responsable | Estado |
| --- | --- | --- | --- | --- |
| A.5.1 / A.5.2 Políticas | Alcance escrito del EMVP y dueño del proceso de catálogos, costos e IVA. | Política aprobada. | No asignado | Pendiente |
| A.5.9 Inventario de activos | Inventario de seriales, bodegas y también de dependencias de software. | SBOM o inventario de `package-lock.json` más runtimes. | No asignado | Pendiente |
| A.5.15–A.5.18 Acceso | Denegar por defecto. Perfiles de consulta, edición y aprobación, distintos del botón PC actual. | Matriz de permisos y pruebas de acceso denegado. | No asignado | Pendiente |
| A.8.3 Restricción de acceso a la información | RLS sin `USING (true)` en datos de seriales y catálogos financieros. | Revisión de políticas en el proyecto Supabase. | No asignado | Pendiente |
| A.8.5 Autenticación segura | Sesión Supabase ya usada por el dashboard; revocación y tiempo de sesión por confirmar. | Configuración del proyecto Auth. | No asignado | Pendiente |
| A.8.10 Borrado de información | Desactivación de catálogos usados; sin borrado físico. | Regla en base y prueba. | No asignado | Pendiente |
| A.8.11 Enmascaramiento | Logs y auditoría sin tokens, secretos ni payloads completos. | Muestra de evento allowlist. | No asignado | Pendiente |
| A.8.12 Prevención de fuga | IA sin datos personales ni secretos; exportación CSV controlada. | Lista de proveedores y aprobación. | No asignado | Pendiente |
| A.8.15 Registro | `pc_audit_event` con actor, UTC, acción, recurso, resultado y `correlation_id`. | Muestra y permiso de lectura restringido. | No asignado | Pendiente |
| A.8.13 Respaldo y A.5.30 Continuidad | Backups del Postgres y prueba de restauración. | Evidencia de restauración. | No asignado | Pendiente |
| A.8.8 Gestión de vulnerabilidades | Vigilar avisos, clasificar, probar en aislamiento, aprobar y poder hacer rollback. | Ticket de vulnerabilidad y versiones antes/después. | No asignado | Pendiente |
| A.8.24 Uso de criptografía | TLS del hosting y cifrado en reposo del proveedor. Secretos fuera del código. | Configuración, sin copiar secretos al documento. | No asignado | Pendiente |
| A.8.26 Requisitos de seguridad de la aplicación | Consultas parametrizadas, validación de servidor, límites de carga, CSV con vista previa. | Revisión de código cuando exista el módulo. | No asignado | Pendiente |
| A.8.29 Pruebas de seguridad | Pruebas de idempotencia, conflicto de serial y acceso denegado en entorno aislado. | Informe de prueba. | No asignado | Pendiente |
| A.5.31 Requisitos legales | Factura comercial según normativa de Guatemala y la librería que se identifique. | Dictamen del dueño fiscal y contrato del proveedor. | No asignado | Pendiente |

Retención de auditoría, clasificación de datos y el alcance exacto de la alineación no están decididos. Hasta entonces la matriz no pasa de Pendiente.
