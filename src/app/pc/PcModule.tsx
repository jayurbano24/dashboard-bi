'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Menu, X } from 'lucide-react';
import { BodegaCustodia } from './BodegaCustodia';
import { BorradoAuditoria } from './BorradoAuditoria';
import { CatalogosAtributos } from './CatalogosAtributos';
import { IngresoRecoleccion } from './IngresoRecoleccion';
import { leerDisposicion, pendientesBorrado } from './borrado-store';
import { leerCasos } from './ingreso-store';
import { hidratarPc, reiniciarPc } from './pc-remoto';

type PcVista =
  | 'ingreso'
  | 'bodega'
  | 'borrado'
  | 'disposicion'
  | 'taller'
  | 'partes'
  | 'bodega-listos'
  | 'ventas'
  | 'garantias'
  | 'catalogos';

type NavItem = {
  id: PcVista;
  label: string;
  badge: string;
};

type NavGroup = {
  title: string;
  items: NavItem[];
};

const NAV: NavGroup[] = [
  {
    title: 'Flujo operativo de activos',
    items: [
      { id: 'ingreso', label: '1. Ingreso', badge: '0' },
      { id: 'bodega', label: 'Bodega', badge: '0' },
      { id: 'borrado', label: '2. Borrado Seguro & Audit', badge: '0' },
      { id: 'disposicion', label: '4. Disposición Activos', badge: '0' },
      { id: 'taller', label: '4. Taller / Reparación', badge: '0' },
      { id: 'partes', label: 'Gestión de Partes / Repuestos', badge: '0' },
      { id: 'bodega-listos', label: '5. Bodega Listos', badge: '0' },
    ],
  },
  {
    title: 'Comercial & postventa',
    items: [
      { id: 'ventas', label: '6. Ventas y Facturación', badge: '0' },
      { id: 'garantias', label: '7. Recepción Garantías', badge: '0' },
    ],
  },
  {
    title: 'Parametrización',
    items: [{ id: 'catalogos', label: 'Catálogos y Atributos', badge: '0' }],
  },
];

const VISTAS: Record<PcVista, { title: string; detail: string; empty: string }> = {
  ingreso: {
    title: 'Ingreso',
    detail: 'Recolección del cliente, equipos y series. Cada caso recibe una orden PC consecutiva.',
    empty: 'No hay ingresos en cola.',
  },
  bodega: {
    title: 'Bodega',
    detail: 'Cinco bodegas: ingreso, scraps, harvesting, reparación y despacho.',
    empty: 'No hay equipos ingresados en bodega.',
  },
  borrado: {
    title: 'Borrado seguro y auditoría',
    detail: 'Suba uno o varios PDF. El activo pasa a Disposición y el archivo queda guardado en la base de datos.',
    empty: 'No hay activos en borrado seguro.',
  },
  disposicion: {
    title: 'Disposición de activos',
    detail: 'Activos que ya tienen el PDF de borrado guardado.',
    empty: 'No hay activos en disposición.',
  },
  taller: {
    title: 'Taller y reparación',
    detail: 'Equipos que pasan a diagnóstico o reparación antes de volver a bodega.',
    empty: 'No hay activos en taller.',
  },
  partes: {
    title: 'Gestión de partes y repuestos',
    detail: 'Partes asociadas al activo, sin mezclarlas con el serial principal.',
    empty: 'No hay partes pendientes de gestionar.',
  },
  'bodega-listos': {
    title: 'Bodega de listos',
    detail: 'Activos disponibles para venta o entrega.',
    empty: 'No hay activos listos en bodega.',
  },
  ventas: {
    title: 'Ventas y facturación',
    detail: 'Venta del activo y su vínculo con la factura comercial.',
    empty: 'No hay ventas ni facturas en esta etapa.',
  },
  garantias: {
    title: 'Recepción de garantías',
    detail: 'Ingreso de un activo que regresa por garantía.',
    empty: 'No hay garantías en recepción.',
  },
  catalogos: {
    title: 'Catálogos y atributos',
    detail: 'Alta y listado de marcas, modelos, SD, memoria, generaciones, pantallas y clasificación RECC C y F.',
    empty: '',
  },
};

function NavBadge({ value, active }: { value: string; active: boolean }) {
  return (
    <span
      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
        active ? 'bg-white/20 text-white' : 'bg-slate-800 text-sky-300'
      }`}
    >
      {value}
    </span>
  );
}

function SidebarNav({
  vista,
  conteos,
  onSelect,
}: {
  vista: PcVista;
  conteos: { bodega: number; borrado: number; disposicion: number };
  onSelect: (id: PcVista) => void;
}) {
  return (
    <nav className="flex flex-col gap-5 px-3 pb-6" aria-label="Flujo del módulo PC">
      {NAV.map((group) => (
        <div key={group.title}>
          <p className="mb-2 px-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
            {group.title}
          </p>
          <div className="flex flex-col gap-1">
            {group.items.map((item) => {
              const active = vista === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelect(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex min-h-11 items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`}
                >
                  <span className="leading-snug">{item.label}</span>
                  <NavBadge
                    value={
                      item.id === 'bodega'
                        ? String(conteos.bodega)
                        : item.id === 'borrado'
                          ? String(conteos.borrado)
                          : item.id === 'disposicion'
                            ? String(conteos.disposicion)
                            : item.badge
                    }
                    active={active}
                  />
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

function conteosPc() {
  return {
    bodega: leerCasos().filter((item) => item.guardado).length,
    borrado: pendientesBorrado().length,
    disposicion: leerDisposicion().length,
  };
}

export default function PcModule() {
  const [vista, setVista] = useState<PcVista>('ingreso');
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [conteos, setConteos] = useState(conteosPc);
  const [fase, setFase] = useState<'cargando' | 'listo' | 'error'>('cargando');
  const [fallo, setFallo] = useState('');
  const [intento, setIntento] = useState(0);
  const [avisoSync, setAvisoSync] = useState('');
  const [lineaPasada, setLineaPasada] = useState('');
  const [casoEditar, setCasoEditar] = useState<string | null>(null);
  const actual = VISTAS[vista];

  useEffect(() => {
    let vigente = true;
    setFase('cargando');
    setFallo('');
    reiniciarPc();
    void hidratarPc()
      .then(() => {
        if (!vigente) return;
        setConteos(conteosPc());
        setFase('listo');
      })
      .catch((error: unknown) => {
        if (!vigente) return;
        setFallo(error instanceof Error ? error.message : 'No se pudo leer la base de datos.');
        setFase('error');
      });
    return () => {
      vigente = false;
    };
  }, [intento]);

  useEffect(() => {
    const avisar = () => setAvisoSync('No se pudo guardar el último cambio en la base de datos.');
    window.addEventListener('pc-sync-error', avisar);
    return () => window.removeEventListener('pc-sync-error', avisar);
  }, []);

  useEffect(() => {
    const cargar = () => setConteos(conteosPc());
    cargar();
    window.addEventListener('pc-casos', cargar);
    window.addEventListener('pc-disposicion', cargar);
    return () => {
      window.removeEventListener('pc-casos', cargar);
      window.removeEventListener('pc-disposicion', cargar);
    };
  }, []);

  function seleccionar(id: PcVista) {
    if (id !== 'disposicion') setLineaPasada('');
    setVista(id);
    setMenuAbierto(false);
  }

  return (
    <div className="flex min-h-screen bg-slate-100 text-slate-900 font-sans antialiased">
      <aside className="sticky top-0 hidden h-screen w-72 shrink-0 flex-col overflow-y-auto bg-slate-950 md:flex">
        <div className="px-5 pb-3 pt-5">
          <p className="text-xs font-bold tracking-wide text-white">Módulo PC</p>
          <p className="text-[11px] text-slate-400">Activos, bodega y postventa</p>
        </div>
        <SidebarNav vista={vista} conteos={conteos} onSelect={seleccionar} />
      </aside>

      {menuAbierto && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button
            type="button"
            className="absolute inset-0 bg-slate-950/60"
            aria-label="Cerrar menú"
            onClick={() => setMenuAbierto(false)}
          />
          <aside className="relative flex h-full w-[min(100%,20rem)] flex-col overflow-y-auto bg-slate-950">
            <div className="flex items-center justify-between px-5 py-4">
              <p className="text-xs font-bold text-white">Módulo PC</p>
              <button
                type="button"
                onClick={() => setMenuAbierto(false)}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-slate-300 hover:bg-slate-800"
                aria-label="Cerrar menú"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <SidebarNav vista={vista} conteos={conteos} onSelect={seleccionar} />
          </aside>
        </div>
      )}

      <main className="min-w-0 flex-1 p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMenuAbierto(true)}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 md:hidden"
              aria-label="Abrir flujo de activos"
            >
              <Menu className="h-4 w-4" />
            </button>
            <Link
              href="/"
              className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Volver al Dashboard
            </Link>
          </div>
          <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Dashboard BI · PC</p>
        </div>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-blue-700">Módulo PC</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-slate-900">{actual.title}</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">{actual.detail}</p>

          {avisoSync && <p className="mt-3 text-sm font-semibold text-rose-600">{avisoSync}</p>}
          {vista === 'disposicion' && lineaPasada && (
            <p className="mt-3 text-sm font-semibold text-emerald-700">La línea {lineaPasada} pasó a Disposición de activos.</p>
          )}
          {fase === 'cargando' ? (
            <p className="mt-6 text-sm text-slate-500">Cargando los datos desde la base…</p>
          ) : fase === 'error' ? (
            <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-6">
              <p className="text-sm font-semibold text-rose-700">{fallo}</p>
              <button
                type="button"
                onClick={() => setIntento((valor) => valor + 1)}
                className="mt-3 min-h-11 rounded-lg bg-slate-900 px-3 text-sm font-semibold text-white"
              >
                Reintentar
              </button>
            </div>
          ) : vista === 'catalogos' ? (
            <CatalogosAtributos />
          ) : vista === 'ingreso' ? (
            <IngresoRecoleccion
              casoEditar={casoEditar}
              onCasoEditarConsumido={() => setCasoEditar(null)}
              onGuardado={() => seleccionar('bodega')}
            />
          ) : vista === 'bodega' ? (
            <BodegaCustodia
              onEditar={(casoId) => {
                setCasoEditar(casoId);
                seleccionar('ingreso');
              }}
            />
          ) : vista === 'borrado' ? (
            <BorradoAuditoria
              modo="borrado"
              onEnviado={(serie) => {
                setLineaPasada(serie);
                seleccionar('disposicion');
              }}
            />
          ) : vista === 'disposicion' ? (
            <BorradoAuditoria modo="disposicion" />
          ) : (
            <div className="mt-6 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center">
              <p className="text-sm font-semibold text-slate-700">{actual.empty}</p>
              <p className="mt-1 text-xs text-slate-500">La cola de esta etapa está en cero.</p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
