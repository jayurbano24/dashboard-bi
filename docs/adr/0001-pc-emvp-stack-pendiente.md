# El EMVP de PC no se construye dentro de Next.js ni con un framework nuevo

El repositorio `dashboard-bi` es una aplicación Next.js 15, React 19 y TypeScript 5 sobre Supabase. La especificación del EMVP de PC prohíbe PHP, Next.js y TypeScript para ese módulo, y a la vez prohíbe imponer otro framework sin inspeccionar el aplicativo. No existe un segundo runtime de aplicación. Por eso el EMVP queda detenido en hallazgos, amenazas y esquema lógico: no se adopta un stack sustituto y no se amplía el cascarón `/pc`.

Status: proposed

## Opciones consideradas

- Construir el módulo en Next.js y TypeScript, reutilizando autenticación, Postgres y la UI actual. Cumple la integración y rompe la restricción explícita del EMVP (CA-01).
- Abrir un servicio nuevo (Python, Go u otro). Python en este repositorio solo aparece como scripts auxiliares, y la especificación reserva Python para aseguramiento de IA, sin escritura operativa. Un servicio nuevo sería un framework impuesto.
- Detener la implementación hasta confirmar si la exclusión aplica solo al módulo PC y cuál lenguaje del aplicativo queda permitido. Es la opción que respeta las dos restricciones a la vez.

## Consecuencias

- La ruta `/pc` creada antes de esta especificación es un acceso de navegación en Next.js. No es el EMVP y no debe crecer con catálogos, ventas ni facturas.
- No se crean tablas, no se ejecuta SQL y no se altera Supabase.
- La librería contable, el significado de YC, la retención de auditoría y el alcance ISO siguen pendientes. Sin esas decisiones no hay adaptador de facturas ni Módulo Maestro.
