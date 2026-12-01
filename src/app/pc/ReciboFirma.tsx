import type { CasoIngreso } from './ingreso-store';
import { seriesPendientes } from './ingreso-store';

const MESES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function fechaLarga(iso: string): string {
  const partes = iso.split('-').map(Number);
  if (partes.length !== 3 || partes.some((n) => !Number.isFinite(n))) return iso;
  const [anio, mes, dia] = partes;
  return `${MESES[mes - 1] ?? ''} ${dia}, ${anio}`;
}

export function ReciboFirma({ caso }: { caso: CasoIngreso }) {
  const pendientes = seriesPendientes(caso.lineas);
  const total = caso.lineas.reduce((suma, item) => suma + item.cantidad, 0);
  const anio = caso.fechaRecoleccion.slice(0, 4) || String(new Date().getFullYear());
  let item = 0;

  return (
    <article id="recibo-firma" className="bg-white p-6 text-slate-900">
      <style>{`
        @media print {
          body * { visibility: hidden !important; }
          #recibo-firma, #recibo-firma * { visibility: visible !important; }
          #recibo-firma { position: absolute; left: 0; top: 0; width: 100%; padding: 12mm; }
        }
      `}</style>
      <header className="flex items-start justify-between gap-4 border-b border-slate-900 pb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide">Copia para firma</p>
          <p className="text-lg font-bold">Receipt of Equipment Containing Data</p>
          <p className="text-xs">Orden de caso {caso.ordenCaso}</p>
        </div>
        <p className="rounded-md bg-slate-900 px-3 py-2 text-sm font-bold text-white">{caso.ordenCliente || 'SIN ORDEN'}</p>
      </header>
      <table className="mt-3 w-full border-collapse text-xs">
        <tbody>
          <tr>
            <td className="border border-slate-400 px-2 py-1 font-semibold">Customer:</td>
            <td className="border border-slate-400 px-2 py-1">{caso.cliente}</td>
            <td className="border border-slate-400 px-2 py-1 font-semibold">Pickup Date:</td>
            <td className="border border-slate-400 px-2 py-1">{fechaLarga(caso.fechaRecoleccion)}</td>
          </tr>
          <tr>
            <td className="border border-slate-400 px-2 py-1 font-semibold">Company Name:</td>
            <td className="border border-slate-400 px-2 py-1">{caso.empresa}</td>
            <td className="border border-slate-400 px-2 py-1 font-semibold">Project ID:</td>
            <td className="border border-slate-400 px-2 py-1">{caso.projectId}</td>
          </tr>
          <tr>
            <td className="border border-slate-400 px-2 py-1 font-semibold">Collection Address:</td>
            <td className="border border-slate-400 px-2 py-1" colSpan={3}>{caso.direccion}</td>
          </tr>
        </tbody>
      </table>
      <table className="mt-3 w-full border-collapse text-xs">
        <thead>
          <tr className="bg-slate-200">
            <th className="border border-slate-400 px-2 py-1 text-left">Item</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Product</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Make</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Model</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Serial Number</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Equipment Containing Data ( Y / N )</th>
            <th className="border border-slate-400 px-2 py-1 text-left">Notes</th>
          </tr>
        </thead>
        <tbody>
          {caso.lineas.flatMap((linea) => linea.series.map((serie) => {
            item += 1;
            const falta = !serie.trim();
            return (
              <tr key={`${linea.id}-${item}`}>
                <td className="border border-slate-400 px-2 py-1">{item}</td>
                <td className="border border-slate-400 px-2 py-1">{linea.tipoProducto}</td>
                <td className="border border-slate-400 px-2 py-1">{linea.marca}</td>
                <td className="border border-slate-400 px-2 py-1">{linea.modelo}</td>
                <td className={`border border-slate-400 px-2 py-1 font-semibold ${falta ? 'text-rose-700' : ''}`}>{falta ? 'PENDIENTE' : serie}</td>
                <td className="border border-slate-400 px-2 py-1">{linea.contieneDatos}</td>
                <td className="border border-slate-400 px-2 py-1">{linea.notas}</td>
              </tr>
            );
          }))}
        </tbody>
      </table>
      <p className="mt-3 text-sm font-bold">TOTAL ITEMS: {total}</p>
      {pendientes.length > 0 ? (
        <div className="mt-3 rounded border border-rose-400 p-2 text-xs">
          <p className="font-bold text-rose-700">Series pendientes de indicar al cliente</p>
          <ul className="mt-1 list-disc pl-4">
            {pendientes.map((falta) => (
              <li key={`${falta.lineaId}-${falta.unidad}`}>
                Ítem {falta.tipoProducto} {falta.marca} {falta.modelo}: falta la unidad {falta.unidad} de {falta.cantidad}.
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-3 text-xs font-semibold">Series completas.</p>
      )}
      <div className="mt-10 grid grid-cols-2 gap-8 text-xs">
        <div>
          <p className="font-semibold">XSi Representative Signature</p>
          <p className="mt-8">/ &nbsp;&nbsp; / {anio}</p>
        </div>
        <div>
          <p className="font-semibold">Customer Signature</p>
          <p className="mt-8">/ &nbsp;&nbsp; / {anio}</p>
        </div>
      </div>
    </article>
  );
}
