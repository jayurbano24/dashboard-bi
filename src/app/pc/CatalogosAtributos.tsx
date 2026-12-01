'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  guardarCatalogos,
  asegurarClasificacionRecc,
  asegurarMarcasModelosLaptop,
  textoSeguro,
  type CatalogoId,
  type CatalogoRegistro,
} from './catalogos-store';

type Campo = {
  key: string;
  label: string;
  placeholder: string;
  sugerencias?: string[];
};

const CATALOGOS: { id: CatalogoId; label: string; campos: Campo[] }[] = [
  {
    id: 'marca',
    label: 'Marcas',
    campos: [{ key: 'nombre', label: 'Marca', placeholder: 'Ej. Dell' }],
  },
  {
    id: 'modelo',
    label: 'Modelos',
    campos: [
      { key: 'marca', label: 'Marca', placeholder: 'Seleccione una marca' },
      { key: 'nombre', label: 'Modelo', placeholder: 'Ej. Latitude 5440' },
    ],
  },
  {
    id: 'sd',
    label: 'Capacidad de SD y tipos',
    campos: [
      {
        key: 'tipo',
        label: 'Tipo',
        placeholder: 'Ej. microSD',
        sugerencias: ['SD', 'SDHC', 'SDXC', 'microSD', 'microSDHC', 'microSDXC'],
      },
      {
        key: 'capacidad',
        label: 'Capacidad',
        placeholder: 'Ej. 256 GB',
        sugerencias: ['32 GB', '64 GB', '128 GB', '256 GB', '512 GB', '1 TB'],
      },
    ],
  },
  {
    id: 'memoria',
    label: 'Capacidad de memoria y tipos',
    campos: [
      {
        key: 'tipo',
        label: 'Tipo',
        placeholder: 'Ej. DDR4',
        sugerencias: ['DDR3', 'DDR4', 'DDR5', 'LPDDR4', 'LPDDR5'],
      },
      {
        key: 'capacidad',
        label: 'Capacidad',
        placeholder: 'Ej. 16 GB',
        sugerencias: ['4 GB', '8 GB', '16 GB', '32 GB', '64 GB'],
      },
    ],
  },
  {
    id: 'generacion',
    label: 'Generaciones de PC',
    campos: [{ key: 'nombre', label: 'Generación', placeholder: 'Ej. Intel 12.ª Gen' }],
  },
  {
    id: 'pantalla',
    label: 'Tamaños de pantalla',
    campos: [
      {
        key: 'tamano',
        label: 'Tamaño',
        placeholder: 'Ej. 15.6"',
        sugerencias: ['13.3"', '14"', '15.6"', '16"', '17.3"'],
      },
    ],
  },
  {
    id: 'recc',
    label: 'Clasificación RECC',
    campos: [
      { key: 'clase', label: 'Clase', placeholder: 'C o F' },
      { key: 'codigo', label: 'Código', placeholder: 'Ej. C1 o F1', sugerencias: ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8'] },
      { key: 'criterio', label: 'Criterio', placeholder: 'Ej. Rayones leves en carcasa' },
    ],
  },
];

const COLUMNAS: Record<CatalogoId, { key: string; label: string }[]> = {
  marca: [{ key: 'nombre', label: 'Marca' }],
  modelo: [
    { key: 'marca', label: 'Marca' },
    { key: 'nombre', label: 'Modelo' },
  ],
  sd: [
    { key: 'tipo', label: 'Tipo' },
    { key: 'capacidad', label: 'Capacidad' },
  ],
  memoria: [
    { key: 'tipo', label: 'Tipo' },
    { key: 'capacidad', label: 'Capacidad' },
  ],
  generacion: [{ key: 'nombre', label: 'Generación' }],
  pantalla: [{ key: 'tamano', label: 'Tamaño' }],
  recc: [
    { key: 'clase', label: 'Clase' },
    { key: 'codigo', label: 'Código' },
    { key: 'criterio', label: 'Criterio' },
  ],
};

function claveUnica(registro: Pick<CatalogoRegistro, 'catalogo' | 'valores'>): string {
  const partes = COLUMNAS[registro.catalogo].map((columna) => (registro.valores[columna.key] ?? '').toLocaleLowerCase('es'));
  return `${registro.catalogo}|${partes.join('|')}`;
}

function valoresVacios(catalogo: CatalogoId): Record<string, string> {
  return Object.fromEntries(COLUMNAS[catalogo].map((columna) => [columna.key, '']));
}

export function CatalogosAtributos() {
  const [catalogo, setCatalogo] = useState<CatalogoId>('marca');
  const [registros, setRegistros] = useState<CatalogoRegistro[]>([]);
  const [formulario, setFormulario] = useState<Record<string, string>>(valoresVacios('marca'));
  const [error, setError] = useState('');
  const [listo, setListo] = useState(false);

  useEffect(() => {
    asegurarMarcasModelosLaptop();
    setRegistros(asegurarClasificacionRecc());
    setListo(true);
  }, []);

  const definicion = CATALOGOS.find((item) => item.id === catalogo) ?? CATALOGOS[0];
  const marcasActivas = useMemo(
    () => registros.filter((item) => item.catalogo === 'marca' && item.activo).map((item) => item.valores.nombre),
    [registros],
  );
  const filas = useMemo(
    () => registros.filter((item) => item.catalogo === catalogo),
    [registros, catalogo],
  );

  function cambiarCatalogo(id: CatalogoId) {
    setCatalogo(id);
    setFormulario(valoresVacios(id));
    setError('');
  }

  function guardar(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const valores: Record<string, string> = {};
    for (const campo of definicion.campos) {
      const limpio = textoSeguro(formulario[campo.key] ?? '');
      if (!limpio) {
        setError(`Indique ${campo.label.toLocaleLowerCase('es')} con texto válido.`);
        return;
      }
      valores[campo.key] = campo.key === 'clase' ? limpio.toUpperCase() : limpio;
    }
    if (catalogo === 'recc' && valores.clase !== 'C' && valores.clase !== 'F') {
      setError('La clase RECC solo puede ser C (cosmética) o F (funcionalidad).');
      return;
    }
    if (catalogo === 'modelo' && !marcasActivas.some((marca) => marca.toLocaleLowerCase('es') === valores.marca.toLocaleLowerCase('es'))) {
      setError('El modelo debe usar una marca activa del catálogo.');
      return;
    }

    const candidato = { catalogo, valores };
    if (registros.some((item) => item.activo && claveUnica(item) === claveUnica(candidato))) {
      setError('Ese registro ya existe en el listado.');
      return;
    }

    const siguiente: CatalogoRegistro = {
      id: crypto.randomUUID(),
      catalogo,
      valores,
      activo: true,
      creadoEn: new Date().toISOString(),
    };
    const actualizados = [siguiente, ...registros];
    setRegistros(actualizados);
    guardarCatalogos(actualizados);
    setFormulario(valoresVacios(catalogo));
    setError('');
  }

  function desactivar(id: string) {
    const actualizados = registros.map((item) => (item.id === id ? { ...item, activo: false } : item));
    setRegistros(actualizados);
    guardarCatalogos(actualizados);
  }

  return (
    <div className="mt-6 flex flex-col gap-4 md:flex-row md:items-start">
      <div className="flex w-full shrink-0 flex-col gap-1 md:w-56" role="tablist" aria-label="Catálogos de atributos">
        {CATALOGOS.map((item) => {
          const activo = item.id === catalogo;
          const cantidad = registros.filter((registro) => registro.catalogo === item.id && registro.activo).length;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={activo}
              onClick={() => cambiarCatalogo(item.id)}
              className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border px-3 text-left text-xs font-semibold ${
                activo ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>{item.label}</span>
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${activo ? 'bg-white/20' : 'bg-slate-100 text-slate-600'}`}>
                {cantidad}
              </span>
            </button>
          );
        })}
      </div>

      <div className="min-w-0 flex-1 space-y-4">
      <form onSubmit={guardar} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
        {definicion.campos.map((campo) => (
          <label key={campo.key} className="block text-xs font-semibold text-slate-600">
            {campo.label}
            {campo.key === 'marca' && catalogo === 'modelo' ? (
              <select
                value={formulario.marca ?? ''}
                onChange={(event) => setFormulario((prev) => ({ ...prev, marca: event.target.value }))}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">Seleccione una marca</option>
                {marcasActivas.map((marca) => (
                  <option key={marca} value={marca}>
                    {marca}
                  </option>
                ))}
              </select>
            ) : campo.key === 'clase' ? (
              <select
                value={formulario.clase ?? ''}
                onChange={(event) => setFormulario((prev) => ({ ...prev, clase: event.target.value }))}
                className="mt-1 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
              >
                <option value="">Seleccione C o F</option>
                <option value="C">C · Cosmética</option>
                <option value="F">F · Funcionalidad</option>
              </select>
            ) : (
              <>
                <input
                  value={formulario[campo.key] ?? ''}
                  onChange={(event) => setFormulario((prev) => ({ ...prev, [campo.key]: event.target.value }))}
                  list={campo.sugerencias ? `${catalogo}-${campo.key}` : undefined}
                  placeholder={campo.placeholder}
                  className="mt-1 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900"
                />
                {campo.sugerencias && (
                  <datalist id={`${catalogo}-${campo.key}`}>
                    {campo.sugerencias.map((sugerencia) => (
                      <option key={sugerencia} value={sugerencia} />
                    ))}
                  </datalist>
                )}
              </>
            )}
          </label>
        ))}
        <button
          type="submit"
          className="min-h-11 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
        >
          Agregar
        </button>
        {error && <p className="text-xs font-medium text-rose-600 md:col-span-3">{error}</p>}
      </form>

      {!listo ? (
        <p className="text-sm text-slate-500">Cargando catálogo…</p>
      ) : filas.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
          <p className="text-sm font-semibold text-slate-700">Este catálogo todavía no tiene registros.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                {COLUMNAS[catalogo].map((columna) => (
                  <th key={columna.key} className="px-3 py-2 font-semibold">
                    {columna.label}
                  </th>
                ))}
                <th className="px-3 py-2 font-semibold">Estado</th>
                <th className="px-3 py-2 font-semibold">Acción</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((fila) => (
                <tr key={fila.id} className="border-t border-slate-100">
                  {COLUMNAS[catalogo].map((columna) => (
                    <td key={columna.key} className="px-3 py-2 text-slate-800">
                      {fila.valores[columna.key]}
                    </td>
                  ))}
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${fila.activo ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                      {fila.activo ? 'Activo' : 'Inactivo'}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    {fila.activo ? (
                      <button
                        type="button"
                        onClick={() => desactivar(fila.id)}
                        className="min-h-11 text-xs font-semibold text-slate-600 underline-offset-2 hover:underline"
                      >
                        Desactivar
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">Conservado</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      </div>
    </div>
  );
}
