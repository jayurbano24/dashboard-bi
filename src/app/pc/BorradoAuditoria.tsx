'use client';

import { Fragment, useEffect, useState } from 'react';
import { RECC_COSMETICA, RECC_FUNCIONALIDAD } from './recc-grados';
import {
  agregarPdfs,
  completarInformes,
  enviarADisposicion,
  leerDisposicion,
  leerEvidencia,
  pendientesBorrado,
  validarPdfs,
  type ActivoDisposicion,
  type ActivoPc,
  type EvidenciaPdf,
} from './borrado-store';
import type { InformeDisco } from './leer-informe-pdf';

function tituloGrado(lista: readonly { codigo: string; titulo: string }[], codigo: string) {
  if (!codigo) return '—';
  const grado = lista.find((item) => item.codigo === codigo);
  return grado ? `${grado.codigo} · ${grado.titulo}` : codigo;
}

function tituloFlujo(codigo: string) {
  if (codigo === 'C') return 'C · Flujos controlados R2';
  if (codigo === 'U') return 'U · Flujos no restringidos';
  return '—';
}

function discoConDatos(unidad: InformeDisco) {
  return [unidad.serie, unidad.tamano, unidad.borrado, unidad.destruccion].some((campo) => campo.trim());
}

function InformeReporte({ pdf, onDescargar }: { pdf: EvidenciaPdf; onDescargar: () => void }) {
  const informe = pdf.informe;
  const discos = (informe?.discos ?? []).filter(discoConDatos);
  const celdas = informe
    ? [
        ['Batería', informe.bateria],
        ['Lote', informe.lote],
        ['Cargador', informe.cargador],
        ['Memoria', informe.memoria],
        ['Condición funcional', informe.condicionFuncional],
        ['Fecha de prueba', informe.fechaPrueba],
        ['Técnico', informe.tecnico],
        ['Comentarios', informe.comentarios],
        ['Valor remarket', informe.valorRemarket],
        ['Precio técnico', informe.precioTecnico],
        ['Tarifa de servicio', informe.tarifaServicio],
        ['Estado final', informe.estadoFinal],
        ['Serie del informe', informe.serie],
      ].filter(([, contenido]) => contenido.trim())
    : [];

  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-700">Reporte · {pdf.nombre}</p>
        <button
          type="button"
          onClick={onDescargar}
          className="min-h-9 rounded-lg border border-slate-900 px-3 text-xs font-semibold text-slate-900 hover:bg-white"
        >
          Descargar PDF
        </button>
      </div>
      {informe ? (
        <>
          {celdas.length > 0 && (
            <dl className="mt-3 space-y-2">
              {celdas.map(([etiqueta, contenido]) => (
                <div key={etiqueta}>
                  <dt className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{etiqueta}</dt>
                  <dd className="text-xs text-slate-900">{contenido}</dd>
                </div>
              ))}
            </dl>
          )}
          {discos.length > 0 && (
            <>
              <p className="mt-3 text-[10px] font-semibold uppercase tracking-wide text-slate-500">HDD Information</p>
              <div className="mt-1 grid gap-2 sm:grid-cols-2">
                {discos.map((unidad, indice) => (
                  <dl key={`${unidad.serie}-${indice}`} className="grid grid-cols-2 gap-2 rounded-md border border-slate-200 bg-white p-2">
                    <div className="col-span-2 text-[10px] font-semibold uppercase text-slate-500">HDD #{indice + 1}</div>
                    {([
                      ['Serie', unidad.serie],
                      ['Tamaño', unidad.tamano],
                      ['Wipe', unidad.borrado],
                      ['Destrucción', unidad.destruccion],
                    ] as const).filter(([, contenido]) => contenido.trim()).map(([etiqueta, contenido]) => (
                      <div key={etiqueta} className="min-w-0">
                        <dt className="text-[10px] font-semibold uppercase text-slate-500">{etiqueta}</dt>
                        <dd className="truncate text-xs" title={contenido}>{contenido}</dd>
                      </div>
                    ))}
                  </dl>
                ))}
              </div>
            </>
          )}
        </>
      ) : (
        <p className="mt-2 text-xs text-slate-500">El PDF queda guardado para descargarlo en este reporte.</p>
      )}
    </div>
  );
}

function peso(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function abrirPdf(id: string, nombre: string) {
  const blob = await leerEvidencia(id);
  if (!blob) return;
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombre;
  enlace.target = '_blank';
  enlace.rel = 'noopener';
  enlace.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function DatosActivo({ activo, compacto }: { activo: ActivoPc; compacto: boolean }) {
  return (
    <>
      <td className="whitespace-nowrap px-2 py-2 font-semibold text-slate-900">{activo.orden}</td>
      <td className="whitespace-nowrap px-2 py-2">{activo.cliente}</td>
      <td className="whitespace-nowrap px-2 py-2">{activo.empresa}</td>
      <td className="whitespace-nowrap px-2 py-2">{activo.equipo}</td>
      <td className="whitespace-nowrap px-2 py-2 font-medium">{activo.serie}</td>
      {!compacto && (
        <>
          <td className="whitespace-nowrap px-2 py-2">{tituloGrado(RECC_COSMETICA, activo.cosmetica)}</td>
          <td className="whitespace-nowrap px-2 py-2">{tituloGrado(RECC_FUNCIONALIDAD, activo.funcionalidad)}</td>
          <td className="whitespace-nowrap px-2 py-2">{tituloFlujo(activo.flujoR2)}</td>
        </>
      )}
    </>
  );
}

export function BorradoAuditoria({ modo, onEnviado }: { modo: 'borrado' | 'disposicion'; onEnviado?: (serie: string) => void }) {
  const [pendientes, setPendientes] = useState<ActivoPc[]>([]);
  const [enviados, setEnviados] = useState<ActivoDisposicion[]>([]);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState('');
  const [abiertos, setAbiertos] = useState<string[]>([]);

  useEffect(() => {
    const cargar = () => {
      setPendientes(pendientesBorrado());
      setEnviados(leerDisposicion());
    };
    cargar();
    if (modo === 'disposicion') void completarInformes();
    window.addEventListener('pc-casos', cargar);
    window.addEventListener('pc-disposicion', cargar);
    return () => {
      window.removeEventListener('pc-casos', cargar);
      window.removeEventListener('pc-disposicion', cargar);
    };
  }, [modo]);

  async function subir(activo: ActivoPc, lista: FileList | null, input: HTMLInputElement) {
    const archivos = Array.from(lista ?? []);
    input.value = '';
    const validacion = validarPdfs(archivos);
    if (validacion) {
      setError(validacion);
      return;
    }
    setError('');
    setOcupado(activo.id);
    try {
      if (modo === 'borrado') {
        await enviarADisposicion(activo, archivos);
        onEnviado?.(activo.serie || activo.orden);
      } else {
        await agregarPdfs(activo.id, archivos);
      }
    } catch {
      setError('No se pudieron guardar los PDF. Intente de nuevo.');
    } finally {
      setOcupado('');
    }
  }

  const filas = modo === 'borrado' ? pendientes : enviados;

  return (
    <div className="mt-6">
      <p className="text-xs text-slate-500">
        {modo === 'borrado'
          ? 'Suba el PDF. Al terminar, esa línea sale de esta lista y queda en Disposición de activos.'
          : 'Cada activo queda en una línea con la orden, el cliente, la empresa, el equipo y la serie.'}
      </p>
      {error && <p className="mt-3 text-sm font-semibold text-rose-600">{error}</p>}
      {filas.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center">
          <p className="text-sm font-semibold text-slate-700">
            {modo === 'borrado' ? 'No hay activos en borrado seguro.' : 'No hay activos en disposición.'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {modo === 'borrado'
              ? 'Los equipos guardados en Bodega de Ingreso aparecen aquí hasta que se sube su evidencia.'
              : 'Suba los PDF en Borrado seguro para que el activo llegue con sus datos.'}
          </p>
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-max min-w-full border-collapse text-left text-sm">
            <thead>
              <tr className="whitespace-nowrap border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-2 py-2 font-semibold">Orden</th>
                <th className="px-2 py-2 font-semibold">Cliente</th>
                <th className="px-2 py-2 font-semibold">Empresa</th>
                <th className="px-2 py-2 font-semibold">Equipo</th>
                <th className="px-2 py-2 font-semibold">Serie</th>
                {modo !== 'disposicion' && (
                  <>
                    <th className="px-2 py-2 font-semibold">Cosmética</th>
                    <th className="px-2 py-2 font-semibold">Funcionalidad</th>
                    <th className="px-2 py-2 font-semibold">R2</th>
                    <th className="px-2 py-2 font-semibold">PDF</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {filas.map((activo) => {
                const evidencias = modo === 'disposicion' ? (activo as ActivoDisposicion).evidencias : [];
                return (
                  <Fragment key={activo.id}>
                    <tr className="border-b border-slate-100">
                      <DatosActivo activo={activo} compacto={modo === 'disposicion'} />
                      {modo !== 'disposicion' && (
                      <td className="whitespace-nowrap px-2 py-2">
                        <div className="flex items-center gap-2">
                          {evidencias.map((pdf) => {
                            const abierto = abiertos.includes(pdf.id);
                            return (
                              <span key={pdf.id} className="inline-flex items-center gap-2">
                                <span className="text-xs font-semibold text-slate-800">{pdf.nombre}</span>
                                <span className="text-[11px] text-slate-500">{peso(pdf.tamano)}</span>
                                <button
                                  type="button"
                                  onClick={() => void abrirPdf(pdf.id, pdf.nombre)}
                                  className="inline-flex min-h-8 items-center rounded-lg border border-slate-900 px-2 text-[11px] font-semibold text-slate-900 hover:bg-slate-50"
                                >
                                  Descargar
                                </button>
                              </span>
                            );
                          })}
                        <label className="inline-flex min-h-8 shrink-0 cursor-pointer items-center rounded-lg border border-slate-900 px-3 text-xs font-semibold text-slate-900 hover:bg-slate-50">
                          {ocupado === activo.id ? (modo === 'borrado' ? 'Pasando…' : 'Guardando…') : modo === 'borrado' ? 'Subir PDF' : 'Agregar PDF'}
                          <input
                            type="file"
                            accept="application/pdf,.pdf"
                            multiple
                            disabled={ocupado === activo.id}
                            aria-label={`${modo === 'borrado' ? 'Subir PDF de' : 'Agregar PDF a'} ${activo.serie || activo.orden}`}
                            className="sr-only"
                            onChange={(event) => void subir(activo, event.target.files, event.target)}
                          />
                        </label>
                        </div>
                      </td>
                      )}
                    </tr>
                    {modo === 'disposicion' &&
                      evidencias.filter((pdf) => abiertos.includes(pdf.id)).map((pdf) => (
                        <tr key={`${pdf.id}-reporte`} className="border-b border-slate-100">
                          <td colSpan={9} className="px-2 pb-3">
                            <InformeReporte pdf={pdf} onDescargar={() => void abrirPdf(pdf.id, pdf.nombre)} />
                          </td>
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
