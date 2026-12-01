'use client';

import { useEffect, useState } from 'react';
import { asignarFlujoR2, asignarRecc, guardarCasos, leerCasos, type CasoIngreso } from './ingreso-store';
import { RECC_COSMETICA, RECC_FUNCIONALIDAD } from './recc-grados';

const PESTANAS = [
  { id: 'ingreso', label: 'Bodega de Ingreso', vacio: 'No hay equipos ingresados.', ayuda: 'Guarde una orden en Ingreso para que pase a esta bodega.' },
  { id: 'scraps', label: 'Bodega de Scraps', vacio: 'No hay equipos en scraps.', ayuda: 'Aquí quedan los equipos dados de baja o sin recuperación.' },
  { id: 'harvesting', label: 'Bodega de Harvesting', vacio: 'No hay equipos en harvesting.', ayuda: 'Aquí quedan los equipos en despiece para recuperar partes.' },
  { id: 'reparacion', label: 'Bodega de Reparación', vacio: 'No hay equipos en reparación.', ayuda: 'Aquí quedan los equipos en espera o en proceso de reparación.' },
  { id: 'despacho', label: 'Bodega de Despacho', vacio: 'No hay equipos en despacho.', ayuda: 'Aquí quedan los equipos listos para salir de bodega.' },
] as const;

const TAMANOS = [25, 50, 75] as const;

const FLUJOS_R2 = [
  { codigo: 'C', titulo: 'Flujos controlados R2' },
  { codigo: 'U', titulo: 'Flujos no restringidos' },
] as const;

type BodegaId = (typeof PESTANAS)[number]['id'];

type FilaBodega = {
  id: string;
  casoId: string;
  lineaId: string;
  indice: number;
  orden: string;
  cliente: string;
  empresa: string;
  equipo: string;
  serie: string;
  cosmetica: string;
  funcionalidad: string;
  flujoR2: string;
};

function filasDe(casos: CasoIngreso[]): FilaBodega[] {
  return casos.flatMap((caso) =>
    caso.lineas.flatMap((linea) =>
      linea.series.map((serie, indice) => ({
        id: `${caso.id}-${linea.id}-${indice}`,
        casoId: caso.id,
        lineaId: linea.id,
        indice,
        orden: caso.ordenCaso,
        cliente: caso.cliente,
        empresa: caso.empresa,
        equipo: `${linea.tipoProducto} · ${linea.marca} ${linea.modelo}`,
        serie,
        cosmetica: linea.reccCosmetica[indice] ?? '',
        funcionalidad: linea.reccFuncionalidad[indice] ?? '',
        flujoR2: linea.flujoR2[indice] ?? '',
      })),
    ),
  );
}

export function BodegaCustodia({ onEditar }: { onEditar: (casoId: string) => void }) {
  const [pestana, setPestana] = useState<BodegaId>('ingreso');
  const [tamano, setTamano] = useState<(typeof TAMANOS)[number]>(25);
  const [pagina, setPagina] = useState(1);
  const [busqueda, setBusqueda] = useState('');
  const [casos, setCasos] = useState<CasoIngreso[]>(() => leerCasos().filter((item) => item.guardado));
  const [aviso, setAviso] = useState('');
  const [eliminando, setEliminando] = useState('');
  const [guardandoId, setGuardandoId] = useState('');

  useEffect(() => {
    const cargar = () => setCasos(leerCasos().filter((item) => item.guardado));
    cargar();
    window.addEventListener('pc-casos', cargar);
    return () => window.removeEventListener('pc-casos', cargar);
  }, []);

  const actual = PESTANAS.find((item) => item.id === pestana) ?? PESTANAS[0];
  const filas = pestana === 'ingreso' ? filasDe(casos) : [];
  const piezasIngreso = filasDe(casos).length;
  const consulta = busqueda.trim().toLocaleLowerCase('es');
  const filtradas = filas.filter((fila) => {
    if (!consulta) return true;
    const flujo = FLUJOS_R2.find((item) => item.codigo === fila.flujoR2)?.titulo ?? '';
    return [fila.orden, fila.cliente, fila.empresa, fila.equipo, fila.serie, fila.cosmetica, fila.funcionalidad, fila.flujoR2, flujo].join(' ').toLocaleLowerCase('es').includes(consulta);
  });
  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / tamano));
  const paginaActual = Math.min(pagina, totalPaginas);
  const inicio = (paginaActual - 1) * tamano;
  const visibles = filtradas.slice(inicio, inicio + tamano);

  function eliminarOrden(casoId: string, orden: string) {
    const confirmar = window.confirm(`¿Eliminar la orden ${orden}? Se quitan sus equipos de bodega.`);
    if (!confirmar) return;
    setEliminando(casoId);
    const siguientes = leerCasos().filter((caso) => caso.id !== casoId);
    guardarCasos(siguientes);
    setCasos(siguientes.filter((caso) => caso.guardado));
    setAviso(`${orden} eliminada.`);
    setEliminando('');
  }

  function elegirPestana(id: BodegaId) {
    setPestana(id);
    setPagina(1);
  }

  async function guardarOrden(casoId: string, orden: string) {
    setGuardandoId(casoId);
    setAviso('');
    try {
      const { guardarCasosAhora } = await import('./pc-remoto');
      await guardarCasosAhora();
      setAviso(`${orden} guardada.`);
    } catch (error) {
      setAviso(error instanceof Error ? error.message : 'No se pudo guardar.');
    } finally {
      setGuardandoId('');
    }
  }

  async function descargarExcel() {
    const XLSX = await import('xlsx');
    const hoja = XLSX.utils.json_to_sheet(
      filtradas.map((fila) => ({
        Orden: fila.orden,
        Cliente: fila.cliente,
        Empresa: fila.empresa,
        Equipo: fila.equipo,
        Serie: fila.serie,
        Cosmetica: fila.cosmetica,
        Funcionalidad: fila.funcionalidad,
        ...(pestana === 'ingreso' ? { 'R2 Applicability': fila.flujoR2 } : {}),
      })),
    );
    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hoja, actual.label.slice(0, 31));
    const fecha = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(libro, `${actual.label.replace(/\s+/g, '_')}_${fecha}.xlsx`);
  }

  return (
    <div className="mt-6">
      <div className="flex gap-1 overflow-x-auto border-b border-slate-200" role="tablist" aria-label="Bodegas">
        {PESTANAS.map((item) => {
          const activa = item.id === pestana;
          const cantidad = item.id === 'ingreso' ? piezasIngreso : 0;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activa}
              onClick={() => elegirPestana(item.id)}
              className={`shrink-0 border-b-2 px-3 py-2 text-xs font-semibold ${
                activa ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {item.label}
              <span className={`ml-2 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${activa ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-500'}`}>
                {cantidad}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            Buscar
            <input
              value={busqueda}
              onChange={(event) => {
                setBusqueda(event.target.value);
                setPagina(1);
              }}
              placeholder="Orden, serie o RECC"
              className="min-h-9 w-56 rounded-lg border border-slate-200 bg-white px-3 text-sm font-normal text-slate-900"
            />
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
            Mostrar
            <select
              value={tamano}
              onChange={(event) => {
                setTamano(Number(event.target.value) as (typeof TAMANOS)[number]);
                setPagina(1);
              }}
              className="min-h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-900"
            >
              {TAMANOS.map((opcion) => (
                <option key={opcion} value={opcion}>{opcion}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void descargarExcel()} className="min-h-9 rounded-lg border border-slate-900 px-3 text-xs font-semibold text-slate-900 hover:bg-slate-50">
            Descargar Excel
          </button>
        </div>
      </div>
      {aviso && <p className="mt-3 text-sm font-semibold text-slate-700">{aviso}</p>}

      {filas.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center">
          <p className="text-sm font-semibold text-slate-700">{actual.vacio}</p>
          <p className="mt-1 text-xs text-slate-500">{actual.ayuda}</p>
        </div>
      ) : filtradas.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center">
          <p className="text-sm font-semibold text-slate-700">Ningún equipo coincide con la búsqueda.</p>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-2 py-2 font-semibold">Orden</th>
                <th className="px-2 py-2 font-semibold">Cliente</th>
                <th className="px-2 py-2 font-semibold">Empresa</th>
                <th className="px-2 py-2 font-semibold">Equipo</th>
                <th className="px-2 py-2 font-semibold">Serie</th>
                <th className="px-2 py-2 font-semibold">Cosmética</th>
                <th className="px-2 py-2 font-semibold">Funcionalidad</th>
                {pestana === 'ingreso' && <th className="px-2 py-2 font-semibold">R2 Applicability</th>}
                {pestana === 'ingreso' && <th className="px-2 py-2 font-semibold">Acción</th>}
              </tr>
            </thead>
            <tbody>
              {visibles.map((fila) => (
                <tr key={fila.id} className="border-b border-slate-100">
                  <td className="px-2 py-2 font-semibold text-slate-900">{fila.orden}</td>
                  <td className="px-2 py-2">{fila.cliente}</td>
                  <td className="px-2 py-2">{fila.empresa}</td>
                  <td className="px-2 py-2">{fila.equipo}</td>
                  <td className="px-2 py-2 font-medium">{fila.serie}</td>
                  <td className="px-2 py-2">
                    <select
                      aria-label={`Cosmética de ${fila.serie || fila.orden}`}
                      title={RECC_COSMETICA.find((grado) => grado.codigo === fila.cosmetica)?.detalle}
                      value={fila.cosmetica}
                      onChange={(event) => asignarRecc(fila.casoId, fila.lineaId, fila.indice, 'cosmetica', event.target.value)}
                      className="min-h-9 w-full min-w-72 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-900"
                    >
                      <option value="">—</option>
                      {RECC_COSMETICA.map((grado) => (
                        <option key={grado.codigo} value={grado.codigo} title={grado.detalle}>{grado.codigo} · {grado.titulo}</option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2">
                    <select
                      aria-label={`Funcionalidad de ${fila.serie || fila.orden}`}
                      title={RECC_FUNCIONALIDAD.find((grado) => grado.codigo === fila.funcionalidad)?.detalle}
                      value={fila.funcionalidad}
                      onChange={(event) => asignarRecc(fila.casoId, fila.lineaId, fila.indice, 'funcionalidad', event.target.value)}
                      className="min-h-9 w-full min-w-56 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-900"
                    >
                      <option value="">—</option>
                      {RECC_FUNCIONALIDAD.map((grado) => (
                        <option key={grado.codigo} value={grado.codigo} title={grado.detalle}>{grado.codigo} · {grado.titulo}</option>
                      ))}
                    </select>
                  </td>
                  {pestana === 'ingreso' && (
                    <td className="px-2 py-2">
                      <select
                        aria-label={`R2 de ${fila.serie || fila.orden}`}
                        value={fila.flujoR2}
                        onChange={(event) => asignarFlujoR2(fila.casoId, fila.lineaId, fila.indice, event.target.value)}
                        className="min-h-9 w-full min-w-64 rounded-lg border border-slate-200 bg-white px-2 text-sm text-slate-900"
                      >
                        <option value="">—</option>
                        {FLUJOS_R2.map((flujo) => (
                          <option key={flujo.codigo} value={flujo.codigo}>{flujo.codigo} · {flujo.titulo}</option>
                        ))}
                      </select>
                    </td>
                  )}
                  {pestana === 'ingreso' && (
                    <td className="whitespace-nowrap px-2 py-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void guardarOrden(fila.casoId, fila.orden)}
                          disabled={guardandoId === fila.casoId || eliminando === fila.casoId}
                          className="min-h-9 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                        >
                          {guardandoId === fila.casoId ? 'Guardando…' : 'Guardar'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditar(fila.casoId)}
                          disabled={guardandoId === fila.casoId || eliminando === fila.casoId}
                          className="min-h-9 rounded-lg border border-slate-900 px-3 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-60"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => eliminarOrden(fila.casoId, fila.orden)}
                          disabled={eliminando === fila.casoId || guardandoId === fila.casoId}
                          className="min-h-9 rounded-lg border border-rose-200 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                        >
                          {eliminando === fila.casoId ? 'Eliminando…' : 'Eliminar'}
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <p>
          {filtradas.length === 0 ? '0 equipos' : `${inicio + 1}–${inicio + visibles.length} de ${filtradas.length}`}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setPagina(paginaActual - 1)}
            disabled={paginaActual <= 1}
            className="min-h-9 rounded-lg border border-slate-200 px-3 font-semibold enabled:hover:bg-slate-50 disabled:text-slate-300"
          >
            Anterior
          </button>
          <span className="inline-flex min-h-9 items-center px-1 font-semibold text-slate-800">
            {paginaActual} / {totalPaginas}
          </span>
          <button
            type="button"
            onClick={() => setPagina(paginaActual + 1)}
            disabled={paginaActual >= totalPaginas}
            className="min-h-9 rounded-lg border border-slate-200 px-3 font-semibold enabled:hover:bg-slate-50 disabled:text-slate-300"
          >
            Siguiente
          </button>
        </div>
      </div>
    </div>
  );
}
