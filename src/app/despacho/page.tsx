'use client';

import * as XLSX from 'xlsx';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus,
  Trash2,
  FileText,
  CheckCircle,
  XCircle,
  Search,
  Printer,
  Barcode,
  Settings,
  AlertCircle,
  HelpCircle,
  Check,
  Smartphone,
  Filter,
  ArrowLeft,
  RefreshCw,
} from 'lucide-react';
import { defaultClaroMonthlyReportRange } from '@/lib/claro-guatemala-dates';
import {
  BAD_BD_BODEGA_SOURCE_LABEL,
  DTI_BODEGA_SOURCE_LABEL,
  LIFE_ONE_BODEGA_SOURCE_LABEL,
  type DespachoOrigenModo,
  isBodegaOrigenModo,
  isDispatchSourceBlocked,
} from '@/modules/despacho/orderry-dispatch-transitions';
import { anyIdentifierMatches, imeiSearchKeys, normalizeIdentifier } from '@/modules/despacho/imei-identifiers';

function bodegaOrigenEtiqueta(modo: DespachoOrigenModo): string | null {
  if (modo === 'dti_bodega') return DTI_BODEGA_SOURCE_LABEL;
  if (modo === 'bd_bodega') return BAD_BD_BODEGA_SOURCE_LABEL;
  if (modo === 'life_one_bodega') return LIFE_ONE_BODEGA_SOURCE_LABEL;
  return null;
}

// ─── CATÁLOGOS ────────────────────────────────────────────────────────────────

/** Fallbacks mientras carga el catálogo de Orderry */
const FALLBACK_BRANDS = ['Apple', 'Samsung', 'Xiaomi', 'Motorola', 'Huawei', 'Honor', 'ZTE', 'Tecno', 'Realme', 'TCL', 'Alcatel'];
const FALLBACK_TYPES = ['Smartphone', 'Tablet', 'Router MIFI', 'Smartwatch', 'Modem USB'];

/** Tipos de destino para el plan de devolución */
const TIPOS_DESTINO_PLAN = ['Operador', 'Retailer', 'Cliente Final', 'Nota de Crédito', 'Seguro'];

const SUCURSALES_DATA = {
  claro:   { direccion: 'N/A', contacto: 'N/A', cantPaquetesDisp: 'N/A', cantMaxPaquetes: 'N/A' },
  retail:  { direccion: 'N/A', contacto: 'N/A', cantPaquetesDisp: 'N/A', cantMaxPaquetes: 'N/A' },
  origen:  { direccion: 'N/A', contacto: 'N/A', cantPaquetesDisp: 'N/A', cantMaxPaquetes: 'N/A' },
};

const COURRIERS_LIST = ['--CURRIER--', 'DHL Express', 'FedEx Logística', 'Cargo Expreso', 'Mensajería TC'];
const ORIGENES_LIST = ['--ORIGEN--', 'Bodega Central Norte', 'Bodega de Retorno', 'Recepción Técnica Zona 9'];
const OPERADORES_LIST = [
  '--OPERADOR--',
  'OPERADOR',
  'DISTRIBUIDOR',
  'DISTRIBUIDOR-CLARO',
  'RETEILER',
  'CLIENTE FINAL',
];
const RETAILERS_LIST = ['--RETAIL--', 'Walmart Central', 'Tiendas Max Distelsa', 'La Curacao', 'Elektra Express'];



// ─── TIPOS ────────────────────────────────────────────────────────────────────

interface UnidadDespachada {
  imei: string;
  producto: string;
  marca: string;
  modelo: string;
  color?: string;
  tipoIngreso?: string;
  canalIngreso?: string;
  reparada?: boolean | null;
  grupo?: string;
  estado: string;
  agencia: string;
  ordenNumero?: string;
  orderId?: number | null;
  cliente?: string;
  telefono?: string;
  falla?: string;
  fechaEnvioTienda?: string;
  motivoNoAplica?: string;
  tecnico?: string;
  justificacionTiempo?: string;
  garantia?: string;
  tipoOrden?: string;
  serviciosObras?: string;
  created_at?: string | null;
  closed_at?: string | null;
}

interface PlanDevolucion {
  id: number;
  marca: string;
  modelo: string;
  tipo: string;
  agencia: string;
  cantidad: number;
  escaneados: number;
  series: string[];
}

interface Conduce {
  id: string;
  fecha: string;
  despachadoPor?: string;
  doa: boolean;
  courrier: string;
  numeroGuia: string;
  precinto: string;
  origen: string;
  operador: string;
  retail: string;
  dealer: string;
  sucursal: string;
  cantObjetivo: number;
  unidadesDespachadas: UnidadDespachada[];
  unidadesDevolver: PlanDevolucion[];
}

const DEFAULT_CONDUCE_NUM = 43;
const HISTORY_PAGE_SIZE = 20;

function getNumericConduce(id: string): number {
  const n = parseInt(String(id || '').replace(/\D/g, ''), 10);
  return Number.isNaN(n) ? 0 : n;
}

function buildNextConduceFromList(list: Conduce[]): string {
  const maxFromList = list.reduce((max, c) => Math.max(max, getNumericConduce(c.id)), 0);
  const next = Math.max(maxFromList, DEFAULT_CONDUCE_NUM) + 1;
  return `TCSAL-${String(next).padStart(4, '0')}`;
}

function buildNextConduceFromLatestId(latestConduceId: string | null): string {
  if (!latestConduceId) {
    return `TCSAL-${String(DEFAULT_CONDUCE_NUM + 1).padStart(4, '0')}`;
  }
  const next = Math.max(getNumericConduce(latestConduceId), DEFAULT_CONDUCE_NUM) + 1;
  return `TCSAL-${String(next).padStart(4, '0')}`;
}

interface AvailableOrder {
  imei: string;
  orderId: number | null;
  ordenNumero: string;
  marca: string;
  modelo: string;
  producto: string;
  estado: string;
  color: string;
  canalIngreso: string;
  tipoIngreso: string;
  cliente?: string;
  telefono?: string;
  falla?: string;
  serviciosObras?: string;
  tecnico?: string;
  fechaEnvioTienda?: string;
  motivoNoAplica?: string;
  fechaFacturacion?: string;
  folioPdv?: string;
  justificacionTiempo?: string;
  garantia?: string;
  tipoOrden?: string;
  modeloSap?: string;
}

type SucursalInfo = { direccion: string | number; contacto: string | number; cantPaquetesDisp: string | number; cantMaxPaquetes: string | number };
const SUCURSAL_VACIA: SucursalInfo = { direccion: 'undefined', contacto: 'undefined', cantPaquetesDisp: 'undefined', cantMaxPaquetes: 'undefined' };

/** Devuelve fecha y hora local formateada: "2026-05-21 · 14:35:08" */
function nowTimestamp(): string {
  const d = new Date();
  const fecha = d.toLocaleDateString('es-GT', { year: 'numeric', month: '2-digit', day: '2-digit' });
  const hora = d.toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  return `${fecha} · ${hora}`;
}

function formatHistoryDateTime(value: string): { date: string; time: string } {
  if (!value) return { date: '—', time: '' };

  const localizedMatch = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s*[·-]\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])\.?\s*m\.?$/i);
  if (localizedMatch) {
    const day = localizedMatch[1].padStart(2, '0');
    const month = localizedMatch[2].padStart(2, '0');
    const year = localizedMatch[3];
    let hour = Number(localizedMatch[4]);
    const minute = localizedMatch[5].padStart(2, '0');
    const meridiem = localizedMatch[6].toLowerCase();
    if (meridiem === 'p' && hour !== 12) hour += 12;
    if (meridiem === 'a' && hour === 12) hour = 0;
    return { date: `${day}/${month}/${year}`, time: `${String(hour).padStart(2, '0')}:${minute}` };
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return { date: value, time: '' };

  return {
    date: date.toLocaleDateString('es-GT', { day: '2-digit', month: '2-digit', year: 'numeric' }),
    time: date.toLocaleTimeString('es-GT', { hour: '2-digit', minute: '2-digit', hour12: false }),
  };
}

/**
 * Solo se permite despachar equipos cuyo estado esté en el grupo "Entrega"
 * de Orderry (estados PARA DEVOLVER, NOTA DE CREDITO VALIDACION SAP y ESCALADA PARA NC).
 * Cualquier otro estado — En progreso, Pendiente, Listo, Nuevo, Ganado — queda bloqueado.
 */
function isEstadoBloqueado(estado: string, modo: DespachoOrigenModo = 'entrega'): boolean {
  return isDispatchSourceBlocked(estado, modo);
}

/** Color del badge de estado basado en el nombre real de Orderry */
function estadoBadgeClass(estado: string): string {
  const s = estado.toUpperCase();
  if (s.includes('DEVOL') || s.includes('RETIR')) return 'bg-amber-100 text-amber-800 border border-amber-400';
  if (s.includes('NOTA') || s.includes('CREDITO')) return 'bg-red-100 text-red-800';
  if (s.includes('REPARAD') || s.includes('TERMINAD')) return 'bg-emerald-100 text-emerald-800';
  if (s.includes('ENTREGADO')) return 'bg-blue-100 text-blue-800';
  if (s.includes('ARCHIV') || s.includes('CANCEL')) return 'bg-slate-200 text-slate-600';
  return 'bg-slate-100 text-slate-700';
}

// ─── COMPONENTE PRINCIPAL ─────────────────────────────────────────────────────

export default function DespachoPagina() {
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [authAllowed, setAuthAllowed] = useState(false);
  const [showApiSettings, setShowApiSettings] = useState(false);
  const [syncingAgencies, setSyncingAgencies] = useState(false);
  const [syncingOrderryFields, setSyncingOrderryFields] = useState(false);
  const [syncingHistorialBackfill, setSyncingHistorialBackfill] = useState(false);
  const [historialBackfillProgress, setHistorialBackfillProgress] = useState<{
    inserted: number;
    pending: number | null;
    batch: number;
  } | null>(null);
  const [orderrySyncProgress, setOrderrySyncProgress] = useState<{
    updated: number;
    pending: number | null;
    batch: number;
  } | null>(null);

  const handleSyncAgencies = async () => {
    setSyncingAgencies(true);
    try {
      const res = await fetch('/api/despacho/sync-agencies', { method: 'POST', cache: 'no-store' });
      const data = await res.json();
      if (data.ok) {
        showNotification(`✅ ${data.synced ?? 0} agencias sincronizadas en Supabase.`);
      } else {
        showNotification(data.error || 'Error al sincronizar agencias.', 'error');
      }
    } catch {
      showNotification('Error al conectar con sync-agencies.', 'error');
    } finally {
      setSyncingAgencies(false);
    }
  };

  const handleHistorialBackfill = async () => {
    if (syncingHistorialBackfill) return;
    setSyncingHistorialBackfill(true);
    setHistorialBackfillProgress({ inserted: 0, pending: null, batch: 0 });

    let totalInserted = 0;
    let batch = 0;
    const maxBatches = 50;

    try {
      showNotification(
        'Registrando estado actual en historial (1 fecha por orden). Las demás fechas se llenan con el webhook.',
        'info',
      );

      while (batch < maxBatches) {
        batch += 1;
        const res = await fetch('/api/despacho/historial-backfill', { cache: 'no-store' });
        const data = await res.json();

        if (!res.ok || data.error) {
          showNotification(data.error || 'Error en backfill de historial.', 'error');
          break;
        }

        totalInserted += Number(data.inserted ?? 0);
        const pending = typeof data.pending === 'number' ? data.pending : 0;
        setHistorialBackfillProgress({ inserted: totalInserted, pending, batch });

        if (pending === 0) {
          showNotification(
            totalInserted > 0
              ? `✅ Historial actualizado: ${totalInserted} órdenes registradas.`
              : '✅ Todas las órdenes ya tienen fecha de estado actual en historial.',
          );
          break;
        }

        await new Promise((r) => setTimeout(r, 500));
      }

      if (batch >= maxBatches) {
        showNotification(
          `Lote máximo alcanzado (${totalInserted} órdenes). Pulse de nuevo para continuar.`,
          'error',
        );
      }

      if (activeTab === 'reporte') {
        loadReport();
      }
    } catch {
      showNotification('Error de red al registrar historial de estados.', 'error');
    } finally {
      setSyncingHistorialBackfill(false);
    }
  };

  const handleSyncOrderryFields = async () => {
    if (syncingOrderryFields) return;
    setSyncingOrderryFields(true);
    setOrderrySyncProgress({ updated: 0, pending: null, batch: 0 });

    let totalUpdated = 0;
    let batch = 0;
    const maxBatches = 60;

    try {
      showNotification('Sincronizando campos desde Orderry (POP, Color, PDV, fechas…)…', 'info');

      while (batch < maxBatches) {
        batch += 1;
        const res = await fetch('/api/despacho/backfill', { cache: 'no-store' });
        const data = await res.json();

        if (!res.ok || data.error) {
          showNotification(data.error || 'Error en sincronización Orderry.', 'error');
          break;
        }

        totalUpdated += Number(data.updated ?? 0);
        const pending = typeof data.pending === 'number' ? data.pending : 0;
        setOrderrySyncProgress({ updated: totalUpdated, pending, batch });

        if (pending === 0 && (data.updated ?? 0) === 0) {
          showNotification(
            totalUpdated > 0
              ? `✅ Sincronización completa: ${totalUpdated} filas actualizadas desde Orderry.`
              : '✅ Todos los campos ya están sincronizados con Orderry.',
          );
          break;
        }

        if (pending === 0) {
          showNotification(`✅ Sincronización completa: ${totalUpdated} filas actualizadas desde Orderry.`);
          break;
        }

        await new Promise((r) => setTimeout(r, 400));
      }

      if (batch >= maxBatches) {
        showNotification(
          `Lote máximo alcanzado (${totalUpdated} filas). Ejecute de nuevo para continuar.`,
          'error',
        );
      }

      if (activeTab === 'reporte') {
        loadReport();
      }
    } catch {
      showNotification('Error de red al sincronizar campos desde Orderry.', 'error');
    } finally {
      setSyncingOrderryFields(false);
    }
  };

  // Conduces
  const [conduces, setConduces] = useState<Conduce[]>([]);
  const [activeTab, setActiveTab] = useState<'despacho' | 'historial' | 'reporte' | 'sap'>('despacho');
  const [selectedConduce, setSelectedConduce] = useState<Conduce | null>(null);
  const [conducePage, setConducePage] = useState(1);
  const CONDUCE_PAGE_SIZE = 10;
  const [searchTerm, setSearchTerm] = useState('');

  // --- Report Engine States ---
  const [reportStartDate, setReportStartDate] = useState(() => defaultClaroMonthlyReportRange().startDate);
  const [reportEndDate, setReportEndDate] = useState(() => defaultClaroMonthlyReportRange().endDate);
  const [reportSearchTerm, setReportSearchTerm] = useState('');
  const [reportDealer, setReportDealer] = useState('ALL');
  const [reportCourrier, setReportCourrier] = useState('ALL');
  const [reportMarca, setReportMarca] = useState('ALL');
  const [reportDoa, setReportDoa] = useState('ALL');
  const [reportTemplate, setReportTemplate] = useState('TCW_MASTER');
  const [reportClaroSource, setReportClaroSource] = useState<'ordery_master' | 'conduce'>('ordery_master');
  const [reportRegion, setReportRegion] = useState<'TODOS' | 'GAM' | 'NO GAM'>('TODOS');
  const [reportRows, setReportRows] = useState<any[]>([]);
  const [reportHint, setReportHint] = useState('');
  const [reportClaroMeta, setReportClaroMeta] = useState<{
    claroOrders?: number;
    ordersWithRelevantMovementInRange?: number;
    ordersWithMovementAllChannelsInRange?: number;
  } | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportNetworkError, setReportNetworkError] = useState<string | null>(null);
  const [reportPage, setReportPage] = useState(1);
  const reportPageSize = 25;

  // --- SAP Equipment States ---
  const [sapImei, setSapImei] = useState('');
  const [sapAgencia, setSapAgencia] = useState('');
  const [sapDocumento, setSapDocumento] = useState('');
  const [sapMarca, setSapMarca] = useState('');
  const [sapModelo, setSapModelo] = useState('');
  const [sapGuia, setSapGuia] = useState('');
  const [sapMaterial, setSapMaterial] = useState('');
  const [sapOrdenServicio, setSapOrdenServicio] = useState('');
  const [sapEstatus, setSapEstatus] = useState('');
  const [sapFechaAceptado, setSapFechaAceptado] = useState('');
  const sapImeiTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [sapDia, setSapDia] = useState(new Date().toISOString().slice(0, 10));
  const [sapComentario, setSapComentario] = useState('ACEPTADO');
  const [sapLoading, setSapLoading] = useState(false);
  const [sapMessage, setSapMessage] = useState({ text: '', type: '' });
  /** true = encontrado en Orderry; false = no encontrado o error; null = sin consulta aún */
  const [sapFoundInOrderry, setSapFoundInOrderry] = useState<boolean | null>(null);
  const [sapBatchList, setSapBatchList] = useState<any[]>([]);
  /** Editable salvo cuando Orderry confirmó el equipo (found=true). */
  const sapMarcaModeloEditable = sapFoundInOrderry !== true;
  const [sapHistoryList, setSapHistoryList] = useState<any[]>([]);
  const [sapHistorySearch, setSapHistorySearch] = useState('');
  const [sapHistoryLoading, setSapHistoryLoading] = useState(false);
  const [sapHistoryStartDate, setSapHistoryStartDate] = useState('');
  const [sapHistoryEndDate, setSapHistoryEndDate] = useState('');
  const [sapHistoryPage, setSapHistoryPage] = useState(1);
  const [sapHistorySelectedIds, setSapHistorySelectedIds] = useState<Set<string>>(new Set());
  const SAP_HISTORY_PAGE_SIZE = 17;

  // Formulario conduce
  const [conduceNum, setConduceNum] = useState('TCSAL-0043');
  const [doa, setDoa] = useState(false);
  const [origenDespachoModo, setOrigenDespachoModo] = useState<DespachoOrigenModo>('entrega');
  const [courrier, setCourrier] = useState('--CURRIER--');
  const [numeroGuia, setNumeroGuia] = useState('');
  const [precinto, setPrecinto] = useState('');
  const [origen, setOrigen] = useState('--ORIGEN--');
  const [operador, setOperador] = useState('--OPERADOR--');
  const [retail, setRetail] = useState('--RETAIL--');
  const [dealer, setDealer] = useState('');
  const [sucursal, setSucursal] = useState('');
  const [sucursalInfo, setSucursalInfo] = useState<SucursalInfo>(SUCURSAL_VACIA);

  // Pistoleo
  const imeiRef = useRef<HTMLInputElement>(null);
  const ordenRef = useRef<HTMLInputElement>(null);
  const [imeiInput, setImeiInput] = useState('');
  const [ordenInput, setOrdenInput] = useState('');
  const [scanLoading, setScanLoading] = useState(false);
  const [unidadesDespachadas, setUnidadesDespachadas] = useState<UnidadDespachada[]>([]);

  // Planes devolución
  const [unidadesDevolver, setUnidadesDevolver] = useState<PlanDevolucion[]>([]);
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [activePlanId, setActivePlanId] = useState<number | null>(null);
  const [planMarca, setPlanMarca] = useState(FALLBACK_BRANDS[0]);
  const [planModelo, setPlanModelo] = useState('');
  const [planTipo, setPlanTipo] = useState(FALLBACK_TYPES[0]);
  const [planTipoDestino, setPlanTipoDestino] = useState(TIPOS_DESTINO_PLAN[0]);
  const [planCantidad, setPlanCantidad] = useState(1);

  // Catálogo Orderry (cargado en background)
  const [catalogBrands, setCatalogBrands] = useState<string[]>(FALLBACK_BRANDS);
  const [catalogModelsByBrand, setCatalogModelsByBrand] = useState<Record<string, string[]>>({});
  const [catalogTypes, setCatalogTypes] = useState<string[]>(FALLBACK_TYPES);
  const [catalogLoading, setCatalogLoading] = useState(true);

  // Directorio ORIGEN (Agencias)
  const [originsList, setOriginsList] = useState<string[]>([]);
  const [extraOrigins, setExtraOrigins] = useState<string[]>([]);
  const [showAddOrigin, setShowAddOrigin] = useState(false);
  const [newOriginInput, setNewOriginInput] = useState('');

  // Feedback
  const [scanMessage, setScanMessage] = useState({ text: '', type: '' });
  const [notificacion, setNotificacion] = useState<{ message: string; type: string } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [authRole, setAuthRole] = useState<string | null>(null);
  const [dispatchUserName, setDispatchUserName] = useState('Usuario no identificado');

  // Disponibles para despachar (filtro por Tipo + Canal de Ingreso)
  const [availableOrders, setAvailableOrders] = useState<AvailableOrder[]>([]);
  const [availableLoading, setAvailableLoading] = useState(false);
  const [bodegaInventarioTotal, setBodegaInventarioTotal] = useState<number | null>(null);
  const [bodegaInventarioParcial, setBodegaInventarioParcial] = useState(false);

  const mountedRef = useRef(false);

  const loadConducesFromServer = async (page = 1, forceSearchTerm?: string) => {
    const activeSearch = typeof forceSearchTerm === 'string' ? forceSearchTerm : searchTerm;
    setHistoryLoading(true);
    try {
      const res = await fetch(`/api/despacho/save-sheet?page=${page}&pageSize=${HISTORY_PAGE_SIZE}&searchTerm=${encodeURIComponent(activeSearch)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'No se pudo cargar historial de Supabase.');
      }

      const list: Conduce[] = Array.isArray(data?.items) ? data.items : [];
      setConduces(list);
      setHistoryPage(Number(data?.page || page));
      setHistoryTotal(Number(data?.total || 0));
      setConduceNum(buildNextConduceFromLatestId(data?.latestConduceId ? String(data.latestConduceId) : null));
      localStorage.setItem('dispatch_conduces_v4', JSON.stringify(list));
    } catch {
      try {
        const s = localStorage.getItem('dispatch_conduces_v4');
        const list: Conduce[] = s ? JSON.parse(s) : [];
        setConduces(list);
        setHistoryPage(1);
        setHistoryTotal(list.length);
        setConduceNum(buildNextConduceFromList(list));
      } catch {
        setHistoryPage(1);
        setHistoryTotal(0);
        setConduceNum(`TCSAL-${String(DEFAULT_CONDUCE_NUM + 1).padStart(4, '0')}`);
      }
    } finally {
      setHistoryLoading(false);
    }
  };

  const isClaroOrderryMasterReport = () =>
    reportTemplate === 'PLANTILLA_CLARO_MENSUAL' && reportClaroSource === 'ordery_master';

  const loadReport = async () => {
    let effectiveStart = reportStartDate;
    let effectiveEnd = reportEndDate;
    if (isClaroOrderryMasterReport() && (!effectiveStart.trim() || !effectiveEnd.trim())) {
      const d = defaultClaroMonthlyReportRange();
      effectiveStart = d.startDate;
      effectiveEnd = d.endDate;
      setReportStartDate(d.startDate);
      setReportEndDate(d.endDate);
    }

    setReportLoading(true);
    setReportNetworkError(null);
    try {
      const params = new URLSearchParams();
      if (effectiveStart) params.append('startDate', effectiveStart);
      if (effectiveEnd) params.append('endDate', effectiveEnd);
      if (reportSearchTerm) params.append('searchTerm', reportSearchTerm);
      if (reportDealer !== 'ALL') params.append('dealer', reportDealer);
      if (reportCourrier !== 'ALL') params.append('courrier', reportCourrier);
      if (reportMarca !== 'ALL') params.append('marca', reportMarca);
      if (reportDoa !== 'ALL') params.append('doa', reportDoa);
      if (reportTemplate) params.append('template', reportTemplate);
      if (reportRegion) params.append('region', reportRegion);
      if (reportTemplate === 'PLANTILLA_CLARO_MENSUAL' && reportClaroSource === 'ordery_master') {
        params.append('source', 'ordery_master');
      }

      const res = await fetch(`/api/despacho/report?${params.toString()}`, { cache: 'no-store' });
      const raw = await res.text();
      let data: {
        ok?: boolean;
        rows?: unknown;
        hint?: unknown;
        error?: string;
        meta?: {
          timelineCapture?: { capturedOrders?: number; skippedNoSession?: boolean };
          claroOrders?: number;
          ordersWithRelevantMovementInRange?: number;
          ordersWithMovementAllChannelsInRange?: number;
          dataSource?: string;
        };
      } = {};
      try {
        data = raw ? JSON.parse(raw) : {};
      } catch {
        showNotification(
          `El servidor respondió ${res.status} con una página HTML. Vuelve a cargar el reporte.`,
          'error',
        );
        return;
      }
      if (!res.ok) {
        setReportNetworkError(
          data.error
            ? `El servidor respondió con error (${res.status}): ${data.error}`
            : `El servidor respondió con error (${res.status}).`,
        );
        showNotification(data.error || `Error al cargar reporte (${res.status}).`, 'error');
        return;
      }

      if (data.ok && Array.isArray(data.rows)) {
        setReportRows(data.rows);
        setReportHint(typeof data.hint === 'string' ? data.hint : '');
        if (
          reportTemplate === 'PLANTILLA_CLARO_MENSUAL' &&
          reportClaroSource === 'ordery_master' &&
          data.meta
        ) {
          setReportClaroMeta({
            claroOrders: data.meta.claroOrders,
            ordersWithRelevantMovementInRange: data.meta.ordersWithRelevantMovementInRange,
            ordersWithMovementAllChannelsInRange: data.meta.ordersWithMovementAllChannelsInRange,
          });
        } else {
          setReportClaroMeta(null);
        }
        setReportPage(1);
        if (data.rows.length === 0 && data.hint) {
          setReportHint(typeof data.hint === 'string' ? data.hint : '');
          showNotification(String(data.hint), 'error');
        } else if (data.meta?.timelineCapture?.skippedNoSession && data.hint) {
          showNotification(String(data.hint), 'error');
        } else if ((data.meta?.timelineCapture?.capturedOrders ?? 0) > 0 && data.hint) {
          showNotification(String(data.hint), 'success');
        }
      } else {
        setReportHint('');
        setReportNetworkError(data.error || 'Error al cargar reporte.');
        showNotification(data.error || 'Error al cargar reporte.', 'error');
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const isFetchFailure =
        (err instanceof TypeError && message === 'Failed to fetch') ||
        /failed to fetch|networkerror|load failed/i.test(message);
      const friendly = isFetchFailure
        ? 'No se pudo contactar al servidor. Verifique que npm run dev esté activo y su conexión; luego reintente. Se conserva el último resultado cargado.'
        : message || 'Error de red al cargar reporte.';
      setReportNetworkError(friendly);
      showNotification(friendly, 'error');
    } finally {
      setReportLoading(false);
    }
  };

  const exportReportToCsv = async () => {
    let effectiveStart = reportStartDate;
    let effectiveEnd = reportEndDate;
    if (isClaroOrderryMasterReport() && (!effectiveStart.trim() || !effectiveEnd.trim())) {
      const d = defaultClaroMonthlyReportRange();
      effectiveStart = d.startDate;
      effectiveEnd = d.endDate;
    }

    if (!reportRows.length && reportTemplate !== 'PLANTILLA_CLARO_MENSUAL') {
      showNotification('No hay datos para exportar. Genere el reporte primero.', 'error');
      return;
    }

    const params = new URLSearchParams();
    if (effectiveStart) params.append('startDate', effectiveStart);
    if (effectiveEnd) params.append('endDate', effectiveEnd);
    if (reportSearchTerm) params.append('searchTerm', reportSearchTerm);
    if (reportDealer !== 'ALL') params.append('dealer', reportDealer);
    if (reportCourrier !== 'ALL') params.append('courrier', reportCourrier);
    if (reportMarca !== 'ALL') params.append('marca', reportMarca);
    if (reportDoa !== 'ALL') params.append('doa', reportDoa);
    if (reportTemplate) params.append('template', reportTemplate);
    if (reportRegion) params.append('region', reportRegion);
    if (reportTemplate === 'PLANTILLA_CLARO_MENSUAL' && reportClaroSource === 'ordery_master') {
      params.append('source', 'ordery_master');
    }
    params.append('format', 'xlsx');

    try {
      const res = await fetch(`/api/despacho/report?${params.toString()}`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        const errText = await res.text();
        let message = `Exportación falló (${res.status}).`;
        try {
          const parsed = JSON.parse(errText) as { error?: string };
          if (parsed.error) message = parsed.error;
        } catch {
          /* HTML error page */
        }
        showNotification(message, 'error');
        return;
      }
      const blob = await res.blob();
      const dispo = res.headers.get('Content-Disposition') ?? '';
      const match = /filename="([^"]+)"/i.exec(dispo);
      const filename = match?.[1] ?? `Reporte_${reportTemplate}_${effectiveEnd || 'export'}.xlsx`;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      showNotification('Archivo descargado. Fechas en hora Guatemala (GT).', 'success');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      showNotification(message || 'Error de red al exportar.', 'error');
    }
  };

  const loadSapHistory = async () => {
    setSapHistoryLoading(true);
    try {
      const params = new URLSearchParams();
      if (sapHistoryStartDate) params.append('startDate', sapHistoryStartDate);
      if (sapHistoryEndDate) params.append('endDate', sapHistoryEndDate);
      if (sapHistorySearch) params.append('searchTerm', sapHistorySearch);

      const res = await fetch(`/api/despacho/sap?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (data.ok && Array.isArray(data.rows)) {
        setSapHistoryList(data.rows);
        setSapHistoryPage(1);
        setSapHistorySelectedIds(new Set());
      } else {
        showNotification(data.error || 'Error al cargar historial SAP.', 'error');
      }
    } catch (err: any) {
      showNotification(err?.message || 'Error de red al cargar historial SAP.', 'error');
    } finally {
      setSapHistoryLoading(false);
    }
  };

  async function checkSapImeiDuplicado(imei: string): Promise<{
    duplicate: boolean;
    equipo: { agencia?: string; dia?: string; marca?: string; modelo?: string; imeiFisico?: string } | null;
  }> {
    const res = await fetch(
      `/api/despacho/sap?checkDuplicate=1&imei=${encodeURIComponent(imei.trim())}`,
      { cache: 'no-store' },
    );
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'No se pudo validar duplicado en SAP.');
    }
    return { duplicate: Boolean(data.duplicate), equipo: data.equipo ?? null };
  }

  const resetSapUnitForm = () => {
    setSapImei('');
    setSapAgencia('');
    setSapDocumento('');
    setSapMarca('');
    setSapModelo('');
    setSapGuia('');
    setSapMaterial('');
    setSapOrdenServicio('');
    setSapEstatus('');
    setSapFechaAceptado('');
    setSapDia(new Date().toISOString().slice(0, 10));
    setSapComentario('ACEPTADO');
    setSapMessage({ text: '', type: '' });
    setSapFoundInOrderry(null);
    if (sapImeiTimeoutRef.current) clearTimeout(sapImeiTimeoutRef.current);
  };

  const handleLookupSapImei = async (imei: string) => {
    const clean = imei.trim();
    if (!clean) return;
    setSapLoading(true);
    setSapMessage({ text: 'Buscando en Orderry...', type: 'info' });

    try {
      const dupCheck = await checkSapImeiDuplicado(clean);
      if (dupCheck.duplicate) {
        setSapFoundInOrderry(null);
        setSapMessage({
          text: `IMEI duplicado en Registro Histórico SAP (${dupCheck.equipo?.agencia || 'SAP'} · ${dupCheck.equipo?.dia || '—'}).`,
          type: 'error',
        });
        return;
      }

      const result = await lookupImei(clean);
      if (result.found) {
        setSapFoundInOrderry(true);
        setSapMessage({ text: `✓ Encontrado: ${result.marca} ${result.modelo} (Estatus: ${result.rawStatus || result.estadoGanado})`, type: 'success' });
        setSapMarca(result.marca || '');
        setSapModelo(result.modelo || '');
        setSapAgencia(result.canalIngreso && result.canalIngreso !== 'N/A' ? result.canalIngreso : '');
        setSapOrdenServicio(result.ordenNumero || '');
        setSapEstatus(result.rawStatus || result.estadoGanado || '');
        setSapFechaAceptado(result.created_at ? new Date(result.created_at).toISOString().slice(0, 10) : '');
      } else {
        setSapFoundInOrderry(false);
        setSapMessage({
          text: 'IMEI no encontrado en Orderry. Complete Marca y Modelo manualmente.',
          type: 'error',
        });
        setSapMarca('');
        setSapModelo('');
        setSapOrdenServicio('');
        setSapEstatus('');
        setSapFechaAceptado('');
      }
    } catch (err: any) {
      setSapFoundInOrderry(false);
      setSapMarca('');
      setSapModelo('');
      setSapOrdenServicio('');
      setSapEstatus('');
      setSapFechaAceptado('');
      setSapMessage({ text: `Error: ${err.message}`, type: 'error' });
    } finally {
      setSapLoading(false);
    }
  };

  const addSapToBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sapImei.trim()) { showNotification('Ingrese el IMEI.', 'error'); return; }
    if (sapLoading) { showNotification('Espere la consulta a Orderry.', 'error'); return; }
    if (sapFoundInOrderry === null && sapImei.trim().length >= 14) {
      showNotification('Espere el resultado de Orderry antes de agregar.', 'error');
      return;
    }
    if (!sapMaterial.trim()) { showNotification('El campo Material SAP es obligatorio.', 'error'); return; }

    const foundInOrderry = sapFoundInOrderry === true;
    if (!foundInOrderry && (!sapMarca.trim() || !sapModelo.trim())) {
      if (sapFoundInOrderry === null) setSapFoundInOrderry(false);
      setSapMessage({ text: 'Complete Marca y Modelo manualmente.', type: 'error' });
      showNotification('Ingrese Marca y Modelo manualmente (equipo no encontrado en Orderry).', 'error');
      return;
    }
    if (foundInOrderry && (!sapMarca.trim() || !sapModelo.trim())) {
      showNotification('Espere la consulta Orderry o ingrese Marca y Modelo.', 'error');
      return;
    }

    const item = {
      agencia: sapAgencia.trim() || 'Sin Agencia',
      imeiFisico: sapImei.trim(),
      noDocumento: sapDocumento.trim() || 'N/A',
      material: sapMaterial.trim() || 'N/A',
      marca: sapMarca.trim(),
      modelo: sapModelo.trim(),
      guia: sapGuia.trim() || 'N/A',
      dia: sapDia,
      orderryStatus: foundInOrderry ? 'paso por sistemas' : 'no paso por sistemas',
      foundInOrderry,
      comentario: sapComentario.trim() || 'ACEPTADO',
      ordenServicio: sapOrdenServicio.trim() || 'N/A',
      estatusOrderry: sapEstatus.trim() || 'N/A',
      fechaAceptadoOrderry: sapFechaAceptado.trim() || 'N/A',
      razonNoOrderry: foundInOrderry ? undefined : 'No encontrado en Orderry',
    };

    if (sapBatchList.some((b) => b.imeiFisico === item.imeiFisico)) {
      showNotification('Este IMEI ya está en el lote actual.', 'error');
      return;
    }

    try {
      const dupCheck = await checkSapImeiDuplicado(item.imeiFisico);
      if (dupCheck.duplicate) {
        const ref = dupCheck.equipo;
        setSapMessage({
          text: `IMEI duplicado en Registro Histórico SAP (${ref?.agencia || 'SAP'} · ${ref?.dia || '—'}).`,
          type: 'error',
        });
        showNotification('Este IMEI ya está registrado en el Historial SAP.', 'error');
        return;
      }
    } catch (err: any) {
      showNotification(err?.message || 'No se pudo validar duplicado.', 'error');
      return;
    }

    setSapBatchList((prev) => [...prev, item]);
    resetSapUnitForm();
    showNotification('Equipo agregado al lote.');
  };

  const saveSapBatch = async () => {
    if (sapBatchList.length === 0) { showNotification('Agregue al menos un equipo al lote.', 'error'); return; }
    setIsSaving(true);
    try {
      const resolvedMaterial = sapMaterial.trim() || sapBatchList[0]?.material || '';
      const payload = {
        material: resolvedMaterial,
        fechaAceptacion: sapBatchList[0]?.dia || new Date().toISOString().slice(0, 10),
        equipos: sapBatchList.map(eq => ({
          ...eq,
          material: (eq.material && eq.material !== 'N/A') ? eq.material : resolvedMaterial,
          fechaAceptacion: eq.dia,
          razonNoOrderry: eq.foundInOrderry ? undefined : (eq.razonNoOrderry || 'No aplica'),
        })),
      };

      const res = await fetch('/api/despacho/sap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        showNotification(`Lote de ${data.count} equipo(s) SAP guardado en Supabase.`);
        setSapBatchList([]);
        resetSapUnitForm();
        loadSapHistory();
      } else {
        showNotification(data.error || 'Error al guardar lote SAP.', 'error');
      }
    } catch (err: any) {
      showNotification(err.message || 'Error de conexión.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const deleteSapHistoryRecord = async (id: string) => {
    if (!confirm('¿Seguro que deseas eliminar este registro SAP de Supabase?')) return;
    try {
      const res = await fetch(`/api/despacho/sap?id=${id}`, { method: 'DELETE' });
      if (res.ok) {
        showNotification('Registro SAP eliminado.');
        loadSapHistory();
      } else {
        const data = await res.json();
        showNotification(data.error || 'Error al eliminar.', 'error');
      }
    } catch {
      showNotification('Error de conexión.', 'error');
    }
  };

  const sapHistoryTotalPages = Math.max(1, Math.ceil(sapHistoryList.length / SAP_HISTORY_PAGE_SIZE));
  const sapHistoryPaginaInicio = (sapHistoryPage - 1) * SAP_HISTORY_PAGE_SIZE;
  const sapHistoryPaginaRows = sapHistoryList.slice(
    sapHistoryPaginaInicio,
    sapHistoryPaginaInicio + SAP_HISTORY_PAGE_SIZE,
  );

  const sapHistoryTodosSeleccionados =
    sapHistoryList.length > 0 && sapHistoryList.every((r) => sapHistorySelectedIds.has(r.id));

  function toggleSapHistorySelectAll(checked: boolean) {
    if (checked) {
      setSapHistorySelectedIds(new Set(sapHistoryList.map((r) => r.id)));
    } else {
      setSapHistorySelectedIds(new Set());
    }
  }

  function toggleSapHistoryRow(id: string, checked: boolean) {
    setSapHistorySelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  useEffect(() => {
    if (sapHistoryPage > sapHistoryTotalPages) {
      setSapHistoryPage(sapHistoryTotalPages);
    }
  }, [sapHistoryPage, sapHistoryTotalPages]);

  const exportSapToExcel = () => {
    const rowsToExport =
      sapHistorySelectedIds.size > 0
        ? sapHistoryList.filter((r) => sapHistorySelectedIds.has(r.id))
        : [];

    if (rowsToExport.length === 0) {
      showNotification('Marque "Seleccionar todo" o elija filas con el checkbox antes de exportar.', 'error');
      return;
    }

    const headers = ['AGENCIA', 'IMEI FISICO', 'No. De DOCUM', 'MARCA', 'MODELO', 'GUIA', 'DIA', 'COMENTARIO', 'ESTATUS', 'FECHA REGISTRO', 'USUARIO'];
    const rows = rowsToExport.map(r => ([
      r.agencia || '',
      r.imeiFisico,
      r.noDocumento || '',
      r.marca || '',
      r.modelo || '',
      r.guia || '',
      r.dia || '',
      r.comentario || '',
      r.orderryStatus || '',
      r.createdAt ? new Date(r.createdAt).toLocaleString() : '',
      r.usuarioRegistro || ''
    ]));

    const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Historial SAP');
    XLSX.writeFile(workbook, `Historial_SAP_${rowsToExport.length}reg_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showNotification(`Exportados ${rowsToExport.length} registro(s) SAP.`);
  };

  const exportHistoryToExcel = () => {
    if (!conduces.length) {
      showNotification('No hay datos de historial para exportar.', 'error');
      return;
    }

    const headers = ['NO. CONDUCE', 'FECHA', 'DESPACHADO POR', 'TIPO DESTINO', 'AGENCIA / DEALER', 'SUCURSAL', 'COURRIER', 'GUIA', 'PRECINTO', 'CANTIDAD ESCANEADOS'];
    const rows = conduces.map(c => {
      const { date, time } = formatHistoryDateTime(c.fecha);
      return [
        c.id,
        `${date} ${time}`.trim(),
        c.despachadoPor || '',
        c.operador !== '--OPERADOR--' ? c.operador : c.retail !== '--RETAIL--' ? c.retail : c.origen,
        c.dealer || '',
        c.sucursal || '',
        c.courrier || '',
        c.numeroGuia || '',
        c.precinto || '',
        c.unidadesDespachadas.length
      ];
    });

    const worksheet = XLSX.utils.aoa_to_sheet([headers, ...rows]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Historial Conduces');
    XLSX.writeFile(workbook, `Historial_Conduces_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const canAutoloadReport = () => {
    if (activeTab !== 'reporte') return false;
    if (reportTemplate === 'PLANTILLA_CLARO_MENSUAL' && reportClaroSource === 'ordery_master') {
      return Boolean(reportStartDate.trim() && reportEndDate.trim());
    }
    return true;
  };

  useEffect(() => {
    if (activeTab === 'reporte') {
      if (canAutoloadReport()) loadReport();
    } else if (activeTab === 'sap') {
      loadSapHistory();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  // Recargar al cambiar plantilla (evita vista previa con columnas de otra plantilla)
  const reportTemplateRef = useRef(reportTemplate);
  useEffect(() => {
    if (activeTab !== 'reporte') return;
    if (reportTemplateRef.current === reportTemplate) return;
    reportTemplateRef.current = reportTemplate;
    if (canAutoloadReport()) loadReport();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reportTemplate, activeTab]);

  useEffect(() => {
    if (reportTemplate !== 'PLANTILLA_CLARO_MENSUAL' || reportClaroSource !== 'ordery_master') return;
    if (!reportStartDate.trim() || !reportEndDate.trim()) {
      const d = defaultClaroMonthlyReportRange();
      setReportStartDate(d.startDate);
      setReportEndDate(d.endDate);
    }
  }, [reportTemplate, reportClaroSource, reportStartDate, reportEndDate]);


  // Persistencia (solo después del primer mount para no borrar con el estado inicial vacío)
  useEffect(() => {
    if (!mountedRef.current) { mountedRef.current = true; return; }
    localStorage.setItem('dispatch_conduces_v4', JSON.stringify(conduces));
  }, [conduces]);

  // Carga inicial desde localStorage (solo cliente, evita hydration mismatch)
  useEffect(() => {
    let cancelled = false;

    const validateAuth = async () => {
      try {
        const response = await fetch('/api/auth/me', { cache: 'no-store' });
        if (response.status === 401 || response.status === 403) {
          if (!cancelled) {
            setAuthAllowed(false);
            setAuthChecked(true);
            router.replace('/login?redirect=%2Fdespacho');
          }
          return;
        }
        if (!response.ok) {
          if (!cancelled) {
            setAuthAllowed(true);
            setAuthChecked(true);
            setReportNetworkError(
              'No se pudo validar la sesión con el servidor. Puede seguir trabajando; si persisten errores, recargue o vuelva a iniciar sesión.',
            );
            setDispatchUserName('Usuario no identificado');
          }
          return;
        }

        const authData = await response.json();
        const authUser = authData?.user;
        if (!authUser?.id) {
          if (!cancelled) {
            setAuthAllowed(false);
            setAuthChecked(true);
            router.replace('/login?redirect=%2Fdespacho');
          }
          return;
        }
        const fullName = [authUser?.firstName, authUser?.lastName].filter(Boolean).join(' ').trim();
        if (!cancelled) {
          setAuthRole(typeof authUser?.role === 'string' ? authUser.role : null);
          setDispatchUserName(fullName || authUser?.email || 'Usuario no identificado');
        }

        if (!cancelled) {
          setAuthAllowed(true);
          setAuthChecked(true);
        }
      } catch {
        if (!cancelled) {
          setAuthAllowed(true);
          setAuthChecked(true);
          setReportNetworkError(
            'Sin conexión al validar sesión (Failed to fetch). Despacho sigue activo; reintente o inicie sesión de nuevo si pierde acceso.',
          );
        }
      }
    };

    validateAuth();

    return () => {
      cancelled = true;
    };
  }, [router]);

  useEffect(() => {
    loadConducesFromServer(1);
    try {
      const se = localStorage.getItem('dispatch_extra_origins');
      if (se) setExtraOrigins(JSON.parse(se));
    } catch { /* mantiene defaults */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cargar catálogo desde Orderry
  useEffect(() => {
    fetch('/api/despacho/catalog')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.brands) && d.brands.length) setCatalogBrands(d.brands);
        if (d.modelsByBrand && typeof d.modelsByBrand === 'object') setCatalogModelsByBrand(d.modelsByBrand);
        if (Array.isArray(d.productTypes) && d.productTypes.length) setCatalogTypes(d.productTypes);
      })
      .catch(() => { /* mantiene fallbacks */ })
      .finally(() => setCatalogLoading(false));
  }, []);

  // Cargar directorio ORIGEN (Agencias/Dealers) — Orderry + Supabase fusionados
  useEffect(() => {
    const mergeAll = (orderry: string[], sheets: string[]) => {
      const all = [...orderry, ...sheets, ...extraOrigins];
      const seen = new Set<string>();
      return all
        .filter((s) => { const k = s.toUpperCase(); if (seen.has(k)) return false; seen.add(k); return true; })
        .sort((a, b) => a.localeCompare(b, 'es'));
    };

    let orderryList: string[] = [];
    let sheetsList: string[] = [];
    let pending = 2;

    const done = () => {
      if (--pending === 0) {
        const merged = mergeAll(orderryList, sheetsList);
        setOriginsList(merged.length > 0 ? merged : extraOrigins);
      }
    };

    fetch('/api/despacho/origins')
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d.origins)) orderryList = d.origins as string[]; })
      .catch(() => {})
      .finally(done);

    fetch('/api/despacho/sheet-agencies')
      .then((r) => r.json())
      .then((d) => { if (Array.isArray(d.agencies)) sheetsList = d.agencies as string[]; })
      .catch(() => {})
      .finally(done);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persistir extras cuando cambian
  useEffect(() => {
    localStorage.setItem('dispatch_extra_origins', JSON.stringify(extraOrigins));
  }, [extraOrigins]);

  const handleAddOrigin = () => {
    const trimmed = newOriginInput.trim().toUpperCase();
    if (!trimmed || originsList.some((o) => o.toUpperCase() === trimmed)) {
      setShowAddOrigin(false); setNewOriginInput(''); return;
    }
    const updated = [...extraOrigins, trimmed];
    setExtraOrigins(updated);
    setOriginsList((prev) => [...prev, trimmed].sort((a, b) => a.localeCompare(b, 'es')));
    setDealer(trimmed);
    setShowAddOrigin(false); setNewOriginInput('');
    showNotification(`Agencia "${trimmed}" agregada al directorio local.`);
  };

  // Al abrir Vista Ficha, auto-rellenar grupos faltantes consultando Orderry
  useEffect(() => {
    if (!selectedConduce) return;
    const missing = selectedConduce.unidadesDespachadas.filter((u) => !u.grupo);
    if (missing.length === 0) return;

    (async () => {
      const filled = await Promise.all(
        missing.map(async (u) => {
          try {
            const params = new URLSearchParams({ imei: u.imei });
            if (u.orderId) params.set('orderId', String(u.orderId));
            const res = await fetch(`/api/despacho/imei-lookup?${params.toString()}`);
            if (!res.ok) return { imei: u.imei, grupo: '' };
            const data = await res.json();
            return { imei: u.imei, grupo: data.grupo ?? '' };
          } catch {
            return { imei: u.imei, grupo: '' };
          }
        }),
      );

      const grupoMap = Object.fromEntries(filled.map((f) => [f.imei, f.grupo]));
      const updated: Conduce = {
        ...selectedConduce,
        unidadesDespachadas: selectedConduce.unidadesDespachadas.map((u) =>
          grupoMap[u.imei] ? { ...u, grupo: grupoMap[u.imei] } : u,
        ),
      };
      setSelectedConduce(updated);
      // Persistir también en el historial
      setConduces((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedConduce?.id]);

  const applyAvailableOrdersResponse = useCallback(
    (d: {
      orders?: unknown;
      totalInBodega?: number;
      partialList?: boolean;
    }, modo: DespachoOrigenModo) => {
      setAvailableOrders(Array.isArray(d.orders) ? (d.orders as AvailableOrder[]) : []);
      if (isBodegaOrigenModo(modo)) {
        const total =
          typeof d.totalInBodega === 'number'
            ? d.totalInBodega
            : Array.isArray(d.orders)
              ? d.orders.length
              : 0;
        setBodegaInventarioTotal(total);
        setBodegaInventarioParcial(Boolean(d.partialList));
      } else {
        setBodegaInventarioTotal(null);
        setBodegaInventarioParcial(false);
      }
    },
    [],
  );

  const reloadAvailableOrders = useCallback(
    async (modoOverride?: DespachoOrigenModo) => {
      const modo = modoOverride ?? origenDespachoModo;
      const hasFilter = isBodegaOrigenModo(modo) || operador !== '--OPERADOR--' || !!dealer;
      if (!hasFilter) {
        setAvailableOrders([]);
        setBodegaInventarioTotal(null);
        setBodegaInventarioParcial(false);
        return;
      }
      setAvailableLoading(true);
      const params = new URLSearchParams();
      if (isBodegaOrigenModo(modo)) params.set('modo', modo);
      if (operador !== '--OPERADOR--') params.set('tipoIngreso', operador);
      if (dealer) params.set('canalIngreso', dealer);
      try {
        const res = await fetch(`/api/despacho/available-orders?${params}`);
        const d = await res.json();
        applyAvailableOrdersResponse(d, modo);
      } catch {
        setAvailableOrders([]);
        setBodegaInventarioTotal(isBodegaOrigenModo(modo) ? 0 : null);
        setBodegaInventarioParcial(false);
      } finally {
        setAvailableLoading(false);
      }
    },
    [applyAvailableOrdersResponse, dealer, operador, origenDespachoModo],
  );

  // Consultar disponibles cada vez que cambia el filtro Tipo o Canal de Ingreso
  useEffect(() => {
    const timer = setTimeout(() => {
      void reloadAvailableOrders();
    }, 500);
    return () => clearTimeout(timer);
  }, [reloadAvailableOrders]);

  const handleCargarDisponibles = () => {
    const nuevas: UnidadDespachada[] = [];
    for (const o of availableOrders) {
      if (!o.imei || unidadesDespachadas.some((u) => u.imei === o.imei)) continue;
      nuevas.push({
        imei: o.imei, producto: o.producto, marca: o.marca, modelo: o.modelo,
        estado: o.estado, agencia: dealer || operador,
        ordenNumero: o.ordenNumero, orderId: o.orderId,
        color: o.color, tipoIngreso: o.tipoIngreso, canalIngreso: o.canalIngreso,
        reparada: null,
        cliente: o.cliente ?? '',
        telefono: o.telefono ?? '',
        falla: o.falla ?? '',
        serviciosObras: o.serviciosObras ?? '',
        tecnico: o.tecnico ?? '',
        fechaEnvioTienda: o.fechaEnvioTienda ?? '',
        motivoNoAplica: o.motivoNoAplica ?? '',
        justificacionTiempo: o.justificacionTiempo ?? '',
        garantia: o.garantia ?? 'SI',
        tipoOrden: o.tipoOrden ?? '',
      });
    }
    if (nuevas.length > 0) {
      setUnidadesDespachadas((prev) => [...prev, ...nuevas]);
      showNotification(`${nuevas.length} equipo(s) cargados al conduce.`);
    } else {
      showNotification('Todos los disponibles ya están en el conduce.', 'info');
    }
  };

  // Resetear modelo cuando cambia la marca en el plan modal
  useEffect(() => { setPlanModelo(''); }, [planMarca]);

  // Info sucursal dinámica
  useEffect(() => {
    if (operador !== '--OPERADOR--') {
      setSucursalInfo(SUCURSALES_DATA.claro);
    } else if (retail !== '--RETAIL--') {
      setSucursalInfo(SUCURSALES_DATA.retail);
    } else if (origen !== '--ORIGEN--') {
      setSucursalInfo(SUCURSALES_DATA.origen);
    } else {
      setSucursalInfo(SUCURSAL_VACIA);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origen, operador, retail]);

  const showNotification = (message: string, type = 'success') => {
    setNotificacion({ message, type });
    setTimeout(() => setNotificacion(null), 4000);
  };

  type DispatchLookupResult = {
    found: boolean;
    imei?: string;
    orderId?: number | null;
    marca: string;
    modelo: string;
    producto: string;
    rawStatus: string;
    estadoGanado: string;
    ordenNumero?: string;
    tecnico?: string;
    cliente?: string;
    telefono?: string;
    tipoOrden?: string;
    color?: string;
    reparada?: boolean | null;
    canalIngreso?: string;
    tipoIngreso?: string;
    grupo?: string;
    falla?: string;
    fechaEnvioTienda?: string;
    motivoNoAplica?: string;
    justificacionTiempo?: string;
    garantia?: string;
    serviciosObras?: string;
    created_at?: string | null;
    closed_at?: string | null;
  };

  const normalizeOrdenDispacho = (value: string) =>
    value.trim().toUpperCase().replace(/\s+/g, '');

  const fetchDispatchLookup = async (query: {
    imei?: string;
    orden?: string;
    orderId?: number | null;
  }): Promise<DispatchLookupResult> => {
    const params = new URLSearchParams();
    if (query.imei) params.set('imei', query.imei);
    if (query.orden) params.set('orden', query.orden);
    if (query.orderId != null && query.orderId > 0) params.set('orderId', String(query.orderId));
    const ordenOnly = Boolean(query.orden && !query.imei);
    const fastPath = Boolean(query.orderId && query.orderId > 0);
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      ordenOnly ? 25000 : fastPath ? 18000 : 55000,
    );
    try {
      const res = await fetch(`/api/despacho/imei-lookup?${params.toString()}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) {
        let message = `HTTP ${res.status}`;
        try {
          const data = await res.json();
          if (typeof data?.error === 'string' && data.error.trim()) {
            message = data.error;
          }
        } catch {
          // mantiene fallback HTTP
        }
        throw new Error(message);
      }
      return res.json() as Promise<DispatchLookupResult>;
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Tiempo de espera agotado consultando Orderry. Intenta de nuevo.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  };

  const lookupImei = (imei: string, orderId?: number | null) =>
    fetchDispatchLookup({ imei, orderId: orderId ?? undefined });

  const lookupOrden = (orden: string) => fetchDispatchLookup({ orden });

  const findAvailableByImei = (cleanImei: string) => {
    const keys = imeiSearchKeys(cleanImei);
    return availableOrders.find((o) => anyIdentifierMatches([normalizeIdentifier(o.imei)], keys));
  };

  const appendUnidadFromAvailable = (fromInventory: AvailableOrder, scannedImei: string) => {
    const rowImei = fromInventory.imei || scannedImei;
    setUnidadesDespachadas((prev) => [
      ...prev,
      {
        imei: rowImei,
        producto: fromInventory.producto,
        marca: fromInventory.marca,
        modelo: fromInventory.modelo,
        estado: fromInventory.estado,
        agencia: dealer || bodegaOrigenEtiqueta(origenDespachoModo) || operador,
        ordenNumero: fromInventory.ordenNumero,
        orderId: fromInventory.orderId,
        color: fromInventory.color ?? 'N/A',
        tipoIngreso: fromInventory.tipoIngreso ?? 'N/A',
        canalIngreso: fromInventory.canalIngreso ?? 'N/A',
        reparada: null,
        cliente: fromInventory.cliente ?? '',
        telefono: fromInventory.telefono ?? '',
        falla: fromInventory.falla ?? '',
        serviciosObras: fromInventory.serviciosObras ?? '',
        tecnico: fromInventory.tecnico ?? '',
        fechaEnvioTienda: fromInventory.fechaEnvioTienda ?? '',
        motivoNoAplica: fromInventory.motivoNoAplica ?? '',
        justificacionTiempo: fromInventory.justificacionTiempo ?? '',
        garantia: fromInventory.garantia ?? 'SI',
        tipoOrden: fromInventory.tipoOrden ?? '',
      },
    ]);
    setScanMessage({
      text: `✅ ${fromInventory.marca} ${fromInventory.modelo} — Orden: ${fromInventory.ordenNumero} — Estado: [${fromInventory.estado}] (inventario bodega)`,
      type: 'success',
    });
  };

  // ── Procesamiento de IMEI ─────────────────────────────────────────────────
  const processImeiScan = async (cleanImei: string) => {
    // Caso A: plan de devolución activo
    if (activePlanId !== null) {
      const planIndex = unidadesDevolver.findIndex((p) => p.id === activePlanId);
      if (planIndex !== -1) {
        const plan = unidadesDevolver[planIndex];
        if (plan.escaneados >= plan.cantidad) {
          setScanMessage({ text: `🚫 El lote para ${plan.marca} ${plan.modelo} ya alcanzó su cantidad (${plan.cantidad}).`, type: 'error' });
          setImeiInput(''); return;
        }
        const dup = unidadesDespachadas.some((u) => u.imei === cleanImei) || unidadesDevolver.some((p) => p.series.includes(cleanImei));
        if (dup) { setScanMessage({ text: '⚠️ IMEI ya cargado en el sistema.', type: 'error' }); setImeiInput(''); return; }

        // Consultar Orderry para obtener estado real y número de orden
        setScanLoading(true);
        setScanMessage({ text: 'Consultando estado en Orderry…', type: 'info' });
        let realEstado = 'Sin estado';
        let realOrdenNum = '';
        let realMarca = plan.marca;
        let realModelo = plan.modelo;
        let realOrderId: number | null = null;
        let realColor = 'N/A';
        let realTipoIngreso = '';
        let realCanalIngreso = '';
        let realReparada: boolean | null = null;
        let realGrupo = '';
        let realCliente = '';
        let realTelefono = '';
        let realFechaEnvioTienda = '';
        let realMotivoNoAplica = '';
        let realTecnico = '';
        let realJustificacionTiempo = '';
        let realFalla = '';
        let realGarantia = 'SI';
        let realTipoOrden = '';
        let realServiciosObras = '';
        let realCreatedAt: string | null = null;
        let realClosedAt: string | null = null;
        try {
          const result = await lookupImei(cleanImei);
          if (result.found) {
            realEstado = result.rawStatus || result.estadoGanado;
            realOrdenNum = result.ordenNumero ?? '';
            realMarca = result.marca || plan.marca;
            realModelo = result.modelo || plan.modelo;
            realOrderId = result.orderId ?? null;
            realColor = result.color ?? 'N/A';
            realTipoIngreso = result.tipoIngreso ?? '';
            realCanalIngreso = result.canalIngreso ?? '';
            realReparada = result.reparada ?? null;
            realGrupo = result.grupo ?? '';
            realCliente = result.cliente ?? '';
            realTelefono = result.telefono ?? '';
            realFechaEnvioTienda = result.fechaEnvioTienda ?? '';
            realMotivoNoAplica = result.motivoNoAplica ?? '';
            realTecnico = result.tecnico ?? '';
            realJustificacionTiempo = result.justificacionTiempo ?? '';
            realFalla = result.falla ?? '';
            realGarantia = result.garantia ?? 'SI';
            realTipoOrden = result.tipoOrden ?? '';
            realServiciosObras = result.serviciosObras ?? '';
            realCreatedAt = result.created_at ?? null;
            realClosedAt = result.closed_at ?? null;
          }
        } catch { /* mantiene defaults del plan */ }
        setScanLoading(false);

        // Bloquear si el equipo ya está entregado / archivado
        if (realEstado !== 'Sin estado' && isEstadoBloqueado(realEstado, origenDespachoModo)) {
          setScanMessage({
            text: `🚫 IMEI ${cleanImei} — Estado: [${realEstado}] — No disponible para despacho.`,
            type: 'error',
          });
          setImeiInput('');
          imeiRef.current?.focus();
          return;
        }

        const copiaPlanes = [...unidadesDevolver];
        copiaPlanes[planIndex].series.push(cleanImei);
        copiaPlanes[planIndex].escaneados += 1;
        setUnidadesDevolver(copiaPlanes);
        setUnidadesDespachadas((prev) => [...prev, {
          imei: cleanImei, producto: `${realMarca} ${realModelo} (${plan.tipo})`,
          marca: realMarca, modelo: realModelo, estado: realEstado, agencia: plan.agencia,
          ordenNumero: realOrdenNum, orderId: realOrderId,
          color: realColor, tipoIngreso: realTipoIngreso, canalIngreso: realCanalIngreso, 
          reparada: realReparada, grupo: realGrupo,
          cliente: realCliente, telefono: realTelefono,
          fechaEnvioTienda: realFechaEnvioTienda, motivoNoAplica: realMotivoNoAplica,
          tecnico: realTecnico, justificacionTiempo: realJustificacionTiempo,
          falla: realFalla,
          garantia: realGarantia,
          tipoOrden: realTipoOrden,
          serviciosObras: realServiciosObras,
          created_at: realCreatedAt,
          closed_at: realClosedAt,
        }]);
        setScanMessage({ text: `✅ ${realMarca} ${realModelo} → lote [${plan.marca} ${plan.modelo}] — Estado: [${realEstado}]${realOrdenNum ? ` — Orden: ${realOrdenNum}` : ''}`, type: 'success' });
        if (copiaPlanes[planIndex].escaneados >= plan.cantidad) {
          showNotification(`¡Lote ${plan.marca} ${plan.modelo} completado!`);
          setActivePlanId(null);
        }
        setImeiInput('');
        imeiRef.current?.focus();
        return;
      }
    }

    const keys = imeiSearchKeys(cleanImei);
    if (unidadesDespachadas.some((u) => anyIdentifierMatches([normalizeIdentifier(u.imei)], keys))) {
      setScanMessage({ text: '⚠️ Este IMEI ya está en la lista.', type: 'error' });
      setImeiInput(''); return;
    }

    setScanLoading(true);
    setScanMessage({ text: 'Consultando IMEI en Orderry…', type: 'info' });

    try {
      const result = await lookupImei(cleanImei);
      if (result.found) {
        const displayEstado = result.rawStatus || result.estadoGanado;

        // Bloquear si el equipo ya fue entregado / archivado
        if (isEstadoBloqueado(displayEstado, origenDespachoModo)) {
          const etiquetaOrigen = bodegaOrigenEtiqueta(origenDespachoModo);
          const hintBodega = etiquetaOrigen ? ` Solo equipos en «${etiquetaOrigen}».` : '';
          setScanMessage({
            text: `🚫 ${result.marca} ${result.modelo} — Orden: ${result.ordenNumero ?? 'N/A'} — Estado: [${displayEstado}] — Estado no habilitado para despacho.${hintBodega}`,
            type: 'error',
          });
        } else {
          // Auto-fill DESTINO desde datos de la orden si los campos están vacíos
          let efectivoOperador = operador;
          let efectivoDealer = dealer;
          if (result.tipoIngreso && result.tipoIngreso !== 'N/A') {
            const match = OPERADORES_LIST.find((o) => o.toUpperCase() === result.tipoIngreso!.toUpperCase());
            const newOp = (match && match !== '--OPERADOR--') ? match : result.tipoIngreso!;
            setOperador(newOp);
            efectivoOperador = newOp;
          }
          if (result.canalIngreso && result.canalIngreso !== 'N/A') {
            const rawCanal = result.canalIngreso;
            const matched = originsList.find((o) => o.toUpperCase() === rawCanal.toUpperCase());
            const valueToSet = matched ?? rawCanal;
            if (!matched) {
              // No está en la lista → agregar dinámicamente para que el <select> pueda seleccionarlo
              setOriginsList((prev) =>
                prev.some((o) => o.toUpperCase() === rawCanal.toUpperCase())
                  ? prev
                  : [...prev, rawCanal].sort((a, b) => a.localeCompare(b, 'es'))
              );
            }
            setDealer(valueToSet);
            efectivoDealer = valueToSet;
          }
          const efectivoDestino = efectivoOperador !== '--OPERADOR--' ? efectivoOperador : retail !== '--RETAIL--' ? retail : origen;

          setUnidadesDespachadas((prev) => [...prev, {
            imei: cleanImei, producto: result.producto, marca: result.marca,
            modelo: result.modelo, estado: displayEstado, agencia: efectivoDealer || efectivoDestino,
            ordenNumero: result.ordenNumero, orderId: result.orderId ?? null,
            color: result.color ?? 'N/A',
            tipoIngreso: result.tipoIngreso ?? 'N/A',
            canalIngreso: result.canalIngreso ?? 'N/A',
            reparada: result.reparada ?? null,
            grupo: result.grupo ?? '',
            cliente: result.cliente ?? '',
            telefono: result.telefono ?? '',
            fechaEnvioTienda: result.fechaEnvioTienda ?? '',
            motivoNoAplica: result.motivoNoAplica ?? '',
            tecnico: result.tecnico ?? '',
            justificacionTiempo: result.justificacionTiempo ?? '',
            falla: result.falla ?? '',
            garantia: result.garantia ?? 'SI',
            tipoOrden: result.tipoOrden ?? '',
            serviciosObras: result.serviciosObras ?? '',
            created_at: result.created_at ?? null,
            closed_at: result.closed_at ?? null,
          }]);
          setScanMessage({ text: `✅ ${result.marca} ${result.modelo} — Estado: [${displayEstado}] — Orden: ${result.ordenNumero ?? 'N/A'}`, type: 'success' });
        }
      } else {
        setScanMessage({
          text: `🚫 IMEI ${cleanImei} no encontrado en Orderry. Use orden TCGT-…, «Cargar en Conduce» o confirme el serial (ej. 67952/B2AE7F5W…).`,
          type: 'error',
        });
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Error desconocido';
      setScanMessage({
        text: `❌ Error consultando Orderry: ${message}`,
        type: 'error',
      });
    } finally {
      setScanLoading(false);
      setImeiInput('');
      imeiRef.current?.focus();
    }
  };

  const handleImeiScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = imeiInput.trim();
    if (!clean || scanLoading) return;
    processImeiScan(clean);
  };

  const processOrdenScan = async (cleanOrden: string) => {
    if (activePlanId !== null) {
      setScanMessage({ text: 'En modo devolución use pistoleo por IMEI.', type: 'error' });
      setOrdenInput('');
      ordenRef.current?.focus();
      return;
    }

    const ordenKey = normalizeOrdenDispacho(cleanOrden);
    if (
      unidadesDespachadas.some(
        (u) =>
          normalizeOrdenDispacho(u.ordenNumero ?? '') === ordenKey ||
          String(u.ordenNumero ?? '').trim().toUpperCase() === cleanOrden.trim().toUpperCase(),
      )
    ) {
      setScanMessage({ text: '⚠️ Esta orden de servicio ya está en la lista.', type: 'error' });
      setOrdenInput('');
      return;
    }

    const inventoryOrden = availableOrders.find(
      (o) => normalizeOrdenDispacho(o.ordenNumero ?? '') === ordenKey,
    );
    if (inventoryOrden && !isEstadoBloqueado(inventoryOrden.estado, origenDespachoModo)) {
      appendUnidadFromAvailable(inventoryOrden, inventoryOrden.imei);
      setOrdenInput('');
      ordenRef.current?.focus();
      return;
    }

    setScanLoading(true);
    setScanMessage({ text: 'Buscando orden de servicio en Orderry…', type: 'info' });

    try {
      const result = await lookupOrden(cleanOrden);
      if (result.found) {
        const displayEstado = result.rawStatus || result.estadoGanado;
        const rowImei = (result.imei ?? '').trim() || `ORDEN:${result.ordenNumero ?? cleanOrden}`;

        if (
          unidadesDespachadas.some(
            (u) =>
              u.orderId != null && result.orderId != null && u.orderId === result.orderId,
          )
        ) {
          setScanMessage({ text: '⚠️ Esta orden ya fue cargada (mismo ID Orderry).', type: 'error' });
          return;
        }

        if (isEstadoBloqueado(displayEstado, origenDespachoModo)) {
          const etiquetaOrigen = bodegaOrigenEtiqueta(origenDespachoModo);
          const hintBodega = etiquetaOrigen ? ` Solo equipos en «${etiquetaOrigen}».` : '';
          setScanMessage({
            text: `🚫 ${result.marca} ${result.modelo} — Orden: ${result.ordenNumero ?? cleanOrden} — Estado: [${displayEstado}] — No habilitado para despacho.${hintBodega}`,
            type: 'error',
          });
        } else {
          let efectivoOperador = operador;
          let efectivoDealer = dealer;
          if (result.tipoIngreso && result.tipoIngreso !== 'N/A') {
            const match = OPERADORES_LIST.find((o) => o.toUpperCase() === result.tipoIngreso!.toUpperCase());
            const newOp = match && match !== '--OPERADOR--' ? match : result.tipoIngreso!;
            setOperador(newOp);
            efectivoOperador = newOp;
          }
          if (result.canalIngreso && result.canalIngreso !== 'N/A') {
            const rawCanal = result.canalIngreso;
            const matched = originsList.find((o) => o.toUpperCase() === rawCanal.toUpperCase());
            const valueToSet = matched ?? rawCanal;
            if (!matched) {
              setOriginsList((prev) =>
                prev.some((o) => o.toUpperCase() === rawCanal.toUpperCase())
                  ? prev
                  : [...prev, rawCanal].sort((a, b) => a.localeCompare(b, 'es')),
              );
            }
            setDealer(valueToSet);
            efectivoDealer = valueToSet;
          }
          const efectivoDestino =
            efectivoOperador !== '--OPERADOR--' ? efectivoOperador : retail !== '--RETAIL--' ? retail : origen;

          setUnidadesDespachadas((prev) => [
            ...prev,
            {
              imei: rowImei,
              producto: result.producto,
              marca: result.marca,
              modelo: result.modelo,
              estado: displayEstado,
              agencia: efectivoDealer || efectivoDestino,
              ordenNumero: result.ordenNumero ?? cleanOrden,
              orderId: result.orderId ?? null,
              color: result.color ?? 'N/A',
              tipoIngreso: result.tipoIngreso ?? 'N/A',
              canalIngreso: result.canalIngreso ?? 'N/A',
              reparada: result.reparada ?? null,
              grupo: result.grupo ?? '',
              cliente: result.cliente ?? '',
              telefono: result.telefono ?? '',
              fechaEnvioTienda: result.fechaEnvioTienda ?? '',
              motivoNoAplica: result.motivoNoAplica ?? '',
              tecnico: result.tecnico ?? '',
              justificacionTiempo: result.justificacionTiempo ?? '',
              falla: result.falla ?? '',
              garantia: result.garantia ?? 'SI',
              tipoOrden: result.tipoOrden ?? '',
              serviciosObras: result.serviciosObras ?? '',
              created_at: result.created_at ?? null,
              closed_at: result.closed_at ?? null,
            },
          ]);
          setScanMessage({
            text: `✅ Orden ${result.ordenNumero ?? cleanOrden} — ${result.marca} ${result.modelo} — IMEI: ${rowImei} — Estado: [${displayEstado}]`,
            type: 'success',
          });
        }
      } else {
        const fromInventory = availableOrders.find(
          (o) => normalizeOrdenDispacho(o.ordenNumero ?? '') === ordenKey,
        );
        if (fromInventory && !isEstadoBloqueado(fromInventory.estado, origenDespachoModo)) {
          setUnidadesDespachadas((prev) => [
            ...prev,
            {
              imei: fromInventory.imei,
              producto: fromInventory.producto,
              marca: fromInventory.marca,
              modelo: fromInventory.modelo,
              estado: fromInventory.estado,
              agencia: dealer || bodegaOrigenEtiqueta(origenDespachoModo) || operador,
              ordenNumero: fromInventory.ordenNumero,
              orderId: fromInventory.orderId,
              color: fromInventory.color ?? 'N/A',
              tipoIngreso: fromInventory.tipoIngreso ?? 'N/A',
              canalIngreso: fromInventory.canalIngreso ?? 'N/A',
              reparada: null,
              cliente: fromInventory.cliente ?? '',
              telefono: fromInventory.telefono ?? '',
              falla: fromInventory.falla ?? '',
              serviciosObras: fromInventory.serviciosObras ?? '',
              tecnico: fromInventory.tecnico ?? '',
              fechaEnvioTienda: fromInventory.fechaEnvioTienda ?? '',
              motivoNoAplica: fromInventory.motivoNoAplica ?? '',
              justificacionTiempo: fromInventory.justificacionTiempo ?? '',
              garantia: fromInventory.garantia ?? 'SI',
              tipoOrden: fromInventory.tipoOrden ?? '',
            },
          ]);
          setScanMessage({
            text: `✅ Orden ${fromInventory.ordenNumero} — ${fromInventory.marca} ${fromInventory.modelo} (inventario bodega)`,
            type: 'success',
          });
        } else {
          setScanMessage({
            text: `🚫 Orden «${cleanOrden}» no encontrada. Verifique el número (ej. TCGT-…) o use «Cargar en Conduce».`,
            type: 'error',
          });
        }
      }
    } catch (err: unknown) {
      const fallbackOrden = availableOrders.find(
        (o) => normalizeOrdenDispacho(o.ordenNumero ?? '') === ordenKey,
      );
      if (fallbackOrden && !isEstadoBloqueado(fallbackOrden.estado, origenDespachoModo)) {
        appendUnidadFromAvailable(fallbackOrden, fallbackOrden.imei);
      } else {
        const message = err instanceof Error ? err.message : 'Error desconocido';
        setScanMessage({ text: `❌ Error consultando Orderry: ${message}`, type: 'error' });
      }
    } finally {
      setScanLoading(false);
      setOrdenInput('');
      ordenRef.current?.focus();
    }
  };

  const handleOrdenScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = ordenInput.trim();
    if (!clean || scanLoading) return;
    void processOrdenScan(clean);
  };

  // ── Plan devolución ────────────────────────────────────────────────────────
  const handleCreateDevolucionPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!planModelo.trim()) { showNotification('Ingrese el modelo del equipo.', 'error'); return; }
    const plan: PlanDevolucion = { id: Date.now(), marca: planMarca, modelo: planModelo.trim(), tipo: planTipo, agencia: planTipoDestino, cantidad: planCantidad, escaneados: 0, series: [] };
    setUnidadesDevolver((prev) => [...prev, plan]);
    setActivePlanId(plan.id);
    setPlanModelo(''); setPlanCantidad(1); setPlanTipoDestino(TIPOS_DESTINO_PLAN[0]); setShowPlanModal(false);
    showNotification('Plan configurado. Proceda a pistolear las series.');
  };

  // ── Guardar conduce + actualizar status ENTREGADO en Orderry ─────────────
  const handleSaveConduce = async () => {
    if (unidadesDespachadas.length === 0) { showNotification('Escanee al menos una unidad.', 'error'); return; }
    if (isSaving) return;

    setIsSaving(true);
    const modoAlGuardar = origenDespachoModo;

    const normalizedConduceNum = conduceNum.trim().toUpperCase();
    const existsLocal = conduces.some((c) => String(c.id || '').trim().toUpperCase() === normalizedConduceNum);
    if (existsLocal) {
      showNotification(`El No. Conduce ${normalizedConduceNum} ya existe. Debe ser único.`, 'error');
      setIsSaving(false);
      return;
    }

    const nuevo: Conduce = {
      id: normalizedConduceNum, fecha: nowTimestamp(), doa, courrier, numeroGuia, precinto,
      despachadoPor: dispatchUserName,
      origen: bodegaOrigenEtiqueta(origenDespachoModo) ?? origen,
      operador, retail, dealer: dealer || 'Sin Dealer', sucursal: sucursal || 'Sin Sucursal',
      cantObjetivo: unidadesDespachadas.length, unidadesDespachadas, unidadesDevolver,
    };

    // ── Guardar conduce en Supabase (bloqueante para evitar correlativos duplicados)
    try {
      const saveRes = await fetch('/api/despacho/save-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(nuevo),
      });
      const saveData = await saveRes.json();

      if (!saveRes.ok || !saveData?.ok) {
        if (saveRes.status === 409) {
          await loadConducesFromServer(1);
          showNotification(`⚠️ ${saveData?.error || 'No. Conduce duplicado.'} Se asignó el siguiente correlativo automático.`, 'error');
          setIsSaving(false);
          return;
        }
        showNotification(`⚠️ ${saveData?.error || 'No se pudo guardar el conduce.'}`, 'error');
        setIsSaving(false);
        return;
      }

      setConduces((prev) => [nuevo, ...prev]);
      setSelectedConduce(nuevo);
      setConducePage(1);
      showNotification(`📋 Conduce registrado en Supabase (${saveData.rows} filas).`);
      await loadConducesFromServer(1);
    } catch {
      showNotification('⚠️ No se pudo conectar con Supabase.', 'error');
      setIsSaving(false);
      return;
    }

    // ── Actualizar a ENTREGADO en Orderry solo las órdenes del grupo Entrega
    const elegiblesOrderry = unidadesDespachadas.filter(
      (u) => u.orderId != null && !isEstadoBloqueado(u.estado, origenDespachoModo),
    );
    const paraActualizar = elegiblesOrderry
      .map((u) => Number(u.orderId))
      .filter((id) => !isNaN(id) && id > 0);
    const statusHints = Object.fromEntries(
      elegiblesOrderry
        .filter((u) => u.orderId != null)
        .map((u) => [String(u.orderId), u.estado]),
    );

    if (paraActualizar.length > 0) {
      showNotification(`Guardado. Cerrando ${paraActualizar.length} orden(es) en Orderry según flujo de estados…`);
      try {
        const res = await fetch('/api/despacho/update-status', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orderIds: paraActualizar,
            statusHints,
            doa,
            dtiDispatch: origenDespachoModo === 'dti_bodega',
            bdDispatch: origenDespachoModo === 'bd_bodega',
            lifeOneDispatch: origenDespachoModo === 'life_one_bodega',
            skipIfAlreadyClosed: true,
          }),
        });
        const data = await res.json();
        const closedIds = Array.isArray(data.updated)
          ? (data.updated as number[]).filter((id) => typeof id === 'number' && id > 0)
          : [];
        if (closedIds.length > 0) {
          const sample = data.transitions?.[0] as
            | { from?: string; to?: string; finalStatus?: string }
            | undefined;
          const ejemplo = sample?.from && (sample.finalStatus ?? sample.to)
            ? ` Ej.: ${sample.from} → ${sample.finalStatus ?? sample.to}`
            : '';
          showNotification(
            `✅ ${closedIds.length} orden(es) cerradas en Orderry (${data.statusUsed}).${ejemplo}`,
          );
          if (isBodegaOrigenModo(modoAlGuardar)) {
            const closedSet = new Set(closedIds);
            setAvailableOrders((prev) => prev.filter((o) => o.orderId == null || !closedSet.has(o.orderId)));
            setBodegaInventarioTotal((prev) => Math.max(0, (prev ?? 0) - closedIds.length));
            void reloadAvailableOrders(modoAlGuardar);
          }
        }
        if (data.failed?.length > 0) {
          const firstFail = data.failed[0] as {
            id?: number;
            error?: string;
            from?: string;
            to?: string;
          };
          const detail = typeof firstFail?.error === 'string' ? firstFail.error : '';
          const compact = detail.length > 140 ? `${detail.slice(0, 140)}...` : detail;
          const ruta =
            firstFail?.from && firstFail?.to ? ` [${firstFail.from} → ${firstFail.to}]` : '';
          showNotification(
            `⚠️ ${data.failed.length} orden(es) no cerraron en Orderry.${firstFail?.id ? ` ID ${firstFail.id}${ruta}: ${compact || 'sin detalle'}` : ''}`,
            'error',
          );
        }
        if (data.error) {
          showNotification(`⚠️ Orderry: ${data.error}`, 'error');
        }
      } catch (err: any) {
        showNotification(`⚠️ Error de red al actualizar Orderry: ${err.message}`, 'error');
      }
    } else {
      showNotification(`Conduce ${normalizedConduceNum} guardado.`);
    }

    // Reset formulario (conservar bodega origen si estaba en flujo especial)
    setDoa(false);
    if (!isBodegaOrigenModo(modoAlGuardar)) {
      setOrigenDespachoModo('entrega');
    }
    setCourrier('--CURRIER--'); setNumeroGuia(''); setPrecinto('');
    setOrigen('--ORIGEN--'); setOperador('--OPERADOR--'); setRetail('--RETAIL--');
    setDealer(''); setSucursal('');
    setUnidadesDespachadas([]); setUnidadesDevolver([]); setActivePlanId(null);
    setScanMessage({ text: '', type: '' });
    setIsSaving(false);
  };

  const totalHistoryPages = Math.max(1, Math.ceil(historyTotal / HISTORY_PAGE_SIZE));

  // ─── RENDER ───────────────────────────────────────────────────────────────
  if (!authChecked) {
    return <div className="min-h-screen bg-slate-100 text-slate-600 flex items-center justify-center text-sm">Validando sesión…</div>;
  }

  if (authChecked && !authAllowed) {
    return <div className="min-h-screen bg-slate-100 text-slate-600 flex items-center justify-center text-sm">Redirigiendo a login…</div>;
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-800 font-sans flex flex-col print:block print:bg-white print:min-h-0">

      {/* HEADER */}
      <header className="bg-slate-900 text-white shadow-md py-3 sm:py-4 px-3 sm:px-6 flex flex-col gap-3 lg:flex-row lg:justify-between lg:items-center border-b border-slate-700 print:hidden">
        <div className="flex items-center space-x-3 min-w-0">
          <Link href="/" className="flex items-center gap-1 text-slate-400 hover:text-white transition text-xs mr-1" title="Dashboard">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div className="bg-[#001e6c] p-2 rounded"><Barcode className="w-6 h-6" /></div>
          <div>
            <h1 className="text-base sm:text-lg font-bold tracking-tight">Sistema de Despachos &amp; Logística</h1>
            <p className="text-xs text-slate-400">Pistoleo de Equipos • Grupo Ganado • TCSAL</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full lg:w-auto">
          <Link
            href="/separacion-sap"
            className="flex items-center space-x-1.5 bg-teal-800 hover:bg-teal-700 text-xs text-white px-3 py-1.5 rounded-md border border-teal-600 transition"
            title="Módulo Separación SAP — Cajas PX y captura BSD"
          >
            <Barcode className="w-3.5 h-3.5" />
            <span>Separación SAP</span>
          </Link>
          <button
            onClick={handleSyncAgencies}
            disabled={syncingAgencies}
            className="flex items-center space-x-1.5 bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-xs text-white px-3 py-1.5 rounded-md border border-emerald-600 transition"
            title="Exportar listado de agencias de Orderry a Supabase"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{syncingAgencies ? 'Sincronizando…' : 'Sync Agencias → Supabase'}</span>
          </button>
          <button onClick={() => setShowApiSettings(!showApiSettings)} className="flex items-center space-x-1.5 bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 px-3 py-1.5 rounded-md border border-slate-700 transition">
            <Settings className="w-3.5 h-3.5 text-emerald-400" /><span>API Key</span>
          </button>
          <div className="hidden md:flex items-center bg-emerald-950/40 border border-emerald-800/60 px-3 py-1.5 rounded-md text-xs text-emerald-400 font-medium">
            <span className="w-2 h-2 rounded-full bg-emerald-500 mr-2 animate-pulse" />Orderry Conectado
          </div>
        </div>
      </header>

      {/* API PANEL */}
      {showApiSettings && (
        <div className="bg-slate-800 text-white p-4 border-b border-slate-700 print:hidden">
          <div className="max-w-3xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-bold text-emerald-400 flex items-center"><Settings className="w-4 h-4 mr-1.5" />Conexión Orderry</h3>
              <p className="text-xs text-slate-300">El pistoleo valida IMEIs en tiempo real. La API Key se configura en <code className="font-mono text-emerald-300">ORDERRY_API_KEY</code> (variable de entorno del servidor).</p>
            </div>
            <button onClick={() => setShowApiSettings(false)} className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs px-4 py-2 rounded font-bold transition">Cerrar</button>
          </div>
        </div>
      )}

      {/* TABS */}
      <div className="bg-white border-b border-slate-200 shadow-sm flex overflow-x-auto print:hidden">
        {(['despacho', 'historial', 'reporte', 'sap'] as const).map((tab) => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`flex items-center px-6 py-4 border-b-2 font-semibold text-sm transition-colors whitespace-nowrap ${activeTab === tab ? 'border-[#001e6c] text-[#001e6c] bg-slate-50' : 'border-transparent text-slate-600 hover:text-slate-900 hover:bg-slate-50'}`}
          >
            {tab === 'despacho' && <><Barcode className="w-4 h-4 mr-2" />Ventana de Despacho &amp; Pistoleo</>}
            {tab === 'historial' && <><FileText className="w-4 h-4 mr-2" />Historial &amp; Correlativos TCSAL<span className="ml-2 bg-slate-200 text-slate-800 text-xs px-2 py-0.5 rounded-full font-bold">{historyTotal}</span></>}
            {tab === 'reporte' && <><Printer className="w-4 h-4 mr-2 text-blue-600" />Motor de Reporte</>}
            {tab === 'sap' && <><Smartphone className="w-4 h-4 mr-2 text-emerald-600" />Ingreso Equipos SAP</>}
          </button>
        ))}
      </div>

      {/* NOTIFICACIÓN */}
      {notificacion && (
        <div className={`fixed top-4 right-4 z-50 p-4 rounded-lg shadow-xl text-white flex items-center space-x-3 ${notificacion.type === 'error' ? 'bg-red-600' : 'bg-emerald-600'} print:hidden`}>
          {notificacion.type === 'error' ? <XCircle className="w-5 h-5 shrink-0" /> : <CheckCircle className="w-5 h-5 shrink-0" />}
          <span className="text-sm font-semibold">{notificacion.message}</span>
        </div>
      )}

      <main className="flex-1 p-4 md:p-6 max-w-7xl w-full mx-auto print:hidden">

        {/* ══════════════ TAB DESPACHO ══════════════ */}
        {activeTab === 'despacho' && (
          <div className="space-y-6">
            <div className="bg-white rounded-xl border border-slate-300 shadow-lg overflow-hidden">

              {/* Cabecera */}
              <div className="bg-[#001e6c] px-6 py-3 flex justify-end items-center text-white">
                <div className="bg-[#00155a] border border-blue-400 px-3 py-1 rounded-full text-[11px] font-bold">ESTADO ACTUAL: <span className="text-amber-400">GANADO</span></div>
              </div>

              {/* Origen del despacho — visible antes del formulario */}
              <div
                className={`px-6 py-4 border-b ${
                  isBodegaOrigenModo(origenDespachoModo)
                    ? origenDespachoModo === 'dti_bodega'
                      ? 'bg-amber-50 border-amber-200'
                      : origenDespachoModo === 'bd_bodega'
                        ? 'bg-violet-50 border-violet-200'
                        : 'bg-emerald-50 border-emerald-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-end gap-3 sm:gap-4">
                  <div className="flex-1 min-w-[14rem]">
                    <label className="block text-[11px] font-black text-slate-800 mb-1 uppercase tracking-wide">
                      Bodega origen (estado Orderry)
                    </label>
                    <select
                      value={origenDespachoModo}
                      onChange={(e) => {
                        const value = e.target.value as DespachoOrigenModo;
                        setOrigenDespachoModo(value);
                        if (isBodegaOrigenModo(value)) setDoa(false);
                      }}
                      className="w-full p-2.5 bg-white border-2 border-slate-400 rounded text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#001e6c]"
                    >
                      <option value="entrega">Grupo Entrega — PARA DEVOLUCIÓN / NOTA CRÉDITO / ESCALADA</option>
                      <option value="dti_bodega">{DTI_BODEGA_SOURCE_LABEL}</option>
                      <option value="bd_bodega">{BAD_BD_BODEGA_SOURCE_LABEL}</option>
                      <option value="life_one_bodega">{LIFE_ONE_BODEGA_SOURCE_LABEL}</option>
                    </select>
                  </div>
                  <div className="flex-1 text-[11px] text-slate-700 pb-1">
                    {origenDespachoModo === 'dti_bodega' ? (
                      <p>
                        <span className="font-bold text-amber-900">Flujo DTI:</span> solo equipos en{' '}
                        <span className="font-mono font-semibold">{DTI_BODEGA_SOURCE_LABEL}</span>. Al guardar
                        conduce →{' '}
                        <span className="font-bold uppercase text-emerald-800">ENTREGADO PROD. DEFECTUOSO DTI</span>.
                        No requiere tipo/canal de ingreso.
                      </p>
                    ) : origenDespachoModo === 'bd_bodega' ? (
                      <p>
                        <span className="font-bold text-violet-900">Flujo B+D:</span> solo equipos en{' '}
                        <span className="font-mono font-semibold">{BAD_BD_BODEGA_SOURCE_LABEL}</span> (también
                        reconoce BAD WAREHOUSE B+D). Al guardar conduce →{' '}
                        <span className="font-bold uppercase text-emerald-800">ENTREGADO: B+D</span>. No requiere
                        tipo/canal de ingreso.
                      </p>
                    ) : origenDespachoModo === 'life_one_bodega' ? (
                      <p>
                        <span className="font-bold text-emerald-900">Flujo Life-One:</span> solo equipos en{' '}
                        <span className="font-mono font-semibold">{LIFE_ONE_BODEGA_SOURCE_LABEL}</span>. Al guardar
                        conduce →{' '}
                        <span className="font-bold uppercase text-emerald-800">ENTREGADO - LIFE-ONE</span>. No requiere
                        tipo/canal de ingreso.
                      </p>
                    ) : (
                      <p>
                        Flujo normal: pistoleo desde estados <strong>PARA DEVOLUCIÓN</strong>. Elija tipo y canal para
                        listar disponibles.
                      </p>
                    )}
                    {isBodegaOrigenModo(origenDespachoModo) && (
                      <p className="mt-2 flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-bold uppercase text-slate-600">Inventario en estado:</span>
                        {availableLoading ? (
                          <span className="text-[11px] text-blue-700 animate-pulse">Calculando…</span>
                        ) : (
                          <>
                            <span
                              className={`text-xl font-black tabular-nums px-3 py-0.5 rounded-lg border ${
                                (bodegaInventarioTotal ?? 0) > 0
                                  ? 'bg-emerald-600 text-white border-emerald-700'
                                  : 'bg-slate-200 text-slate-700 border-slate-300'
                              }`}
                            >
                              {bodegaInventarioTotal ?? 0}
                            </span>
                            <span className="text-[11px] font-semibold text-slate-700">
                              equipo{(bodegaInventarioTotal ?? 0) !== 1 ? 's' : ''} con IMEI
                            </span>
                            {bodegaInventarioParcial && (
                              <span className="text-[10px] text-amber-800">
                                (listado parcial; el total sí es completo)
                              </span>
                            )}
                          </>
                        )}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Datos del conduce */}
              <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">

                {/* Col izquierda */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="flex items-end justify-between gap-4">
                    <div className="flex-1">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">No. Conduce</label>
                      <input type="text" value={conduceNum} readOnly title="Autogenerado por el sistema" className="w-full p-2 bg-slate-100 border border-slate-300 rounded text-xs font-bold font-mono text-slate-700 cursor-not-allowed" />
                      <p className="mt-1 text-[10px] text-slate-500">Autogenerado por sistema. No editable para evitar duplicados.</p>
                    </div>
                    <div className="flex items-center pb-2">
                      <input
                        type="checkbox"
                        id="doa-cb"
                        checked={doa}
                        disabled={isBodegaOrigenModo(origenDespachoModo)}
                        onChange={(e) => setDoa(e.target.checked)}
                        className="h-4 w-4 rounded disabled:opacity-40"
                      />
                      <label htmlFor="doa-cb" className="ml-2 text-xs font-black text-slate-900 tracking-wider">DOA</label>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">COURRIER</label>
                    <select value={courrier} onChange={(e) => setCourrier(e.target.value)} className="w-full p-2 bg-white border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-[#001e6c]">
                      {COURRIERS_LIST.map((o) => <option key={o}>{o}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">NUMERO GUIA CURRIER</label>
                    <input type="text" placeholder="Número de guía" value={numeroGuia} onChange={(e) => setNumeroGuia(e.target.value)} className="w-full p-2 bg-white border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-[#001e6c]" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">PRECINTO (Seguridad de Lote)</label>
                    <input type="text" placeholder="Número de precinto" value={precinto} onChange={(e) => setPrecinto(e.target.value)} className="w-full p-2 bg-white border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-[#001e6c]" />
                  </div>
                </div>

                {/* Col derecha: Destino */}
                <div className="lg:col-span-7 border border-slate-200 rounded-lg p-4 bg-slate-50/50 space-y-4">
                  <div className="bg-[#001e6c] text-white px-3 py-1 rounded text-xs font-bold tracking-wider uppercase">DESTINO</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">Tipo de Ingreso</label>
                      <select value={operador} onChange={(e) => setOperador(e.target.value)} className="w-full p-2 bg-white border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-[#001e6c]">
                        {OPERADORES_LIST.map((o) => <option key={o}>{o}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">
                        Canal de Ingreso / Agencia {originsList.length > 0 && <span className="text-emerald-600 font-normal">({originsList.length})</span>}
                      </label>
                      {showAddOrigin ? (
                        <div className="flex gap-1">
                          <input
                            autoFocus
                            type="text"
                            placeholder="Nueva agencia…"
                            value={newOriginInput}
                            onChange={(e) => setNewOriginInput(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') handleAddOrigin(); if (e.key === 'Escape') { setShowAddOrigin(false); setNewOriginInput(''); } }}
                            className="flex-1 p-2 bg-white border border-emerald-400 rounded text-xs focus:outline-none focus:ring-1 focus:ring-emerald-500"
                          />
                          <button type="button" onClick={handleAddOrigin} className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 text-white text-xs rounded font-bold">OK</button>
                          <button type="button" onClick={() => { setShowAddOrigin(false); setNewOriginInput(''); }} className="px-2 py-1 bg-slate-300 hover:bg-slate-400 text-slate-700 text-xs rounded">✕</button>
                        </div>
                      ) : (
                        <div className="flex gap-1">
                          {originsList.length > 0 ? (
                            <select value={dealer} onChange={(e) => setDealer(e.target.value)} className="flex-1 p-2 bg-white border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-[#001e6c]">
                              <option value="">-- Seleccionar Agencia --</option>
                              {originsList.map((o) => <option key={o} value={o}>{o}</option>)}
                            </select>
                          ) : (
                            <input type="text" placeholder="Canal / Agencia" value={dealer} onChange={(e) => setDealer(e.target.value)} className="flex-1 p-2 bg-white border border-slate-300 rounded text-xs focus:outline-none" />
                          )}
                          <button type="button" onClick={() => setShowAddOrigin(true)} title="Agregar nueva agencia" className="px-2 py-1 bg-[#001e6c] hover:bg-[#00155a] text-white text-xs rounded font-bold">+</button>
                        </div>
                      )}
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">Sucursal</label>
                    <input type="text" placeholder="Sucursal" value={sucursal} onChange={(e) => setSucursal(e.target.value)} className="w-full p-2 bg-white border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-[#001e6c]" />
                  </div>
                </div>
              </div>

              {/* DISPONIBLES PARA DESPACHAR */}
              {(isBodegaOrigenModo(origenDespachoModo) || operador !== '--OPERADOR--' || !!dealer) && (
                <div className="border-t border-slate-200 bg-blue-50 px-6 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 flex-wrap">
                    <span className="text-xs font-bold text-slate-600">
                      {bodegaOrigenEtiqueta(origenDespachoModo)
                        ? `Equipos en ${bodegaOrigenEtiqueta(origenDespachoModo)}:`
                        : 'Equipos disponibles (Grupo Entrega):'}
                    </span>
                    {availableLoading ? (
                      <span className="text-blue-600 text-xs font-semibold animate-pulse">Consultando inventario…</span>
                    ) : isBodegaOrigenModo(origenDespachoModo) ? (
                      <span
                        className={`text-sm font-black px-4 py-1 rounded-full tabular-nums ${
                          (bodegaInventarioTotal ?? 0) > 0
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-300 text-slate-600'
                        }`}
                      >
                        Total en bodega: {bodegaInventarioTotal ?? 0}
                        {availableOrders.length > 0 && (bodegaInventarioTotal ?? 0) > availableOrders.length
                          ? ` · cargables ahora: ${availableOrders.length}`
                          : ''}
                      </span>
                    ) : (
                      <span className={`text-xs font-black px-3 py-1 rounded-full ${
                        availableOrders.length > 0 ? 'bg-emerald-600 text-white' : 'bg-slate-300 text-slate-600'
                      }`}>{availableOrders.length} disponible{availableOrders.length !== 1 ? 's' : ''}</span>
                    )}
                    <span className="text-xs text-slate-500">
                      {operador !== '--OPERADOR--' && <span className="font-semibold text-[#001e6c]">Tipo: {operador}</span>}
                      {dealer && <span className="ml-2 font-semibold text-[#001e6c]">Canal: {dealer}</span>}
                    </span>
                  </div>
                  {availableOrders.length > 0 && !availableLoading && (
                    <button
                      type="button"
                      onClick={handleCargarDisponibles}
                      className="bg-[#001e6c] hover:bg-[#00155a] text-white px-5 py-2 rounded text-xs font-bold transition shadow-sm"
                    >
                      Cargar {availableOrders.filter((o) => !unidadesDespachadas.some((u) => u.imei === o.imei)).length} en Conduce
                    </button>
                  )}
                </div>
              )}

              {/* PASO 1 — banner cantidad */}
              <div className="bg-[#00155a] text-white px-6 py-3 flex flex-col md:flex-row items-center justify-between gap-3 border-t border-blue-900">
                <div className="flex items-center gap-3">
                  <span className="bg-amber-500 text-slate-900 font-black text-xs px-2.5 py-1.5 rounded">PASO 1</span>
                  <div>
                    <p className="font-bold text-sm">Definir Cantidad Objetivo a Despachar Primero</p>
                    <p className="text-xs text-blue-200">Establece el número exacto de equipos que cargarás con la pistola de código de barras.</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 text-xs text-blue-200 font-bold">
                  <span>Cantidad Total:</span>
                  <span className="text-amber-400 text-2xl font-black">{unidadesDespachadas.length}</span>
                </div>
              </div>

              {/* CONTROLES PISTOLEO */}
              <div className="border-t border-slate-200 bg-slate-50 p-6">
                {activePlanId !== null && (() => {
                  const plan = unidadesDevolver.find((p) => p.id === activePlanId);
                  return plan ? (
                    <div className="bg-amber-50 border border-amber-300 rounded-lg p-3 text-xs text-amber-800 mb-4 flex justify-between items-center">
                      <div className="flex items-center space-x-2">
                        <Smartphone className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>🎯 <strong>Modo Devolución Activo:</strong> Cargando series para <strong>{plan.marca} {plan.modelo}</strong> → <strong>{plan.agencia}</strong></span>
                      </div>
                      <button onClick={() => { setActivePlanId(null); showNotification('Modo devolución cancelado.', 'info'); }} className="bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1 rounded text-[10px] font-bold">Volver a General</button>
                    </div>
                  ) : null;
                })()}

                <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
                  <div className="flex-1">
                    <h3 className="text-sm font-bold text-[#001e6c] flex items-center mb-1"><Barcode className="w-4 h-4 mr-1 text-amber-500" />Pistolear IMEI de Equipos</h3>
                    <p className="text-xs text-slate-500">
                      Escaneados: <strong className="text-slate-800">{unidadesDespachadas.length}</strong>
                      {scanLoading && <span className="ml-2 text-blue-600 animate-pulse font-semibold">Consultando Orderry…</span>}
                    </p>
                  </div>
                  <form onSubmit={handleImeiScanSubmit} className="flex gap-2 w-full md:w-auto">
                    <input ref={imeiRef} type="text" placeholder="Pistolear / Digitar IMEI aquí..." value={imeiInput} onChange={(e) => setImeiInput(e.target.value)} disabled={scanLoading}
                      className="p-2 border border-slate-300 rounded text-xs font-mono w-full md:w-64 focus:outline-none focus:ring-1 focus:ring-[#001e6c] disabled:bg-slate-200" />
                    <button type="submit" disabled={!imeiInput.trim() || scanLoading} className="bg-[#001e6c] hover:bg-[#00155a] text-white px-4 py-2 rounded text-xs font-bold transition disabled:opacity-50">
                      {scanLoading ? '…' : 'Escanear'}
                    </button>
                  </form>
                </div>

                <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 mt-4 pt-4 border-t border-slate-200">
                  <div className="flex-1">
                    <h3 className="text-sm font-bold text-[#001e6c] flex items-center mb-1">
                      <FileText className="w-4 h-4 mr-1 text-sky-600" />
                      Pistolear Orden de Servicio
                    </h3>
                    <p className="text-xs text-slate-500">
                      Por número de orden (ej. TCGT-12345). Agrega el equipo al mismo conduce.
                    </p>
                  </div>
                  <form onSubmit={handleOrdenScanSubmit} className="flex gap-2 w-full md:w-auto">
                    <input
                      ref={ordenRef}
                      type="text"
                      placeholder="Pistolear / Digitar Orden de Servicio…"
                      value={ordenInput}
                      onChange={(e) => setOrdenInput(e.target.value)}
                      disabled={scanLoading}
                      className="p-2 border border-slate-300 rounded text-xs font-mono w-full md:w-64 focus:outline-none focus:ring-1 focus:ring-sky-600 disabled:bg-slate-200"
                    />
                    <button
                      type="submit"
                      disabled={!ordenInput.trim() || scanLoading}
                      className="bg-sky-700 hover:bg-sky-800 text-white px-4 py-2 rounded text-xs font-bold transition disabled:opacity-50"
                    >
                      {scanLoading ? '…' : 'Buscar orden'}
                    </button>
                  </form>
                </div>

                {scanMessage.text && (
                  <div className={`mt-3 p-3 rounded-lg text-xs flex items-start space-x-2 ${scanMessage.type === 'error' ? 'bg-red-50 text-red-800 border border-red-200' : scanMessage.type === 'success' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-blue-50 text-blue-800 border border-blue-200'}`}>
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /><span>{scanMessage.text}</span>
                  </div>
                )}
              </div>

              {/* LISTA: Para DESPACHAR */}
              <div className="border-t border-slate-300">
                <div className="bg-[#00155a] px-6 py-2.5 text-white flex justify-between items-center">
                  <span className="font-bold text-xs uppercase tracking-wider">LISTADO DE EQUIPOS PARA DESPACHAR ({unidadesDespachadas.length})</span>
                  <span className="text-[11px] bg-emerald-600 border border-emerald-400 px-3 py-0.5 rounded font-bold">Carga Total Lista para Conduce</span>
                </div>
                <div className="p-4 bg-slate-50">
                  {unidadesDespachadas.length === 0 ? (
                    <div className="text-center py-6 text-slate-400"><Barcode className="w-8 h-8 mx-auto mb-2 text-slate-300" /><p className="text-xs">Proceda con el pistoleo de IMEIs u órdenes de servicio.</p></div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse border text-xs bg-white">
                        <thead>
                          <tr className="bg-slate-100 text-slate-600 text-[10px]">
                            <th className="p-2 border text-center w-8">No.</th>
                            <th className="p-2 border">IMEI / Serial</th>
                            <th className="p-2 border">No. Orden</th>
                            <th className="p-2 border">Marca</th>
                            <th className="p-2 border">Modelo</th>
                            <th className="p-2 border">Color</th>
                            <th className="p-2 border">Producto</th>
                            <th className="p-2 border">Canal de Ingreso</th>
                            <th className="p-2 border">Tipo de Ingreso</th>
                            <th className="p-2 border">Estatus</th>
                            <th className="p-2 border text-center">Acción (Reparada)</th>
                            <th className="p-2 border text-center">Estatus</th>
                            <th className="p-2 border text-center">—</th>
                          </tr>
                        </thead>
                        <tbody>
                          {unidadesDespachadas.map((item, idx) => (
                            <tr key={item.imei} className="hover:bg-slate-50">
                              <td className="p-2 border text-slate-400 font-bold text-center">{idx + 1}</td>
                              <td className="p-2 border font-mono font-bold text-emerald-700">{item.imei}</td>
                              <td className="p-2 border font-mono font-bold text-[#001e6c] whitespace-nowrap">{item.ordenNumero || '—'}</td>
                              <td className="p-2 border font-semibold text-slate-800">{item.marca}</td>
                              <td className="p-2 border text-slate-700">{item.modelo}</td>
                              <td className="p-2 border text-slate-600">{item.color ?? 'N/A'}</td>
                              <td className="p-2 border text-slate-600 max-w-[160px] truncate" title={item.producto}>{item.producto}</td>
                              <td className="p-2 border font-semibold text-[#001e6c]">{item.canalIngreso ?? 'N/A'}</td>
                              <td className="p-2 border text-slate-600">{item.tipoIngreso ?? 'N/A'}</td>
                              <td className="p-2 border">
                                <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${estadoBadgeClass(item.estado)}`}>{item.estado}</span>
                              </td>
                              <td className="p-2 border text-center">
                                {item.reparada === true ? (
                                  <span className="bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded text-[10px] font-bold inline-flex items-center gap-1"><Check className="w-3 h-3" />Reparada</span>
                                ) : item.reparada === false ? (
                                  <span className="bg-red-100 text-red-800 px-2 py-0.5 rounded text-[10px] font-bold">✗ No Reparada</span>
                                ) : (
                                  <span className="bg-slate-100 text-slate-500 px-2 py-0.5 rounded text-[10px]">Sin Info</span>
                                )}
                              </td>
                              <td className="p-2 border text-center">
                                <span className="bg-emerald-100 text-emerald-800 text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center"><Check className="w-3 h-3 mr-0.5" />Cargado</span>
                              </td>
                              <td className="p-2 border text-center">
                                <button onClick={() => setUnidadesDespachadas((p) => p.filter((_, i) => i !== idx))} className="text-red-500 hover:text-red-700" title="Remover"><Trash2 className="w-4 h-4" /></button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>

              {/* Botones acción */}
              <div className="bg-slate-100 px-6 py-4 flex justify-center items-center gap-4 border-t border-slate-300">
                {(() => {
                  const canSave = unidadesDespachadas.length > 0 && courrier !== '--CURRIER--' && numeroGuia.trim() !== '' && precinto.trim() !== '';
                  return (
                    <button
                      type="button"
                      onClick={handleSaveConduce}
                      disabled={isSaving || !canSave}
                      title={!canSave ? 'Completa: Courrier, Número de Guía y Precinto' : ''}
                      className="bg-[#0070c0] hover:bg-[#005ba3] text-white px-8 py-2.5 rounded font-bold text-xs shadow-md transition uppercase tracking-wider disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {isSaving ? 'Actualizando Orderry…' : 'Guardar e Imprimir Conduce'}
                    </button>
                  );
                })()}
                <button type="button" onClick={() => { setUnidadesDespachadas([]); setUnidadesDevolver([]); setActivePlanId(null); setScanMessage({ text: '', type: '' }); showNotification('Despacho cancelado.', 'info'); }} className="bg-red-600 hover:bg-red-700 text-white px-8 py-2.5 rounded font-bold text-xs shadow-md transition uppercase tracking-wider">Cancelar Lote</button>
              </div>
            </div>
          </div>
        )}

        {/* ══════════════ TAB HISTORIAL ══════════════ */}
        {activeTab === 'historial' && (
          <div className="bg-white rounded-xl border border-slate-300 shadow-lg overflow-hidden">
            <div className="p-6 border-b border-slate-200 bg-slate-50 flex flex-col md:flex-row justify-between items-center gap-4">
              <div>
                <h2 className="text-lg font-bold text-[#001e6c] flex items-center"><FileText className="w-5 h-5 mr-2" />Correlativos TCSAL</h2>
                <p className="text-xs text-slate-500">Historial verificado con control consecutivo.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 relative w-full md:w-auto">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input type="text" placeholder="Buscar IMEI, Conduce, Destinatario o Despachado por…" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') loadConducesFromServer(1); }} className="w-full md:w-80 pl-9 pr-4 py-2 border border-slate-300 rounded text-xs focus:outline-none focus:ring-1 focus:ring-[#001e6c]" />
                </div>
                <button onClick={() => loadConducesFromServer(1)} className="px-3 py-2 bg-[#001e6c] hover:bg-[#00155a] text-white font-bold rounded text-xs transition">Buscar</button>
                <button onClick={exportHistoryToExcel} className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded text-xs transition flex items-center gap-1"><FileText className="w-4 h-4" /> Exportar Excel</button>
              </div>
            </div>
            {historyTotal === 0 ? (
              <div className="p-12 text-center text-slate-400"><p className="text-sm">No hay conduces registrados.</p></div>
            ) : conduces.length === 0 ? (
              <div className="p-12 text-center text-slate-400"><p className="text-sm">No hay resultados para la búsqueda en esta página.</p></div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead><tr className="bg-slate-100 text-slate-600 font-bold border-b"><th className="p-3 border">No. Conduce</th><th className="p-3 border">Fecha / Hora</th><th className="p-3 border">Despachado por</th><th className="p-3 border">Tipo Destino</th><th className="p-3 border">Guía / Courier</th><th className="p-3 border">Precinto</th><th className="p-3 border text-center">Unidades</th><th className="p-3 border text-center">Acciones</th></tr></thead>
                  <tbody className="divide-y divide-slate-200">
                    {conduces.map((cond) => (
                      <tr key={cond.id} className="hover:bg-slate-50">
                        <td className="p-3 border font-bold font-mono text-[#001e6c]">{cond.id}</td>
                        <td className="p-3 border whitespace-nowrap"><div className="font-semibold text-slate-700">{formatHistoryDateTime(cond.fecha).date}</div><div className="text-[10px] font-mono text-slate-500">{formatHistoryDateTime(cond.fecha).time}</div></td>
                        <td className="p-3 border"><div className="font-semibold text-slate-800">{(String(cond.despachadoPor || '').trim() || dispatchUserName || 'Sin dato')}</div></td>
                        <td className="p-3 border"><div className="font-bold text-slate-800">{cond.operador !== '--OPERADOR--' ? cond.operador : cond.retail !== '--RETAIL--' ? cond.retail : cond.origen}</div><div className="text-[10px] text-slate-500">{cond.dealer} • {cond.sucursal}</div></td>
                        <td className="p-3 border"><span className="font-semibold text-slate-700">{cond.courrier}</span><div className="text-[10px] font-mono text-slate-500">Guía: {cond.numeroGuia || 'N/A'}</div></td>
                        <td className="p-3 border font-mono font-bold text-slate-600">{cond.precinto || 'Sin Precinto'}</td>
                        <td className="p-3 border text-center"><span className="bg-emerald-100 text-emerald-800 font-black px-2 py-1 rounded text-[10px]">{cond.unidadesDespachadas.length} escaneados</span></td>
                        <td className="p-3 border text-center">
                          <div className="flex justify-center space-x-2">
                            <button onClick={() => setSelectedConduce(cond)} className="bg-[#001e6c] hover:bg-[#00155a] text-white px-2.5 py-1.5 rounded font-bold text-[10px] flex items-center transition"><Printer className="w-3.5 h-3.5 mr-1 text-amber-400" />Vista Ficha</button>
                            {authRole === 'admin' && (
                              <button onClick={async () => { if (!confirm('¿Eliminar este Conduce? También se eliminará de Supabase.')) return; try { const r = await fetch('/api/despacho/save-sheet', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: cond.id }) }); const d = await r.json(); if (d.ok) { showNotification(`🗑️ Eliminado de Supabase (${d.deleted} filas).`); await loadConducesFromServer(historyPage); } else showNotification(`⚠️ Supabase: ${d.error || 'No se pudo eliminar.'}`, 'error'); } catch { showNotification('⚠️ No se pudo conectar con Supabase.', 'error'); } }} className="text-red-600 hover:text-red-900 font-bold px-1.5 py-1"><Trash2 className="w-4 h-4" /></button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {historyTotal > 0 && (
              <div className="px-6 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-600">Página {historyPage} de {totalHistoryPages} • {historyTotal} conduces</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => loadConducesFromServer(historyPage - 1)}
                    disabled={historyLoading || historyPage <= 1}
                    className="px-3 py-1 rounded border border-slate-300 bg-white text-slate-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >Anterior</button>
                  <button
                    type="button"
                    onClick={() => loadConducesFromServer(historyPage + 1)}
                    disabled={historyLoading || historyPage >= totalHistoryPages}
                    className="px-3 py-1 rounded border border-slate-300 bg-white text-slate-700 disabled:opacity-50 disabled:cursor-not-allowed"
                  >Siguiente</button>
                </div>
              </div>
            )}
            {historyLoading && <div className="px-6 py-3 text-xs text-slate-500 border-t border-slate-200">Sincronizando historial desde Supabase…</div>}
          </div>
        )}

        {/* ══════════════ TAB REPORTE (MOTOR DE REPORTE) ══════════════ */}
        {activeTab === 'reporte' && (
          <div className="bg-white rounded-xl border border-slate-300 shadow-lg overflow-hidden space-y-6 p-6">
            <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[#001e6c] flex items-center"><Printer className="w-5 h-5 mr-2 text-amber-500 animate-pulse" />Motor de Reporte de Despachos</h2>
                <p className="text-xs text-slate-500">Consulte y extraiga reportes de todas las unidades despachadas en Supabase.</p>
              </div>
              <div className="flex flex-col items-stretch sm:items-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleSyncOrderryFields}
                  disabled={syncingOrderryFields || syncingHistorialBackfill}
                  className="flex items-center justify-center gap-2 px-4 py-2 bg-violet-700 hover:bg-violet-600 disabled:opacity-60 text-white text-xs font-bold rounded-lg transition"
                  title="Trae de Orderry: POP, Color, PDV, IN Courier, Completado en, Cerrado, etc."
                >
                  <RefreshCw className={`w-4 h-4 ${syncingOrderryFields ? 'animate-spin' : ''}`} />
                  {syncingOrderryFields ? 'Sincronizando Orderry…' : 'Sincronizar campos desde Orderry'}
                </button>
                {orderrySyncProgress && syncingOrderryFields && (
                  <span className="text-[10px] text-violet-700 font-mono">
                    Lote {orderrySyncProgress.batch} · {orderrySyncProgress.updated} actualizadas
                    {orderrySyncProgress.pending != null ? ` · ${orderrySyncProgress.pending} pendientes` : ''}
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleHistorialBackfill}
                  disabled={syncingHistorialBackfill || syncingOrderryFields}
                  className="flex items-center justify-center gap-2 px-4 py-2 bg-amber-700 hover:bg-amber-600 disabled:opacity-60 text-white text-xs font-bold rounded-lg transition"
                  title="Lote rápido (25 órdenes). Backfill completo ya hecho vía CLI: orderry:backfill-historial:apply"
                >
                  <RefreshCw className={`w-4 h-4 ${syncingHistorialBackfill ? 'animate-spin' : ''}`} />
                  {syncingHistorialBackfill ? 'Registrando fechas…' : 'Backfill fechas (lote API)'}
                </button>
                {historialBackfillProgress && syncingHistorialBackfill && (
                  <span className="text-[10px] text-amber-800 font-mono">
                    Lote {historialBackfillProgress.batch} · {historialBackfillProgress.inserted} registradas
                    {historialBackfillProgress.pending != null ? ` · ${historialBackfillProgress.pending} pendientes` : ''}
                  </span>
                )}
              </div>
            </div>

            {/* FILTROS FILA 1 */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Fecha Inicio</label>
                <input type="date" value={reportStartDate} onChange={(e) => setReportStartDate(e.target.value)} className="w-full p-2 border border-slate-300 rounded focus:outline-none" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Fecha Fin</label>
                <input type="date" value={reportEndDate} onChange={(e) => setReportEndDate(e.target.value)} className="w-full p-2 border border-slate-300 rounded focus:outline-none" />
              </div>
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Marca</label>
                <select value={reportMarca} onChange={(e) => setReportMarca(e.target.value)} className="w-full p-2 bg-white border border-slate-300 rounded focus:outline-none">
                  <option value="ALL">-- TODAS --</option>
                  {Array.from(new Set(reportRows.map(r => r.marca || r.Marca).filter(Boolean))).map(m => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">DOA</label>
                <select value={reportDoa} onChange={(e) => setReportDoa(e.target.value)} className="w-full p-2 bg-white border border-slate-300 rounded focus:outline-none">
                  <option value="ALL">-- TODOS --</option>
                  <option value="true">SÓLO DOA</option>
                  <option value="false">SÓLO ESTÁNDAR</option>
                </select>
              </div>
            </div>

            {/* FILTROS FILA 2 */}
            <div
              className={`grid grid-cols-1 gap-4 text-xs pt-2 ${
                reportTemplate === 'PLANTILLA_CLARO_MENSUAL'
                  ? 'md:grid-cols-2 lg:grid-cols-5'
                  : 'md:grid-cols-4'
              }`}
            >
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Plantilla de Reporte</label>
                <select value={reportTemplate} onChange={(e) => setReportTemplate(e.target.value)} className="w-full p-2 bg-white border border-slate-300 rounded focus:outline-none">
                  <option value="TCW_MASTER">TCW Master (Interno)</option>
                  <option value="PLANTILLA_CLARO_MENSUAL">Claro Mensual (Plantilla)</option>
                  <option value="PLANTILLA_SERVITOTAL">Servitotal (Plantilla)</option>
                  <option value="PLANTILLA_PRONET">Pronet (Plantilla)</option>
                  <option value="HISTORIAL_MOVIMIENTOS_ESTADO">Historial de Movimientos por Estado</option>
                </select>
              </div>
              {reportTemplate === 'PLANTILLA_CLARO_MENSUAL' ? (
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">Fuente Claro Mensual</label>
                  <select
                    value={reportClaroSource}
                    onChange={(e) => setReportClaroSource(e.target.value as 'ordery_master' | 'conduce')}
                    className="w-full p-2 bg-white border border-slate-300 rounded focus:outline-none"
                  >
                    <option value="ordery_master">Orderry maestro + bitácora (recomendado)</option>
                    <option value="conduce">Legacy: conduces + enriquecimiento</option>
                  </select>
                </div>
              ) : null}
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Región (Enrutamiento)</label>
                <select value={reportRegion} onChange={(e) => setReportRegion(e.target.value as any)} className="w-full p-2 bg-white border border-slate-300 rounded focus:outline-none">
                  <option value="TODOS">-- TODOS (Nacional) --</option>
                  <option value="GAM">GAM (Guatemala)</option>
                  <option value="NO GAM">NO GAM (Departamentos)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">Buscar (IMEI, Conduce, etc.)</label>
                <input type="text" placeholder="Escriba término de búsqueda..." value={reportSearchTerm} onChange={(e) => setReportSearchTerm(e.target.value)} className="w-full p-2 border border-slate-300 rounded focus:outline-none" />
              </div>
              <div className="flex items-end gap-2">
                <button onClick={loadReport} disabled={reportLoading} className="flex-1 py-2 bg-[#001e6c] hover:bg-[#00155a] text-white font-bold rounded transition">
                  {reportLoading ? 'Cargando...' : 'Buscar'}
                </button>
                <button onClick={exportReportToCsv} className="flex-1 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded transition flex items-center justify-center gap-1">
                  <FileText className="w-4 h-4" /> Exportar Excel
                </button>
              </div>
            </div>

            {reportNetworkError ? (
              <div className="mb-3 p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-sm flex flex-wrap items-center gap-3">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <span className="flex-1 min-w-[12rem]">{reportNetworkError}</span>
                {reportRows.length > 0 ? (
                  <span className="text-xs text-amber-800">Mostrando último resultado cargado ({reportRows.length} filas).</span>
                ) : null}
                <button
                  type="button"
                  onClick={() => loadReport()}
                  disabled={reportLoading}
                  className="px-3 py-1.5 bg-[#001e6c] text-white text-xs font-bold rounded hover:bg-[#00155a] disabled:opacity-50 inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Reintentar
                </button>
              </div>
            ) : null}

            {/* TABLA DE RESULTADOS */}
            {reportLoading ? (
              <div className="p-12 text-center text-slate-500 animate-pulse">
                {reportTemplate === 'PLANTILLA_PRONET'
                  ? 'Generando reporte PRONET (Supabase + enriquecimiento Orderry)...'
                  : reportTemplate === 'PLANTILLA_SERVITOTAL'
                    ? 'Generando reporte Servitotal...'
                    : reportTemplate === 'PLANTILLA_CLARO_MENSUAL'
                      ? reportClaroSource === 'ordery_master'
                        ? 'Generando Claro Mensual (Orderry maestro + movimientos verificables)...'
                        : 'Generando reporte Claro (conduces + enriquecimiento Orderry)...'
                      : 'Generando reporte de la base de datos...'}
              </div>
            ) : reportRows.length === 0 ? (
              <div className="p-12 text-center text-slate-400 border border-dashed rounded bg-slate-50 space-y-2">
                <p>
                  {reportTemplate === 'PLANTILLA_PRONET' || reportTemplate === 'PLANTILLA_SERVITOTAL'
                    ? 'No se encontraron órdenes para esta plantilla con los filtros seleccionados.'
                    : reportTemplate === 'PLANTILLA_CLARO_MENSUAL' && reportClaroSource === 'ordery_master'
                      ? 'No hay órdenes Claro con movimiento de etapa verificable en el rango de fechas (fuente Orderry maestro).'
                      : 'No se encontraron registros de despachos con los filtros seleccionados.'}
                </p>
                {reportHint ? (
                  <p className="text-xs text-amber-700 max-w-2xl mx-auto">{reportHint}</p>
                ) : reportTemplate === 'PLANTILLA_PRONET' ? (
                  <p className="text-xs text-slate-500 max-w-2xl mx-auto">
                    El reporte PRONET filtra órdenes con <strong>CANAL DE INGRESO = FUNDACION GENESIS</strong> en Orderry
                    (también consulta Supabase). Pruebe sin filtro de fechas si el rango actual excluye las órdenes.
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-lg shadow-inner">
                {reportTemplate === 'HISTORIAL_MOVIMIENTOS_ESTADO' ? (
                  <>
                  <p className="text-[10px] text-slate-500 px-2 py-1 bg-slate-50 border-b">
                    Vista previa parcial. <strong>Exportar Excel</strong> incluye 42 columnas de fecha por estado.
                    Solo se llena <strong>Fecha Orden Creada</strong> y la columna del <strong>estado actual</strong>;
                    el resto requiere webhook (<code className="text-[9px]">Order.Status.Changed</code>).
                    Al cambiar plantilla se recarga automáticamente; use <strong>Buscar</strong> si ajusta filtros.
                  </p>
                  <table className="w-full text-left border-collapse text-[11px] whitespace-nowrap">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 font-bold border-b">
                        <th className="p-3 border">Orden #</th>
                        <th className="p-3 border">Estado actual</th>
                        <th className="p-3 border">Nota historial</th>
                        <th className="p-3 border">Cliente</th>
                        <th className="p-3 border">Grupo dispositivo</th>
                        <th className="p-3 border">Marca</th>
                        <th className="p-3 border">Modelo</th>
                        <th className="p-3 border">IMEI</th>
                        <th className="p-3 border">Fecha Orden Creada</th>
                        <th className="p-3 border">Fecha En Diagnóstico</th>
                        <th className="p-3 border">Fecha En Reparación</th>
                        <th className="p-3 border">Fecha Para Devolución</th>
                        <th className="p-3 border">Fecha Entregado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {reportRows.slice((reportPage - 1) * reportPageSize, reportPage * reportPageSize).map((r, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 border-b">
                          <td className="p-3 border font-bold font-mono text-[#001e6c]">{r['Orden #'] || '—'}</td>
                          <td className="p-3 border">{r['Estado actual'] || '—'}</td>
                          <td className="p-3 border max-w-[200px] truncate text-[10px] text-slate-600" title={r['Nota historial']}>{r['Nota historial'] || '—'}</td>
                          <td className="p-3 border">{r['Nombre del cliente'] || '—'}</td>
                          <td className="p-3 border">{r['Grupo de dispositivo'] || '—'}</td>
                          <td className="p-3 border">{r['Marca'] || '—'}</td>
                          <td className="p-3 border">{r['Modelo'] || '—'}</td>
                          <td className="p-3 border font-mono">{r['IMEI'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha Orden Creada'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha En Diagnóstico'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha En Reparación'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha Para Devolución'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha Entregado'] || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </>
                ) : reportTemplate === 'PLANTILLA_CLARO_MENSUAL' ? (
                  <table className="w-full text-left border-collapse text-[11px] whitespace-nowrap">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 font-bold border-b">
                        <th className="p-3 border">Orden</th>
                        <th className="p-3 border">Oficina Ventas</th>
                        <th className="p-3 border">CAC o Canal</th>
                        <th className="p-3 border">Tipo Cliente</th>
                        <th className="p-3 border text-center">GAM / NO GAM</th>
                        <th className="p-3 border">Imei / Serie</th>
                        <th className="p-3 border">Falla</th>
                        <th className="p-3 border">Garantía</th>
                        <th className="p-3 border">Estatus</th>
                        <th className="p-3 border">Tipo de Garantía</th>
                        <th className="p-3 border">Recepción Taller</th>
                        <th className="p-3 border">Reparación CSA</th>
                        <th className="p-3 border">Envío CAC</th>
                        <th className="p-3 border">Entrega CAC</th>
                        <th className="p-3 border">Grupo Ganado</th>
                        <th className="p-3 border">Devolver</th>
                        <th className="p-3 border">Cliente</th>
                        <th className="p-3 border">Teléfono</th>
                        <th className="p-3 border">Marca</th>
                        <th className="p-3 border">Modelo SAP</th>
                        <th className="p-3 border">Falla por Tienda</th>
                        <th className="p-3 border">Reparación realizada</th>
                        <th className="p-3 border">Fecha creación Folio</th>
                        <th className="p-3 border">Fecha envío por tienda</th>
                        <th className="p-3 border">Motivo no aplica</th>
                        <th className="p-3 border">Técnico</th>
                        <th className="p-3 border">No. Guía envío CAC</th>
                        <th className="p-3 border">Justificación tiempo</th>
                        <th className="p-3 border">Estado SLA</th>
                        <th className="p-3 border">Diferencia SLA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {reportRows.slice((reportPage - 1) * reportPageSize, reportPage * reportPageSize).map((r, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 border-b">
                          <td className="p-3 border font-bold font-mono text-[#001e6c]">{r['Taller'] || '—'}</td>
                          <td className="p-3 border font-semibold text-slate-700">{r['Oficina Ventas'] || '—'}</td>
                          <td className="p-3 border font-semibold text-slate-700">{r['CAC o Canal'] || '—'}</td>
                          <td className="p-3 border">{r['Tipo Cliente'] || '—'}</td>
                          <td className="p-3 border">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                              r['GAM / NO GAM'] === 'GAM' ? 'bg-blue-100 text-blue-800' :
                              r['GAM / NO GAM'] === 'NO GAM' ? 'bg-orange-100 text-orange-800' :
                              'bg-slate-100 text-slate-800'
                            }`}>{r['GAM / NO GAM']}</span>
                          </td>
                          <td className="p-3 border font-mono font-bold text-slate-800">{r['IMEI'] || '—'}</td>
                          <td className="p-3 border">{r['Falla'] || '—'}</td>
                          <td className="p-3 border">{r['Garantía'] || '—'}</td>
                          <td className="p-3 border">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              r['Estatus'] === 'REPARADO' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                            }`}>{r['Estatus'] || '—'}</span>
                          </td>
                          <td className="p-3 border text-slate-500 font-semibold text-[10px]">{r['Tipos de Garantía'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha Recepción Taller CSA'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha reparación CSA'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha Envío CAC'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha entrega CAC'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha Grupo Ganado'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha Devolver'] || '—'}</td>
                          <td className="p-3 border">{r['Cliente'] || '—'}</td>
                          <td className="p-3 border font-mono">{r['Teléfono'] || '—'}</td>
                          <td className="p-3 border">{r['Marca'] || '—'}</td>
                          <td className="p-3 border">{r['Modelo SAP'] || '—'}</td>
                          <td className="p-3 border max-w-xs truncate" title={r['Falla reportada por Tienda']}>{r['Falla reportada por Tienda'] || '—'}</td>
                          <td className="p-3 border max-w-xs truncate" title={r['Reparación realizada']}>{r['Reparación realizada'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha creación Folio'] || '—'}</td>
                          <td className="p-3 border font-mono text-[10px]">{r['Fecha envío por parte tienda CAC'] || '—'}</td>
                          <td className="p-3 border">{r['Motivo por que no aplica'] || '—'}</td>
                          <td className="p-3 border">{r['Usuario o Técnico'] || '—'}</td>
                          <td className="p-3 border font-mono">{r['No Guía envío CAC'] || '—'}</td>
                          <td className="p-3 border max-w-xs truncate" title={r['Justificación fuera SLA']}>{r['Justificación fuera SLA'] || '—'}</td>
                          <td className="p-3 border text-center">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              r['Estado SLA'] === 'Dentro SLA' ? 'bg-emerald-100 text-emerald-800' :
                              r['Estado SLA'] === 'Fuera SLA' ? 'bg-rose-100 text-rose-800' :
                              r['Estado SLA'] === 'En curso' ? 'bg-sky-100 text-sky-800' :
                              'bg-slate-100 text-slate-600'
                            }`}>{r['Estado SLA'] || '—'}</span>
                          </td>
                          <td className="p-3 border text-center font-bold font-mono text-slate-600">{r['Diferencia SLA'] || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : reportTemplate === 'PLANTILLA_SERVITOTAL' ? (
                  <table className="w-full text-left border-collapse text-[11px] whitespace-nowrap">
                    <thead>
                      <tr className="bg-[#001e6c] text-white font-bold border-b">
                        <th className="p-3 border">FECHA INGRESO</th>
                        <th className="p-3 border">ORDEN</th>
                        <th className="p-3 border">ESTADO</th>
                        <th className="p-3 border">CLIENTE</th>
                        <th className="p-3 border">PRODUCTO</th>
                        <th className="p-3 border">MARCA</th>
                        <th className="p-3 border">MODELO</th>
                        <th className="p-3 border">FOLIO</th>
                        <th className="p-3 border">Fecha para Devolver</th>
                        <th className="p-3 border">ENTREGADO</th>
                        <th className="p-3 border">REPARACION</th>
                        <th className="p-3 border">MAL FUNCIONAMIENTO</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {reportRows.slice((reportPage - 1) * reportPageSize, reportPage * reportPageSize).map((r, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 border-b">
                          <td className="p-3 border font-mono">{r['FECHA INGRESO'] || '—'}</td>
                          <td className="p-3 border font-bold font-mono text-[#001e6c]">{r['ORDEN'] || '—'}</td>
                          <td className="p-3 border">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                              {r['ESTADO'] || '—'}
                            </span>
                          </td>
                          <td className="p-3 border font-semibold">{r['CLIENTE'] || '—'}</td>
                          <td className="p-3 border">{r['PRODUCTO'] || '—'}</td>
                          <td className="p-3 border">{r['MARCA'] || '—'}</td>
                          <td className="p-3 border font-mono">{r['MODELO'] || '—'}</td>
                          <td className="p-3 border font-mono">{r['FOLIO'] || '—'}</td>
                          <td className="p-3 border font-mono">{r['Fecha para Devolver'] || '—'}</td>
                          <td className="p-3 border font-mono">{r['ENTREGADO'] || '—'}</td>
                          <td className="p-3 border max-w-xs truncate" title={r['REPARACION']}>{r['REPARACION'] || '—'}</td>
                          <td className="p-3 border max-w-xs truncate" title={r['MAL FUNCIONAMIENTO']}>{r['MAL FUNCIONAMIENTO'] || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : reportTemplate === 'PLANTILLA_PRONET' ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[10px] whitespace-nowrap min-w-[1800px]">
                      <thead>
                        <tr className="bg-[#001e6c] text-white font-bold border-b">
                          <th className="p-2 border">Fecha de Ingreso</th>
                          <th className="p-2 border">Orden de servicio</th>
                          <th className="p-2 border">Numero de Guia</th>
                          <th className="p-2 border">IMEI</th>
                          <th className="p-2 border">Marca</th>
                          <th className="p-2 border">Modelo</th>
                          <th className="p-2 border">DNI</th>
                          <th className="p-2 border">Nombre del Cliente</th>
                          <th className="p-2 border">Población</th>
                          <th className="p-2 border">Sucursal</th>
                          <th className="p-2 border">Garantia Si/No</th>
                          <th className="p-2 border">Diagnostico</th>
                          <th className="p-2 border">Ingreso</th>
                          <th className="p-2 border">REPARACION</th>
                          <th className="p-2 border">Nuevo IMEI</th>
                          <th className="p-2 border">ESTATUS</th>
                          <th className="p-2 border">Teléfono del cliente</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {reportRows.slice((reportPage - 1) * reportPageSize, reportPage * reportPageSize).map((r, idx) => (
                          <tr key={idx} className="hover:bg-slate-50 border-b">
                            <td className="p-2 border font-mono">{r['Fecha de Ingreso'] || '—'}</td>
                            <td className="p-2 border font-bold font-mono text-[#001e6c]">{r['Orden de servicio'] || '—'}</td>
                            <td className="p-2 border font-mono">{r['Numero de Guia'] || '—'}</td>
                            <td className="p-2 border font-mono">{r['IMEI'] || '—'}</td>
                            <td className="p-2 border">{r['Marca'] || '—'}</td>
                            <td className="p-2 border font-mono">{r['Modelo'] || '—'}</td>
                            <td className="p-2 border font-mono">{r['DNI'] || '—'}</td>
                            <td className="p-2 border font-semibold max-w-[140px] truncate" title={r['Nombre del Cliente']}>{r['Nombre del Cliente'] || '—'}</td>
                            <td className="p-2 border max-w-[140px] truncate" title={r['Población']}>{r['Población'] || '—'}</td>
                            <td className="p-2 border">{r['Sucursal'] || '—'}</td>
                            <td className="p-2 border text-center">{r['Garantia Si/No'] || '—'}</td>
                            <td className="p-2 border max-w-[140px] truncate" title={r['Diagnostico']}>{r['Diagnostico'] || '—'}</td>
                            <td className="p-2 border">{r['Ingreso'] || '—'}</td>
                            <td className="p-2 border max-w-[160px] truncate" title={r['REPARACION']}>{r['REPARACION'] || '—'}</td>
                            <td className="p-2 border font-mono">{r['Nuevo IMEI'] || '—'}</td>
                            <td className="p-2 border">
                              <span className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-amber-100 text-amber-800">
                                {r['ESTATUS'] || '—'}
                              </span>
                            </td>
                            <td className="p-2 border font-mono">{r['Teléfono del cliente'] || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-[11px] whitespace-nowrap">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 font-bold border-b">
                        <th className="p-3 border">No. Conduce</th>
                        <th className="p-3 border">Fecha</th>
                        <th className="p-3 border">Despachado Por</th>
                        <th className="p-3 border">Agencia / Cliente</th>
                        <th className="p-3 border">Courier / Guía</th>
                        <th className="p-3 border">IMEI / Serie</th>
                        <th className="p-3 border">Orden</th>
                        <th className="p-3 border">Marca / Modelo</th>
                        <th className="p-3 border">Estado</th>
                        <th className="p-3 border text-center">DOA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {reportRows.slice((reportPage - 1) * reportPageSize, reportPage * reportPageSize).map((r, idx) => (
                        <tr key={idx} className="hover:bg-slate-50">
                          <td className="p-3 border font-bold font-mono text-[#001e6c]">{r.conduceId || r['No. Conduce']}</td>
                          <td className="p-3 border text-slate-500 font-mono text-[10px]">{
                            r.fecha ? (formatHistoryDateTime(r.fecha).date + ' ' + formatHistoryDateTime(r.fecha).time) : (r['Fecha/Hora'] || '—')
                          }</td>
                          <td className="p-3 border font-semibold text-slate-700">{r.despachadoPor || r['Despachado Por'] || '—'}</td>
                          <td className="p-3 border">
                            <span className="font-bold text-slate-900">{r.dealer || r.retail || r.operador || r.Dealer || r.Retail || r.Operador || '—'}</span>
                            {(r.sucursal || r.Sucursal) && <span className="text-[10px] text-slate-500 block">Sucursal: {r.sucursal || r.Sucursal}</span>}
                          </td>
                          <td className="p-3 border">
                            {r.courrier || r.Courier || '—'} / <span className="font-mono text-[10px] font-semibold text-slate-600">{r.numeroGuia || r['Guía Courier'] || '—'}</span>
                          </td>
                          <td className="p-3 border font-mono font-bold text-slate-800">
                            {r.imei || r.IMEI} {(r.serie || r.Serie) && <span className="text-slate-500 font-normal text-[9px] block">SN: {r.serie || r.Serie}</span>}
                          </td>
                          <td className="p-3 border font-mono text-slate-600">{r.orderName || r['Nombre Orden'] || '—'}</td>
                          <td className="p-3 border"><span className="bg-slate-100 text-slate-800 text-[10px] px-1.5 py-0.5 rounded font-bold mr-1">{r.marca || r.Marca}</span> {r.modelo || r.Modelo}</td>
                          <td className="p-3 border"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${estadoBadgeClass(r.estado || r.Estado)}`}>{r.estado || r.Estado}</span></td>
                          <td className="p-3 border text-center font-bold">
                            {(r.doa !== undefined ? r.doa : (r.DOA === 'SÍ')) ? (
                              <span className="text-red-600 bg-red-50 border border-red-200 px-2 py-0.5 rounded">SÍ</span>
                            ) : (
                              <span className="text-slate-400">NO</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
            
            {!reportLoading && reportRows.length > 0 && (
              <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm text-slate-500">
                  Mostrando {(reportPage - 1) * reportPageSize + 1} a {Math.min(reportPage * reportPageSize, reportRows.length)} de {reportRows.length} registros
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setReportPage(p => Math.max(1, p - 1))}
                    disabled={reportPage === 1}
                    className="px-3 py-1 bg-slate-100 text-slate-600 rounded disabled:opacity-50 font-semibold"
                  >
                    Anterior
                  </button>
                  <span className="font-bold text-[#001e6c] px-3">
                    Hoja {reportPage} de {Math.ceil(reportRows.length / reportPageSize)}
                  </span>
                  <button
                    onClick={() => setReportPage(p => Math.min(Math.ceil(reportRows.length / reportPageSize), p + 1))}
                    disabled={reportPage === Math.ceil(reportRows.length / reportPageSize)}
                    className="px-3 py-1 bg-[#001e6c] text-white rounded disabled:opacity-50 font-semibold"
                  >
                    Siguiente
                  </button>
                </div>
              </div>
              {reportTemplate === 'PLANTILLA_CLARO_MENSUAL' &&
                reportClaroSource === 'ordery_master' &&
                reportClaroMeta && (
                  <p className="text-xs text-slate-600 max-w-4xl">
                    Fuente Orderry maestro: el total son órdenes{' '}
                    <strong>OPERADOR / Distribuidor Claro</strong> con al menos un movimiento de etapa
                    verificable entre las fechas del filtro ({reportRows.length} filas).
                    {typeof reportClaroMeta.ordersWithMovementAllChannelsInRange === 'number' &&
                    reportClaroMeta.ordersWithMovementAllChannelsInRange > reportRows.length ? (
                      <>
                        {' '}
                        En el mismo rango hay{' '}
                        {reportClaroMeta.ordersWithMovementAllChannelsInRange} órdenes con movimiento (todos
                        los canales); {reportClaroMeta.ordersWithMovementAllChannelsInRange - reportRows.length}{' '}
                        quedan fuera por canal (p. ej. RETEILER — TCGT-544923).
                      </>
                    ) : null}{' '}
                    El backfill mejora fechas en bitácora; no suma filas hasta que esas órdenes tengan etapa
                    calificada en este rango.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* ══════════════ TAB SAP (INGRESO EQUIPOS SAP) ══════════════ */}
        {activeTab === 'sap' && (
          <div className="space-y-6">
            {/* PANEL DE REGISTRO */}
            <div className="bg-white rounded-xl border border-slate-300 shadow-lg overflow-hidden">
              <div className="p-6 border-b border-slate-200 bg-slate-50 flex justify-between items-center">
                <div>
                  <h2 className="text-lg font-bold text-[#001e6c] flex items-center"><Smartphone className="w-5 h-5 mr-2 text-emerald-600" />Ingreso de Equipos SAP</h2>
                  <p className="text-xs text-slate-500">Escanee el IMEI físico de unidades que ya han pasado por Orderry para registrarlas en SAP.</p>
                </div>
              </div>

              <div className="p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Formulario de escaneo */}
                <form onSubmit={addSapToBatch} className="space-y-4 text-xs">
                  <div className="bg-slate-50 p-4 rounded border border-slate-200 space-y-3">
                    <h3 className="font-bold text-slate-800 text-xs border-b pb-1 flex justify-between items-center">
                      <span>DATOS DE LA UNIDAD</span>
                      {sapLoading && <span className="text-[10px] text-blue-600 animate-spin">⌛</span>}
                    </h3>

                    {/* IMEI Físico */}
                    <div>
                      <label className="block font-bold text-slate-700 uppercase mb-1">IMEI Físico</label>
                      <input
                        type="text"
                        placeholder="Escanee o digite IMEI..."
                        value={sapImei}
                        onChange={(e) => {
                          const val = e.target.value;
                          setSapImei(val);
                          if (sapImeiTimeoutRef.current) clearTimeout(sapImeiTimeoutRef.current);
                          if (val.trim().length < 14) {
                            setSapFoundInOrderry(null);
                            setSapOrdenServicio('');
                            setSapEstatus('');
                            setSapFechaAceptado('');
                            if (val.trim().length === 0) {
                              setSapMarca('');
                              setSapModelo('');
                              setSapMessage({ text: '', type: '' });
                            }
                          } else {
                            sapImeiTimeoutRef.current = setTimeout(() => {
                              handleLookupSapImei(val);
                            }, 500);
                          }
                        }}
                        className="w-full p-2 border border-slate-300 rounded font-mono font-bold text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#001e6c]"
                        autoFocus
                      />
                      {sapMessage.text && (
                        <p className={`mt-1 font-semibold text-[10px] ${sapMessage.type === 'error' ? 'text-red-600' : sapMessage.type === 'success' ? 'text-emerald-600' : 'text-blue-600'}`}>
                          {sapMessage.text}
                        </p>
                      )}
                    </div>

                    {/* Agencia */}
                    <div>
                      <label className="block font-bold text-slate-700 uppercase mb-1">Agencia</label>
                      <input type="text" placeholder="Autofilled / Agencia Destinataria" value={sapAgencia} onChange={(e) => setSapAgencia(e.target.value)} className="w-full p-2 border border-slate-300 rounded font-bold" />
                    </div>

                    {/* No. De Documento */}
                    <div>
                      <label className="block font-bold text-slate-700 uppercase mb-1">No. De Documento</label>
                      <input type="text" placeholder="Orden o Documento" value={sapDocumento} onChange={(e) => setSapDocumento(e.target.value)} className="w-full p-2 border border-slate-300 rounded font-mono" />
                    </div>

                    {/* Nuevos Campos Orderry */}
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">Orden Servicio</label>
                        <input type="text" placeholder="TCGT-..." value={sapOrdenServicio} readOnly className="w-full p-2 bg-slate-100 border border-slate-300 rounded font-mono font-bold text-slate-600 text-[11px]" />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">Estatus</label>
                        <input type="text" placeholder="Estatus" value={sapEstatus} readOnly className="w-full p-2 bg-slate-100 border border-slate-300 rounded font-bold text-blue-700 text-[11px]" />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 uppercase mb-1 text-[10px]">Fecha Aceptado</label>
                        <input type="text" placeholder="Fecha" value={sapFechaAceptado} readOnly className="w-full p-2 bg-slate-100 border border-slate-300 rounded text-[11px] text-slate-600 font-mono" />
                      </div>
                    </div>

                    {/* Guía & Material */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-bold text-slate-700 uppercase mb-1">Guía</label>
                        <input type="text" placeholder="Código de Guía" value={sapGuia} onChange={(e) => setSapGuia(e.target.value)} className="w-full p-2 border border-slate-300 rounded" />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 uppercase mb-1">Material</label>
                        <input type="text" placeholder="Material SAP" value={sapMaterial} onChange={(e) => setSapMaterial(e.target.value)} className="w-full p-2 border border-slate-300 rounded font-mono font-bold text-emerald-800" />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-bold text-slate-700 uppercase mb-1">
                          Marca
                          {sapMarcaModeloEditable && sapImei.trim() && (
                            <span className="ml-1 text-[9px] font-semibold text-amber-700 normal-case">(manual)</span>
                          )}
                        </label>
                        <input
                          type="text"
                          placeholder={sapMarcaModeloEditable ? 'Ingrese marca' : 'Marca'}
                          value={sapMarca}
                          readOnly={!sapMarcaModeloEditable}
                          onChange={(e) => setSapMarca(e.target.value)}
                          className={`w-full p-2 border border-slate-300 rounded font-bold ${
                            sapMarcaModeloEditable
                              ? 'bg-white text-slate-900 focus:outline-none focus:ring-1 focus:ring-amber-400'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 uppercase mb-1">
                          Modelo
                          {sapMarcaModeloEditable && sapImei.trim() && (
                            <span className="ml-1 text-[9px] font-semibold text-amber-700 normal-case">(manual)</span>
                          )}
                        </label>
                        <input
                          type="text"
                          placeholder={sapMarcaModeloEditable ? 'Ingrese modelo' : 'Modelo'}
                          value={sapModelo}
                          readOnly={!sapMarcaModeloEditable}
                          onChange={(e) => setSapModelo(e.target.value)}
                          className={`w-full p-2 border border-slate-300 rounded ${
                            sapMarcaModeloEditable
                              ? 'bg-white text-slate-900 focus:outline-none focus:ring-1 focus:ring-amber-400'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        />
                      </div>
                    </div>
                    {sapMarcaModeloEditable && sapImei.trim() && (
                      <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                        {sapFoundInOrderry === false
                          ? 'Equipo no encontrado o sin respuesta de Orderry — ingrese Marca y Modelo.'
                          : 'Complete Marca y Modelo si el IMEI no está en Orderry.'}
                      </p>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      {/* Día */}
                      <div>
                        <label className="block font-bold text-slate-700 uppercase mb-1">Día</label>
                        <input type="date" value={sapDia} onChange={(e) => setSapDia(e.target.value)} className="w-full p-2 border border-slate-300 rounded" />
                      </div>
                      {/* Comentario */}
                      <div>
                        <label className="block font-bold text-slate-700 uppercase mb-1">Comentario</label>
                        <input type="text" value={sapComentario} onChange={(e) => setSapComentario(e.target.value)} className="w-full p-2 border border-slate-300 rounded font-bold text-emerald-800" />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={sapImei.trim().length < 5}
                      className="w-full py-2 bg-[#001e6c] hover:bg-[#00155a] text-white font-bold rounded shadow transition disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      ✓ Agregar al Lote
                    </button>
                  </div>
                </form>

                {/* Tabla del Lote Actual */}
                <div className="lg:col-span-2 flex flex-col justify-between space-y-4">
                  <div className="border border-slate-200 rounded-lg overflow-hidden flex-1 flex flex-col">
                    <div className="bg-[#001e6c] text-white p-3 font-bold text-xs flex justify-between items-center">
                      <span>LOTE SAP ACTUAL PARA GUARDAR ({sapBatchList.length} equipos)</span>
                      {sapBatchList.length > 0 && (
                        <button onClick={() => setSapBatchList([])} className="text-amber-400 hover:text-amber-300 font-bold text-[10px] uppercase">Vaciar Lote</button>
                      )}
                    </div>
                    {sapBatchList.length === 0 ? (
                      <div className="flex-1 flex items-center justify-center p-12 text-slate-400 text-xs">
                        Escanee un IMEI a la izquierda para ir conformando el lote.
                      </div>
                    ) : (
                      <div className="overflow-auto flex-1 max-h-[300px] text-[11px]">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-slate-100 font-bold border-b text-slate-600">
                              <th className="p-2 border">Agencia</th>
                              <th className="p-2 border">IMEI Físico</th>
                              <th className="p-2 border">No. De Documento</th>
                              <th className="p-2 border">Marca / Modelo</th>
                              <th className="p-2 border">Orden Servicio</th>
                              <th className="p-2 border">Estatus Orderry</th>
                              <th className="p-2 border">Fecha Aceptado</th>
                              <th className="p-2 border">Guía</th>
                              <th className="p-2 border">Material SAP</th>
                              <th className="p-2 border">Día</th>
                              <th className="p-2 border">Estatus Sist.</th>
                              <th className="p-2 border">Comentario</th>
                              <th className="p-2 border text-center">X</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200">
                            {sapBatchList.map((item, idx) => (
                              <tr key={idx} className="hover:bg-slate-50">
                                <td className="p-2 border font-bold text-slate-900">{item.agencia}</td>
                                <td className="p-2 border font-mono font-bold text-slate-800">{item.imeiFisico}</td>
                                <td className="p-2 border">{item.noDocumento}</td>
                                <td className="p-2 border">{item.marca} {item.modelo}</td>
                                <td className="p-2 border font-mono text-[10px]">{item.ordenServicio}</td>
                                <td className="p-2 border font-bold text-[10px] text-blue-700">{item.estatusOrderry}</td>
                                <td className="p-2 border font-mono text-[10px]">{item.fechaAceptadoOrderry}</td>
                                <td className="p-2 border font-mono text-[10px]">{item.guia}</td>
                                <td className="p-2 border font-mono text-[10px] text-emerald-700 font-bold">{item.material}</td>
                                <td className="p-2 border font-mono text-[10px]">{item.dia}</td>
                                <td className={`p-2 border font-bold text-[10px] ${item.orderryStatus === 'paso por sistemas' ? 'text-emerald-600' : 'text-red-600'}`}>{item.orderryStatus}</td>
                                <td className="p-2 border text-emerald-800 font-semibold">{item.comentario}</td>
                                <td className="p-2 border text-center">
                                  <button onClick={() => setSapBatchList((prev) => prev.filter((_, i) => i !== idx))} className="text-red-600 hover:text-red-800 font-bold">&times;</button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <button
                    onClick={saveSapBatch}
                    disabled={isSaving || sapBatchList.length === 0}
                    className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg shadow-md transition disabled:opacity-50"
                  >
                    {isSaving ? 'Guardando...' : `💾 Guardar ${sapBatchList.length} Equipos en Supabase (SAP)`}
                  </button>
                </div>
              </div>
            </div>

            {/* TABLA HISTORIAL SAP */}
            <div className="bg-white rounded-xl border border-slate-300 shadow-lg overflow-hidden p-6 space-y-4">
              <div className="flex flex-col md:flex-row justify-between items-center gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h3 className="text-base font-bold text-[#001e6c] flex items-center"><FileText className="w-5 h-5 mr-2" />Registro Histórico SAP</h3>
                  <p className="text-xs text-slate-500">Muestra los equipos guardados previamente en Supabase.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <input type="date" value={sapHistoryStartDate} onChange={(e) => setSapHistoryStartDate(e.target.value)} className="p-1.5 border border-slate-300 rounded" />
                  <input type="date" value={sapHistoryEndDate} onChange={(e) => setSapHistoryEndDate(e.target.value)} className="p-1.5 border border-slate-300 rounded" />
                  <input type="text" placeholder="Buscar IMEI, Doc, Agencia..." value={sapHistorySearch} onChange={(e) => setSapHistorySearch(e.target.value)} className="p-1.5 border border-slate-300 rounded w-48" />
                  <button onClick={loadSapHistory} disabled={sapHistoryLoading} className="px-3 py-1.5 bg-[#001e6c] hover:bg-[#00155a] text-white font-bold rounded transition">Filtrar</button>
                  <button
                    onClick={exportSapToExcel}
                    disabled={sapHistorySelectedIds.size === 0}
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded transition flex items-center gap-1 disabled:opacity-50"
                    title="Exporta los registros marcados con checkbox"
                  >
                    <FileText className="w-4 h-4" />
                    Exportar ({sapHistorySelectedIds.size || 0})
                  </button>
                </div>
              </div>

              {sapHistoryList.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                  <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sapHistoryTodosSeleccionados}
                      onChange={(e) => toggleSapHistorySelectAll(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Seleccionar todo ({sapHistoryList.length} registros)
                  </label>
                  <span className="text-slate-500">
                    {sapHistorySelectedIds.size} seleccionado(s) · {SAP_HISTORY_PAGE_SIZE} por página
                  </span>
                </div>
              )}

              {sapHistoryLoading ? (
                <div className="p-12 text-center text-slate-500 animate-pulse">Cargando registros SAP...</div>
              ) : sapHistoryList.length === 0 ? (
                <div className="p-12 text-center text-slate-400 bg-slate-50 border rounded border-dashed">No hay registros SAP guardados.</div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg text-[11px] whitespace-nowrap">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 font-bold border-b text-slate-600">
                        <th className="p-2 border w-8 text-center">
                          <span className="sr-only">Seleccionar</span>
                        </th>
                        <th className="p-2 border">Agencia</th>
                        <th className="p-2 border">IMEI Físico</th>
                        <th className="p-2 border">No. De Documento</th>
                        <th className="p-2 border">Marca</th>
                        <th className="p-2 border">Modelo</th>
                        <th className="p-2 border">Guía</th>
                        <th className="p-2 border">Día</th>
                        <th className="p-2 border">Estatus</th>
                        <th className="p-2 border">Fecha Registro</th>
                        <th className="p-2 border">Usuario</th>
                        <th className="p-2 border">Comentario</th>
                        {authRole === 'admin' && <th className="p-2 border text-center">Acciones</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {sapHistoryPaginaRows.map((r) => (
                        <tr key={r.id} className={`hover:bg-slate-50 ${sapHistorySelectedIds.has(r.id) ? 'bg-teal-50/40' : ''}`}>
                          <td className="p-2 border text-center">
                            <input
                              type="checkbox"
                              checked={sapHistorySelectedIds.has(r.id)}
                              onChange={(e) => toggleSapHistoryRow(r.id, e.target.checked)}
                              className="rounded border-slate-300"
                              aria-label={`Seleccionar ${r.imeiFisico}`}
                            />
                          </td>
                          <td className="p-2 border font-bold text-slate-900">{r.agencia}</td>
                          <td className="p-2 border font-mono font-bold text-slate-800">{r.imeiFisico}</td>
                          <td className="p-2 border font-mono text-slate-600">{r.noDocumento}</td>
                          <td className="p-2 border font-bold text-slate-700">{r.marca}</td>
                          <td className="p-2 border text-slate-800">{r.modelo}</td>
                          <td className="p-2 border font-mono">{r.guia}</td>
                          <td className="p-2 border font-mono">{r.dia}</td>
                          <td className={`p-2 border font-bold text-[10px] ${r.orderryStatus === 'paso por sistemas' ? 'text-blue-600' : r.orderryStatus === 'no paso por sistemas' ? 'text-red-600' : 'text-slate-600'}`}>{r.orderryStatus || 'N/A'}</td>
                          <td className="p-2 border font-mono text-[10px]">{r.createdAt ? new Date(r.createdAt).toLocaleString() : ''}</td>
                          <td className="p-2 border font-mono text-[10px] truncate max-w-[120px]" title={r.usuarioRegistro}>{r.usuarioRegistro}</td>
                          <td className="p-2 border text-emerald-800 font-semibold">{r.comentario}</td>
                          {authRole === 'admin' && (
                            <td className="p-2 border text-center">
                              <button onClick={() => deleteSapHistoryRecord(r.id)} className="text-red-600 hover:text-red-800 font-bold">Eliminar</button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {sapHistoryList.length > 0 && !sapHistoryLoading && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-slate-600 pt-1">
                  <span>
                    Mostrando {(sapHistoryPage - 1) * SAP_HISTORY_PAGE_SIZE + 1}–
                    {Math.min(sapHistoryPage * SAP_HISTORY_PAGE_SIZE, sapHistoryList.length)} de {sapHistoryList.length}{' '}
                    registros
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={sapHistoryPage <= 1}
                      onClick={() => setSapHistoryPage((p) => Math.max(1, p - 1))}
                      className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
                    >
                      Anterior
                    </button>
                    <span className="font-semibold tabular-nums">
                      Página {sapHistoryPage} / {sapHistoryTotalPages}
                    </span>
                    <button
                      type="button"
                      disabled={sapHistoryPage >= sapHistoryTotalPages}
                      onClick={() => setSapHistoryPage((p) => Math.min(sapHistoryTotalPages, p + 1))}
                      className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40"
                    >
                      Siguiente
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      <footer className="bg-slate-900 py-6 border-t border-slate-700 mt-auto text-center text-xs text-slate-400">
        <p>© 2026 Módulo Despacho — Operaciones Integradas.</p>
        <p className="mt-1 text-slate-500">IMEIs validados en tiempo real contra Orderry.</p>
      </footer>

      {/* MODAL: PLAN DEVOLUCIÓN */}
      {showPlanModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/60 flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-xl max-w-lg w-full shadow-2xl border border-slate-300 overflow-hidden">
            <div className="bg-[#001e6c] text-white px-6 py-4 flex justify-between items-center">
              <span className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5"><Filter className="w-4 h-4 text-amber-400" />Filtros de Lote para Devolución</span>
              <button onClick={() => setShowPlanModal(false)} className="text-white hover:text-amber-400 text-xl font-bold">&times;</button>
            </div>
            <form onSubmit={handleCreateDevolucionPlan} className="p-6 space-y-4 text-sm">
              <p className="text-xs text-slate-500 bg-slate-100 p-2.5 rounded border">
                Configure las características del lote. Al confirmar, el escáner se activará para recibir las series.
                {catalogLoading && <span className="ml-2 text-blue-600 animate-pulse font-semibold">Cargando catálogo Orderry…</span>}
              </p>

              {/* Marca */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Marca</label>
                <select value={planMarca} onChange={(e) => setPlanMarca(e.target.value)} className="w-full p-2 bg-white border border-slate-300 rounded text-xs focus:ring-1 focus:ring-[#001e6c] focus:outline-none">
                  {catalogBrands.map((m) => <option key={m}>{m}</option>)}
                </select>
              </div>

              {/* Modelo — select del catálogo con datalist para escritura libre */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Modelo
                  {(catalogModelsByBrand[planMarca]?.length ?? 0) > 0 && (
                    <span className="ml-2 text-[10px] text-emerald-600 font-normal normal-case">
                      ({catalogModelsByBrand[planMarca].length} en catálogo)
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  list={`models-${planMarca}`}
                  placeholder="Seleccione o escriba el modelo…"
                  value={planModelo}
                  onChange={(e) => setPlanModelo(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded text-xs focus:ring-1 focus:ring-[#001e6c] focus:outline-none font-semibold"
                />
                <datalist id={`models-${planMarca}`}>
                  {(catalogModelsByBrand[planMarca] ?? []).map((m) => <option key={m} value={m} />)}
                </datalist>
              </div>

              {/* Tipo de Producto */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Tipo de Producto</label>
                <select value={planTipo} onChange={(e) => setPlanTipo(e.target.value)} className="w-full p-2 bg-white border border-slate-300 rounded text-xs focus:ring-1 focus:ring-[#001e6c] focus:outline-none">
                  {catalogTypes.map((t) => <option key={t}>{t}</option>)}
                </select>
              </div>

              {/* Tipo de Destino */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase mb-1">Tipo de Destino</label>
                <select value={planTipoDestino} onChange={(e) => setPlanTipoDestino(e.target.value)} className="w-full p-2 bg-white border border-slate-300 rounded text-xs focus:ring-1 focus:ring-[#001e6c] focus:outline-none">
                  {TIPOS_DESTINO_PLAN.map((d) => <option key={d}>{d}</option>)}
                </select>
              </div>

              {/* Cantidad */}
              <div><label className="block text-xs font-bold text-slate-700 uppercase mb-1">Cantidad</label><input type="number" min="1" max="100" value={planCantidad} onChange={(e) => setPlanCantidad(Math.max(1, parseInt(e.target.value) || 1))} className="w-full p-2 border border-slate-300 rounded text-xs focus:ring-1 focus:ring-[#001e6c] focus:outline-none font-bold" /></div>
              <div className="pt-4 flex justify-end space-x-2 border-t">
                <button type="button" onClick={() => setShowPlanModal(false)} className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded text-xs">Cancelar</button>
                <button type="submit" className="px-5 py-2 bg-[#001e6c] hover:bg-[#00155a] text-white font-bold rounded text-xs shadow-md">Crear Plan e Iniciar Escaneo</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: FICHA CONDUCE */}
      {selectedConduce && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 print:static print:block print:inset-auto print:bg-transparent print:p-0">
          <div className="bg-white rounded-xl max-w-3xl w-full shadow-2xl overflow-hidden border print:border-none print:shadow-none print:rounded-none print:w-full print:max-w-none flex flex-col max-h-[90vh] print:max-h-none">
            <div className="bg-[#001e6c] text-white px-6 py-4 flex justify-between items-center print:hidden shrink-0">
              <span className="text-xs font-bold uppercase tracking-wider flex items-center"><Printer className="w-4 h-4 mr-2 text-amber-400" />CONDUCE LISTO PARA IMPRESIÓN</span>
              <button onClick={() => setSelectedConduce(null)} className="text-white hover:text-amber-400 text-xl font-bold">&times;</button>
            </div>
            <div className="p-8 print:p-0 overflow-y-auto print:overflow-visible flex-1" id="printable-conduce">
              <div className="flex justify-between items-start border-b-2 border-slate-900 pb-6 mb-6">
                <div>
                  <h1 className="text-xl font-black text-slate-900 tracking-tight">CONDUCE DE DESPACHO DE EQUIPOS</h1>
                  <div className="mt-3">
                    <svg
                      viewBox="0 0 565 280"
                      xmlns="http://www.w3.org/2000/svg"
                      className="h-10 w-auto"
                      aria-label="Logo TC"
                      role="img"
                    >
                      <rect width="565" height="280" fill="#ffffff" />

                      <g fill="#2e3165">
                        <rect x="8" y="9" width="232" height="60" />
                        <rect x="92" y="9" width="65" height="271" />
                      </g>

                      <g fill="#2e3165">
                        <circle cx="425" cy="140" r="140" />
                        <circle cx="425" cy="140" r="85" fill="#ffffff" />
                        <rect x="500" y="100" width="80" height="60" fill="#ffffff" />
                        <circle cx="425" cy="140" r="35" fill="#2e3165" />
                      </g>
                    </svg>
                  </div>
                </div>
                <div className="text-right">
                  <div className="bg-slate-100 border-2 border-slate-900 rounded p-2 inline-block"><p className="text-[9px] font-bold text-slate-600">NÚMERO CORRELATIVO</p><p className="text-base font-black font-mono text-emerald-700">{selectedConduce.id}</p></div>
                  <p className="text-[10px] text-slate-500 mt-2">Fecha / Hora: <strong className="text-slate-800">{formatHistoryDateTime(selectedConduce.fecha).date} {formatHistoryDateTime(selectedConduce.fecha).time}</strong></p>
                  <p className="text-[10px] text-slate-500">Despachado por: <strong className="text-slate-800">{String(selectedConduce.despachadoPor || '').trim() || dispatchUserName || 'Sin dato'}</strong></p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4 bg-slate-50 p-4 rounded border border-slate-200 mb-6 text-xs">
                {/* ── Centro Emisor ── */}
                <div>
                  <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Centro Emisor</h3>
                  <p className="font-black text-slate-900 text-[12px]">Tech Corps Guatemala</p>
                  <p className="text-[10px] text-slate-500 mb-1">Lunes a Viernes · 8:00 AM – 5:00 PM</p>
                  <p className="text-[10px] text-slate-700 leading-tight">Blvd. Bosque de San Nicolás, Col. El Naranjo</p>
                  <p className="text-[10px] text-slate-700 leading-tight">7 Calle 24-53, Bodega 9, Zona 4 de Mixco</p>
                  <p className="text-[10px] text-slate-600 mt-1">Tel: <span className="font-semibold">+502 2436 0336 / 2254 0430</span></p>
                  <p className="text-[10px] text-slate-600">WhatsApp: <span className="font-semibold">+502 3576 8476</span></p>
                  <a href="https://maps.app.goo.gl/CZHWCBQQY6A8HuZg8" target="_blank" rel="noopener noreferrer" className="text-[9px] text-blue-600 underline mt-0.5 inline-block">Ver en Google Maps</a>
                </div>
                {/* ── Datos de envío ── */}
                <div>
                  <h3 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Datos de Envío</h3>
                  <p className="text-[11px] text-slate-600">Courrier: <span className="font-semibold text-slate-900">{selectedConduce.courrier}</span></p>
                  <p className="text-[11px] text-slate-600">Guía: <span className="font-mono font-bold">{selectedConduce.numeroGuia || 'N/A'}</span></p>
                  <p className="text-[11px] text-slate-600">Precinto: <span className="font-mono font-bold">{selectedConduce.precinto || 'Sin Precinto'}</span></p>
                  <p className="text-[11px] text-slate-600">Tipo de Ingreso: <span className="font-semibold text-slate-900">{selectedConduce.operador !== '--OPERADOR--' ? selectedConduce.operador : '—'}</span></p>
                  <p className="text-[11px] text-slate-600">Canal / Agencia: <span className="font-semibold text-slate-900">{selectedConduce.dealer || selectedConduce.retail || selectedConduce.origen || '—'}</span></p>
                  {selectedConduce.sucursal && <p className="text-[11px] text-slate-600">Sucursal: <span className="font-semibold text-slate-900">{selectedConduce.sucursal}</span></p>}
                  <p className="text-[11px] text-slate-600 mt-1">Total unidades: <span className="font-bold text-emerald-700">{selectedConduce.unidadesDespachadas.length}</span></p>
                  <p className="text-[11px] text-slate-600">DOA: <strong>{selectedConduce.doa ? 'SÍ' : 'NO'}</strong></p>
                </div>
              </div>
              <div className="mb-6">
                <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-[#001e6c] mb-2 border-b pb-1">Detalle de Entrega</h3>
                <table className="w-full text-left border-collapse border text-[11px]">
                  <thead><tr className="bg-slate-100 border-b text-slate-800 font-bold uppercase"><th className="p-2 border text-center w-10">No.</th><th className="p-2 border">IMEI / Serial</th><th className="p-2 border">No. Orden</th><th className="p-2 border">Grupo</th><th className="p-2 border">Marca</th><th className="p-2 border">Modelo</th><th className="p-2 border">Agencia</th><th className="p-2 border text-center">Estatus</th></tr></thead>
                  <tbody className="print:hidden">
                    {selectedConduce.unidadesDespachadas.slice((conducePage - 1) * CONDUCE_PAGE_SIZE, conducePage * CONDUCE_PAGE_SIZE).map((u, i) => {
                      const globalIndex = (conducePage - 1) * CONDUCE_PAGE_SIZE + i + 1;
                      return (
                        <tr key={u.imei} className="border-b hover:bg-slate-50 transition-colors">
                          <td className="p-2 border text-center font-bold text-slate-500">{globalIndex}</td>
                          <td className="p-2 border font-mono font-bold text-emerald-700">{u.imei}</td>
                          <td className="p-2 border font-mono font-bold text-[#001e6c] whitespace-nowrap">{u.ordenNumero || '—'}</td>
                          <td className="p-2 border text-slate-600 text-[10px]">{u.grupo || '—'}</td>
                          <td className="p-2 border font-bold text-slate-900">{u.marca}</td>
                          <td className="p-2 border text-slate-700">{u.modelo}</td>
                          <td className="p-2 border text-slate-600">{u.agencia || 'Por Defecto'}</td>
                          <td className="p-2 border text-center"><span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${estadoBadgeClass(u.estado)}`}>{u.estado.toUpperCase().includes('DEVOL') || u.estado.toUpperCase().includes('NOTA') ? 'ENTREGADO' : u.estado}</span></td>
                        </tr>
                      )
                    })}
                  </tbody>
                  <tbody className="hidden print:table-row-group">
                    {selectedConduce.unidadesDespachadas.map((u, i) => (
                      <tr key={u.imei} className="border-b">
                        <td className="p-2 border text-center font-bold text-slate-500">{i + 1}</td>
                        <td className="p-2 border font-mono font-bold text-emerald-700">{u.imei}</td>
                        <td className="p-2 border font-mono font-bold text-[#001e6c] whitespace-nowrap">{u.ordenNumero || '—'}</td>
                        <td className="p-2 border text-slate-600 text-[10px]">{u.grupo || '—'}</td>
                        <td className="p-2 border font-bold text-slate-900">{u.marca}</td>
                        <td className="p-2 border text-slate-700">{u.modelo}</td>
                        <td className="p-2 border text-slate-600">{u.agencia || 'Por Defecto'}</td>
                        <td className="p-2 border text-center"><span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase ${estadoBadgeClass(u.estado)}`}>{u.estado.toUpperCase().includes('DEVOL') || u.estado.toUpperCase().includes('NOTA') ? 'ENTREGADO' : u.estado}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                
                {selectedConduce.unidadesDespachadas.length > CONDUCE_PAGE_SIZE && (
                  <div className="mt-4 flex items-center justify-between bg-slate-100 p-2 rounded border border-slate-200 print:hidden">
                    <span className="text-xs font-bold text-slate-600">
                      Página {conducePage} de {Math.ceil(selectedConduce.unidadesDespachadas.length / CONDUCE_PAGE_SIZE)}
                    </span>
                    <div className="flex space-x-2">
                      <button 
                        onClick={() => setConducePage(p => Math.max(1, p - 1))} 
                        disabled={conducePage === 1}
                        className="px-3 py-1 bg-white border border-slate-300 rounded text-xs font-bold text-slate-700 disabled:opacity-50 hover:bg-slate-50 transition"
                      >
                        Anterior
                      </button>
                      <button 
                        onClick={() => setConducePage(p => Math.min(Math.ceil(selectedConduce.unidadesDespachadas.length / CONDUCE_PAGE_SIZE), p + 1))} 
                        disabled={conducePage === Math.ceil(selectedConduce.unidadesDespachadas.length / CONDUCE_PAGE_SIZE)}
                        className="px-3 py-1 bg-white border border-slate-300 rounded text-xs font-bold text-slate-700 disabled:opacity-50 hover:bg-slate-50 transition"
                      >
                        Siguiente
                      </button>
                    </div>
                  </div>
                )}
              </div>
              {selectedConduce.unidadesDevolver.length > 0 && (
                <div className="mb-6">
                  <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-red-700 mb-2 border-b pb-1">Planes de Devolución ({selectedConduce.unidadesDevolver.reduce((a, p) => a + p.series.length, 0)} series)</h3>
                  <table className="w-full text-left border-collapse border text-[11px]">
                    <thead><tr className="bg-red-50 border-b text-red-800 font-bold uppercase"><th className="p-2 border text-center w-10">No.</th><th className="p-2 border">Lote</th><th className="p-2 border">Agencia</th><th className="p-2 border text-center">Esperada</th><th className="p-2 border text-center">Escaneada</th><th className="p-2 border">Series</th></tr></thead>
                    <tbody>
                      {selectedConduce.unidadesDevolver.map((u, i) => (
                        <tr key={u.id} className="border-b">
                          <td className="p-2 border text-center font-bold text-slate-500">{i + 1}</td>
                          <td className="p-2 border font-bold text-slate-900">{u.marca} {u.modelo} ({u.tipo})</td>
                          <td className="p-2 border">{u.agencia}</td>
                          <td className="p-2 border text-center">{u.cantidad}</td>
                          <td className="p-2 border text-center font-bold text-emerald-700">{u.escaneados}</td>
                          <td className="p-2 border font-mono text-[9px] text-red-700">{u.series.join(', ') || 'Ninguno'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="grid grid-cols-2 gap-6 pt-10 mt-10 text-center text-[10px]">
                <div className="border-t border-slate-400 pt-2"><p className="font-bold text-slate-800">Despachador Autorizado</p><p className="text-slate-500 mt-1">Firma / Sello Bodega</p></div>
                <div className="border-t border-slate-400 pt-2"><p className="font-bold text-slate-800">Recibido Conforme</p><p className="text-slate-500 mt-1">Firma / Sello Sucursal</p></div>
              </div>
            </div>
            <div className="bg-slate-100 px-6 py-4 flex justify-end space-x-3 border-t print:hidden shrink-0">
              <button onClick={() => window.print()} className="px-4 py-2 bg-[#001e6c] hover:bg-[#00155a] text-white text-xs font-bold rounded transition flex items-center"><Printer className="w-4 h-4 mr-2 text-amber-400" />Imprimir Conduce</button>
              <button onClick={() => setSelectedConduce(null)} className="px-4 py-2 bg-slate-300 hover:bg-slate-400 text-slate-800 text-xs font-bold rounded transition">Cerrar Vista</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
