'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { asegurarMarcasModelosLaptop, textoSeguro } from './catalogos-store';
import {
  guardarBorrador,
  guardarCasos,
  leerBorrador,
  leerCasos,
  nuevoCaso,
  seriesPendientes,
  TIPOS_PRODUCTO,
  type CasoIngreso,
  type LineaIngreso,
} from './ingreso-store';
import type { ReciboLeido } from './leer-recibo';
import { ReciboFirma } from './ReciboFirma';

const inputClass = 'mt-1 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900';

function campo(label: string, children: ReactNode) {
  return (
    <label className="block text-xs font-semibold text-slate-600">
      {label}
      {children}
    </label>
  );
}

function encabezadoListo(caso: CasoIngreso) {
  return Boolean(
    textoSeguro(caso.cliente) &&
      textoSeguro(caso.empresa) &&
      textoSeguro(caso.direccion) &&
      caso.fechaRecoleccion &&
      textoSeguro(caso.projectId) &&
      textoSeguro(caso.ordenCliente) &&
      !/^ORD\d+$/i.test(caso.cliente.trim()),
  );
}

function aplicarRecibo(base: CasoIngreso, recibo: ReciboLeido): CasoIngreso {
  const lineas: LineaIngreso[] = recibo.lineas.map((item) => ({
    id: crypto.randomUUID(),
    marca: item.marca,
    modelo: item.modelo,
    tipoProducto: item.tipoProducto,
    cantidad: item.cantidad,
    series: item.series,
    clasificacionRecc: [],
    reccCosmetica: [],
    reccFuncionalidad: [],
    flujoR2: [],
    contieneDatos: item.contieneDatos,
    notas: item.notas,
  }));
  return {
    ...base,
    cliente: recibo.cliente || base.cliente,
    empresa: recibo.empresa || base.empresa,
    direccion: recibo.direccion || base.direccion,
    fechaRecoleccion: recibo.fechaRecoleccion || base.fechaRecoleccion,
    projectId: recibo.projectId || base.projectId,
    ordenCliente: recibo.ordenCliente || base.ordenCliente,
    lineas: lineas.length > 0 ? lineas : base.lineas,
  };
}

export function IngresoRecoleccion({
  onGuardado,
  casoEditar = null,
  onCasoEditarConsumido,
}: {
  onGuardado: () => void;
  casoEditar?: string | null;
  onCasoEditarConsumido?: () => void;
}) {
  const archivoRef = useRef<HTMLInputElement>(null);
  const consumirEdicion = useRef(onCasoEditarConsumido);
  consumirEdicion.current = onCasoEditarConsumido;
  const [casos, setCasos] = useState<CasoIngreso[]>([]);
  const [caso, setCaso] = useState<CasoIngreso | null>(null);
  const [marcas, setMarcas] = useState<string[]>([]);
  const [modelos, setModelos] = useState<{ marca: string; nombre: string }[]>([]);
  const [linea, setLinea] = useState({ marca: '', modelo: '', tipoProducto: 'Laptop', cantidad: '1' });
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [recoleccionLista, setRecoleccionLista] = useState(false);
  const [pistolaId, setPistolaId] = useState<string | null>(null);
  const [pistolaTexto, setPistolaTexto] = useState('');
  const pistolaRef = useRef<HTMLInputElement>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [reservando, setReservando] = useState(false);
  const [listo, setListo] = useState(false);
  const equiposRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const catalogos = asegurarMarcasModelosLaptop().filter((item) => item.activo);
    setMarcas(catalogos.filter((item) => item.catalogo === 'marca').map((item) => item.valores.nombre));
    setModelos(
      catalogos
        .filter((item) => item.catalogo === 'modelo')
        .map((item) => ({ marca: item.valores.marca, nombre: item.valores.nombre })),
    );
    const borrador = leerBorrador();
    setCasos(leerCasos());
    setCaso(borrador);
    setRecoleccionLista(borrador ? encabezadoListo(borrador) : false);
    setListo(true);
  }, []);

  useEffect(() => {
    if (!casoEditar) return;
    const id = casoEditar;
    consumirEdicion.current?.();
    const item = leerCasos().find((actual) => actual.id === id);
    if (!item) {
      setError('No se encontró la orden para editar.');
      return;
    }
    const abierto = leerBorrador();
    if (abierto && !abierto.guardado && abierto.id !== item.id) {
      setError('Guarde o descarte la orden abierta antes de editar otra.');
      return;
    }
    setCaso(item);
    guardarBorrador(item);
    setRecoleccionLista(encabezadoListo(item) || item.lineas.length > 0);
    setError('');
    setAviso(`Editando ${item.ordenCaso}.`);
  }, [casoEditar]);

  const modelosDeMarca = useMemo(
    () => modelos.filter((item) => item.marca.toLocaleLowerCase('es') === linea.marca.toLocaleLowerCase('es')),
    [modelos, linea.marca],
  );
  const totalPiezas = caso?.lineas.reduce((suma, item) => suma + item.cantidad, 0) ?? 0;
  const pendientes = caso ? seriesPendientes(caso.lineas) : [];

  function actualizar(parcial: Partial<CasoIngreso>) {
    setCaso((actual) => {
      if (!actual) return actual;
      const siguiente = { ...actual, ...parcial };
      guardarBorrador(siguiente);
      return siguiente;
    });
  }

  async function crearOrden() {
    if (caso && !caso.guardado) {
      setError('Guarde o descarte la orden abierta antes de crear otra.');
      return;
    }
    setReservando(true);
    setError('');
    try {
      const creado = await nuevoCaso();
      guardarBorrador(creado);
      setCaso(creado);
      setRecoleccionLista(false);
      setPistolaId(null);
      setAviso('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'No se pudo reservar la orden.');
    } finally {
      setReservando(false);
    }
  }

  function descartar() {
    guardarBorrador(null);
    setCaso(null);
    setRecoleccionLista(false);
    setPistolaId(null);
    setError('');
    setAviso('');
  }

  function guardarRecoleccion() {
    if (!caso) return;
    const cliente = textoSeguro(caso.cliente);
    const empresa = textoSeguro(caso.empresa);
    const direccion = textoSeguro(caso.direccion);
    const projectId = textoSeguro(caso.projectId);
    const ordenCliente = textoSeguro(caso.ordenCliente)?.toLocaleUpperCase('es') ?? null;
    if (!cliente || !empresa || !direccion || !caso.fechaRecoleccion || !projectId || !ordenCliente) {
      setError('Complete cliente, empresa, dirección, fecha, Project ID y la orden del cliente.');
      return;
    }
    if (/^ORD\d+$/i.test(cliente)) {
      setError('En Cliente va el nombre, por ejemplo Wisetek. El número ORD va en Orden del cliente.');
      return;
    }
    actualizar({ cliente, empresa, direccion, projectId, ordenCliente });
    setRecoleccionLista(true);
    setError('');
    setAviso('Recolección guardada. Registre los equipos y la serie de cada laptop.');
    requestAnimationFrame(() => equiposRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  function cambiarCantidad(valor: string) {
    setLinea((prev) => ({ ...prev, cantidad: valor.replace(/\D/g, '').slice(0, 3) }));
  }

  useEffect(() => {
    if (!pistolaId) return;
    pistolaRef.current?.focus();
  }, [pistolaId]);

  async function leerArchivo(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Suba una imagen del recibo.');
      return;
    }
    setLeyendo(true);
    setError('');
    setAviso('');
    try {
      const { leerImagenRecibo } = await import('./ocr-recibo');
      const recibo = await leerImagenRecibo(file);
      const base = caso && !caso.guardado ? caso : await nuevoCaso();
      const armado = aplicarRecibo(base, recibo);
      guardarBorrador(armado);
      setCaso(armado);
      setRecoleccionLista(false);
      const faltan = seriesPendientes(armado.lineas);
      if (recibo.advertencia) {
        setAviso(recibo.advertencia);
      } else if (faltan.length === 0 && armado.lineas.length > 0) {
        setAviso('Recibo leído. Todas las series están. Puede imprimir para firma.');
      } else if (faltan.length > 0) {
        setAviso('Recibo leído. Complete solo las series que faltan e indíquelo al cliente.');
      } else {
        setAviso('Recibo leído. Revise los datos antes de imprimir.');
      }
    } catch (error) {
      const mensaje = error instanceof Error ? error.message : '';
      setError(/orden|base de datos|autentic|acceso/i.test(mensaje) ? mensaje : 'No se pudo leer la imagen. Intente otra foto o complete la orden a mano.');
    } finally {
      setLeyendo(false);
      if (archivoRef.current) archivoRef.current.value = '';
    }
  }

  function agregarLinea() {
    if (!caso) return;
    const marca = textoSeguro(linea.marca);
    const modelo = textoSeguro(linea.modelo);
    const tipo = textoSeguro(linea.tipoProducto);
    const cantidad = Number(linea.cantidad);
    if (!marca || !modelo || !tipo) {
      setError('Indique marca, modelo y tipo de producto.');
      return;
    }
    if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > 100) {
      setError('La cantidad debe ser un entero entre 1 y 100.');
      return;
    }
    const nueva: LineaIngreso = {
      id: crypto.randomUUID(),
      marca,
      modelo,
      tipoProducto: tipo,
      cantidad,
      series: Array.from({ length: cantidad }, () => ''),
      clasificacionRecc: [],
      reccCosmetica: [],
      reccFuncionalidad: [],
      flujoR2: [],
      contieneDatos: '',
      notas: '',
    };
    actualizar({ lineas: [...caso.lineas, nueva] });
    setLinea({ marca: '', modelo: '', tipoProducto: 'Laptop', cantidad: '1' });
    setPistolaId(nueva.id);
    setPistolaTexto('');
    setError('');
  }

  function registrarSerie(lineaId: string, crudo: string) {
    if (!caso) return;
    const serie = textoSeguro(crudo)?.toLocaleUpperCase('es') ?? '';
    if (!serie) return;
    const actual = caso.lineas.find((item) => item.id === lineaId);
    if (!actual) return;
    const usadas = caso.lineas.flatMap((item) => item.series.map((valor) => valor.trim().toLocaleUpperCase('es'))).filter(Boolean);
    if (usadas.includes(serie)) {
      setError(`La serie ${serie} ya está en la orden.`);
      setPistolaTexto('');
      return;
    }
    const hueco = actual.series.findIndex((valor) => !valor.trim());
    if (hueco < 0) {
      setError(`La cantidad ${actual.cantidad} ya tiene todas las series.`);
      setPistolaTexto('');
      return;
    }
    cambiarSerie(lineaId, hueco, serie);
    setPistolaTexto('');
    setError('');
  }

  function cambiarSerie(lineaId: string, indice: number, valor: string) {
    if (!caso) return;
    actualizar({
      lineas: caso.lineas.map((item) => {
        if (item.id !== lineaId) return item;
        const series = [...item.series];
        series[indice] = valor;
        return { ...item, series };
      }),
    });
  }

  function quitarLinea(lineaId: string) {
    if (!caso) return;
    if (pistolaId === lineaId) setPistolaId(null);
    actualizar({ lineas: caso.lineas.filter((item) => item.id !== lineaId) });
  }

  function guardarOrden(origen: CasoIngreso) {
    const actual = caso?.id === origen.id ? caso : origen;
    const cliente = textoSeguro(actual.cliente);
    const empresa = textoSeguro(actual.empresa);
    const direccion = textoSeguro(actual.direccion);
    const projectId = textoSeguro(actual.projectId);
    const ordenCliente = textoSeguro(actual.ordenCliente);
    const fallo = (mensaje: string) => {
      setCaso(actual);
      setRecoleccionLista(encabezadoListo(actual) || actual.lineas.length > 0);
      setError(mensaje);
    };
    if (!cliente || !empresa || !direccion || !actual.fechaRecoleccion || !projectId || !ordenCliente) {
      fallo('Complete cliente, empresa, dirección, fecha, Project ID y la orden del cliente.');
      return;
    }
    if (actual.lineas.length === 0) {
      fallo('Agregue al menos una línea de equipo.');
      return;
    }
    const faltan = seriesPendientes(actual.lineas);
    if (faltan.length > 0) {
      const primera = faltan[0];
      fallo(`Falta la serie ${primera.unidad} de ${primera.cantidad} de ${primera.marca} ${primera.modelo}.`);
      return;
    }
    const seriesLimpias: string[] = [];
    for (const item of actual.lineas) {
      for (const serie of item.series) {
        const limpia = textoSeguro(serie);
        if (!limpia) {
          fallo(`Falta la serie de ${item.marca} ${item.modelo}.`);
          return;
        }
        seriesLimpias.push(limpia.toLocaleUpperCase('es'));
      }
    }
    if (new Set(seriesLimpias).size !== seriesLimpias.length) {
      fallo('Hay series repetidas en esta orden.');
      return;
    }
    const guardado: CasoIngreso = {
      ...actual,
      cliente,
      empresa,
      direccion,
      projectId,
      ordenCliente,
      lineas: actual.lineas.map((item) => ({
        ...item,
        series: item.series.map((serie) => textoSeguro(serie)?.toLocaleUpperCase('es') ?? ''),
      })),
      guardado: true,
    };
    const siguientes = [guardado, ...casos.filter((item) => item.id !== guardado.id)];
    setCasos(siguientes);
    guardarCasos(siguientes);
    guardarBorrador(null);
    setCaso(null);
    setRecoleccionLista(false);
    setError('');
    setAviso(`${guardado.ordenCaso} pasó a Bodega.`);
    onGuardado();
  }

  function eliminar(item: CasoIngreso) {
    const siguientes = casos.filter((actual) => actual.id !== item.id);
    setCasos(siguientes);
    guardarCasos(siguientes);
    if (!caso || caso.id === item.id) {
      guardarBorrador(null);
      setCaso(null);
      setRecoleccionLista(false);
    }
    setError('');
    setAviso(`${item.ordenCaso} eliminada.`);
  }

  const enIngreso = casos.filter((item) => !item.guardado);
  const visibles = caso && !caso.guardado && !enIngreso.some((item) => item.id === caso.id) ? [caso, ...enIngreso] : enIngreso;

  function abrir(item: CasoIngreso) {
    if (caso && !caso.guardado && caso.id !== item.id) {
      setError('Guarde o descarte la orden abierta antes de abrir otra.');
      return;
    }
    setCaso(item);
    guardarBorrador(item.guardado ? null : item);
    setRecoleccionLista(encabezadoListo(item) || item.lineas.length > 0);
    setError('');
    setAviso(item.guardado ? `${item.ordenCaso} está en Bodega.` : '');
  }

  if (!listo) return <p className="mt-6 text-sm text-slate-500">Cargando ingresos…</p>;

  return (
    <div className="mt-6 flex flex-col gap-4 md:flex-row md:items-start">
      <aside className="w-full shrink-0 space-y-2 md:w-64">
        <button type="button" onClick={() => void crearOrden()} disabled={reservando} className="min-h-11 w-full rounded-lg bg-blue-600 px-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
          {reservando ? 'Reservando orden…' : 'Agregar orden de servicio'}
        </button>
        <div className="space-y-2">
          {visibles.length === 0 && <p className="px-1 text-xs text-slate-500">Todavía no hay órdenes.</p>}
          {visibles.map((item) => (
            <div key={item.id} className={`rounded-lg border px-3 py-2 ${caso?.id === item.id ? 'border-blue-600 bg-blue-50' : 'border-slate-200 bg-white'}`}>
              <button type="button" onClick={() => abrir(item)} className="w-full text-left">
                <p className="text-sm font-bold text-slate-900">{item.ordenCaso}</p>
                <p className="text-[11px] text-slate-500">
                  {item.cliente} · {item.lineas.reduce((suma, linea) => suma + linea.cantidad, 0)} equipos
                </p>
              </button>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => guardarOrden(item)} className="min-h-9 flex-1 rounded-md bg-blue-600 px-2 text-xs font-semibold text-white hover:bg-blue-700">
                  Guardar
                </button>
                <button type="button" onClick={() => eliminar(item)} className="min-h-9 flex-1 rounded-md border border-rose-200 px-2 text-xs font-semibold text-rose-700 hover:bg-rose-50">
                  Eliminar
                </button>
              </div>
            </div>
          ))}
        </div>
      </aside>

      <div className="min-w-0 flex-1 space-y-4">
        <section className="rounded-xl border border-dashed border-blue-300 bg-blue-50/60 p-4">
          <h2 className="text-sm font-bold text-slate-900">Leer recibo</h2>
          <p className="mt-1 text-xs text-slate-600">Suba la foto del recibo. La orden se arma sola y solo quedan por capturar las series que no vengan en la imagen.</p>
          <label className="mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white">
            {leyendo ? 'Leyendo recibo…' : 'Subir imagen del recibo'}
            <input
              ref={archivoRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only"
              disabled={leyendo}
              onChange={(event) => void leerArchivo(event.target.files?.[0])}
            />
          </label>
        </section>

        {!caso ? (
          <div className="rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center">
            {aviso && <p className="mb-2 text-sm font-medium text-slate-700">{aviso}</p>}
            {error && <p className="mb-2 text-xs font-medium text-rose-600">{error}</p>}
            <p className="text-sm font-semibold text-slate-700">Pulse el número de la orden para ver los datos. Use Agregar, Guardar o Eliminar.</p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700">Orden de caso</p>
                <p className="text-2xl font-extrabold tracking-tight text-slate-900">{caso.ordenCaso}</p>
              </div>
              <div className="flex gap-3">
                <button type="button" onClick={() => window.print()} className="min-h-11 rounded-lg border border-slate-900 px-3 text-xs font-semibold text-slate-900">
                  Imprimir para firma
                </button>
                <button type="button" onClick={descartar} className="min-h-11 text-xs font-semibold text-slate-600 underline-offset-2 hover:underline">
                  Descartar
                </button>
              </div>
            </div>

            {aviso && <p className="text-sm font-medium text-slate-700">{aviso}</p>}

            <section className="rounded-xl border border-slate-200 p-4">
              <h2 className="text-sm font-bold text-slate-900">Datos de recolección</h2>
              <p className="mt-1 text-xs text-slate-500">Cliente es el nombre, por ejemplo Wisetek. La orden ORD va en su propio campo. Guarde esta parte para seguir con los equipos.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {campo('Cliente', <input value={caso.cliente} onChange={(e) => actualizar({ cliente: e.target.value })} placeholder="Ej. Wisetek" className={inputClass} />)}
                {campo('Empresa', <input value={caso.empresa} onChange={(e) => actualizar({ empresa: e.target.value })} placeholder="Ej. Uber" className={inputClass} />)}
                {campo('Fecha de recolección', <input type="date" value={caso.fechaRecoleccion} onChange={(e) => actualizar({ fechaRecoleccion: e.target.value })} className={inputClass} />)}
                {campo('Project ID', <input value={caso.projectId} onChange={(e) => actualizar({ projectId: e.target.value })} placeholder="Ej. TRMA0116190" className={inputClass} />)}
                {campo('Orden del cliente', <input value={caso.ordenCliente} onChange={(e) => actualizar({ ordenCliente: e.target.value })} placeholder="Ej. ORD26876" className={inputClass} />)}
                <label className="block text-xs font-semibold text-slate-600 sm:col-span-2">
                  Dirección de recolección
                  <input value={caso.direccion} onChange={(e) => actualizar({ direccion: e.target.value })} placeholder="Dirección de recolección" className={inputClass} />
                </label>
              </div>
              {error && !recoleccionLista && <p className="mt-3 text-xs font-medium text-rose-600">{error}</p>}
              <button type="button" onClick={guardarRecoleccion} className="mt-4 min-h-11 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700">
                Guardar recolección
              </button>
            </section>

            {recoleccionLista && (
              <section ref={equiposRef} className="rounded-xl border border-slate-200 p-4">
                <h2 className="text-sm font-bold text-slate-900">Equipos</h2>
                <p className="mt-1 text-xs text-slate-500">Agregue una línea con la cantidad. Use Pistolear para capturar cada serie.</p>
                <div className="mt-3 grid gap-3 md:grid-cols-4 md:items-end">
                  <label className="block text-xs font-semibold text-slate-600">
                    Marca
                    <input value={linea.marca} list="ingreso-marcas" onChange={(e) => setLinea((prev) => ({ ...prev, marca: e.target.value, modelo: '' }))} placeholder="Ej. Dell" className={inputClass} />
                    <datalist id="ingreso-marcas">{marcas.map((marca) => <option key={marca} value={marca} />)}</datalist>
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    Modelo
                    <input value={linea.modelo} list="ingreso-modelos" onChange={(e) => setLinea((prev) => ({ ...prev, modelo: e.target.value }))} placeholder="Ej. Latitude 7430" className={inputClass} />
                    <datalist id="ingreso-modelos">{modelosDeMarca.map((item) => <option key={item.nombre} value={item.nombre} />)}</datalist>
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    Tipo de producto
                    <select value={linea.tipoProducto} onChange={(e) => setLinea((prev) => ({ ...prev, tipoProducto: e.target.value }))} className={inputClass}>
                      {TIPOS_PRODUCTO.map((tipo) => <option key={tipo} value={tipo}>{tipo}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-semibold text-slate-600">
                    Cantidad
                    <input value={linea.cantidad} inputMode="numeric" onChange={(e) => cambiarCantidad(e.target.value)} className={inputClass} />
                  </label>
                </div>
                <button type="button" onClick={agregarLinea} className="mt-3 min-h-11 rounded-lg border border-blue-600 px-4 text-sm font-semibold text-blue-700 hover:bg-blue-50">
                  Agregar equipos
                </button>

                <div className="mt-4 space-y-3">
                  {caso.lineas.length === 0 && <p className="text-sm text-slate-500">Todavía no hay equipos en esta orden.</p>}
                  {caso.lineas.map((item, index) => (
                    <article key={item.id} className="rounded-lg border border-slate-200 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-slate-900">
                          {index + 1}. {item.tipoProducto} · {item.marca} {item.modelo}
                          <span className="ml-2 text-xs font-medium text-slate-500">Cant. {item.cantidad}</span>
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPistolaId(item.id);
                              setPistolaTexto('');
                              setError('');
                            }}
                            className="min-h-9 rounded-lg border border-slate-900 px-3 text-xs font-semibold text-slate-900 hover:bg-slate-50"
                          >
                            Pistolear
                          </button>
                          <button type="button" onClick={() => quitarLinea(item.id)} className="text-xs font-semibold text-rose-600">Quitar</button>
                        </div>
                      </div>
                      <p className="mt-2 text-xs font-semibold text-slate-600">
                        Series {item.series.filter((serie) => serie.trim()).length} de {item.cantidad}
                      </p>
                      {pistolaId === item.id && (
                        <label className="mt-2 block text-xs font-semibold text-slate-600">
                          Serie
                          <input
                            ref={pistolaRef}
                            value={pistolaTexto}
                            onChange={(event) => setPistolaTexto(event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key !== 'Enter') return;
                              event.preventDefault();
                              registrarSerie(item.id, pistolaTexto);
                            }}
                            placeholder="Pistolee la serie y pulse Enter"
                            autoComplete="off"
                            className={inputClass}
                          />
                        </label>
                      )}
                      {item.series.some((serie) => serie.trim()) && (
                        <ul className="mt-2 flex flex-wrap gap-2">
                          {item.series.map((serie, serieIndex) =>
                            serie.trim() ? (
                              <li key={`${item.id}-${serieIndex}`} className="inline-flex min-h-8 items-center gap-2 rounded-full bg-slate-100 px-3 text-xs font-semibold text-slate-800">
                                {serie}
                                <button type="button" onClick={() => cambiarSerie(item.id, serieIndex, '')} className="text-slate-500 hover:text-rose-600" aria-label={`Quitar serie ${serie}`}>
                                  ×
                                </button>
                              </li>
                            ) : null,
                          )}
                        </ul>
                      )}
                    </article>
                  ))}
                </div>
                <p className="mt-3 text-xs font-semibold text-slate-600">Total de equipos: {totalPiezas}</p>
                {pendientes.length > 0 && (
                  <p className="mt-2 text-xs text-rose-700">
                    Faltan {pendientes.length} series por pistolear.
                  </p>
                )}
                {error && <p className="mt-3 text-xs font-medium text-rose-600">{error}</p>}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={() => guardarOrden(caso)} className="min-h-11 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700">
                    Guardar
                  </button>
                  <button type="button" onClick={() => eliminar(caso)} className="min-h-11 rounded-lg border border-rose-200 px-4 text-sm font-semibold text-rose-700 hover:bg-rose-50">
                    Eliminar
                  </button>
                </div>
              </section>
            )}

            <ReciboFirma caso={caso} />
          </>
        )}
      </div>
    </div>
  );
}
