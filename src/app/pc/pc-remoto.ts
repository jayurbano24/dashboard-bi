import { leerBorrador, leerCasos, leerSecuenciaLocal, escribirSecuenciaLocal, aplicarCasosRemotos, aplicarBorradorRemoto } from './ingreso-store';
import { aplicarCatalogosRemotos, leerCatalogos } from './catalogos-store';
import { aplicarDisposicionRemota, incorporarDisposicion, leerDisposicion, leerEvidenciaLocal, type ActivoPc } from './borrado-store';

type Parte = 'casos' | 'borrador' | 'catalogos';

let sincroniza = false;
let silencio = false;
let tarea: Promise<void> | null = null;
let enviando = false;
let timer = 0;
const partes = new Set<Parte>();

type EstadoJson = {
  ok: true;
  casos: unknown;
  borrador: unknown;
  catalogos: unknown;
  disposiciones: unknown;
  siguienteOrden: number;
};

function esEstado(data: unknown): data is EstadoJson {
  return Boolean(data && typeof data === 'object' && 'ok' in data && data.ok === true && 'casos' in data && 'siguienteOrden' in data);
}

function mensajeDe(data: unknown, respaldo: string) {
  if (data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' && data.error.length <= 160) return data.error;
  return respaldo;
}

async function leerFallo(respuesta: Response, respaldo: string): Promise<never> {
  let data: unknown = null;
  try {
    data = await respuesta.json();
  } catch {
    data = null;
  }
  throw new Error(mensajeDe(data, respaldo));
}

async function obtenerEstado() {
  const respuesta = await fetch('/api/pc/estado', { cache: 'no-store' });
  const data: unknown = await respuesta.json();
  if (!esEstado(data) || !respuesta.ok) throw new Error(mensajeDe(data, 'No se pudo leer la base de datos.'));
  return data;
}

function aplicarEstado(estado: { casos: unknown; borrador: unknown; catalogos: unknown; disposiciones: unknown; siguienteOrden: number }) {
  if (!aplicarCasosRemotos(estado.casos)) throw new Error('No se pudieron leer los casos.');
  if (!aplicarBorradorRemoto(estado.borrador)) throw new Error('No se pudo leer el borrador.');
  if (!aplicarCatalogosRemotos(estado.catalogos)) throw new Error('No se pudieron leer los catálogos.');
  if (!aplicarDisposicionRemota(estado.disposiciones)) throw new Error('No se pudo leer la disposición.');
  if (Number.isInteger(estado.siguienteOrden) && estado.siguienteOrden > 0) {
    escribirSecuenciaLocal(estado.siguienteOrden - 1);
  }
}

async function enviar(cuerpo: Record<string, unknown>) {
  const respuesta = await fetch('/api/pc/estado', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(cuerpo),
  });
  const data: unknown = await respuesta.json();
  if (!esEstado(data) || !respuesta.ok) throw new Error(mensajeDe(data, 'No se pudo guardar en la base de datos.'));
  return data;
}

function siguienteDe(casos: { ordenCaso: string }[], secuencia: number, remoto: number) {
  const maximo = casos.reduce((max, caso) => {
    const numero = Number(caso.ordenCaso.slice(3));
    return Number.isFinite(numero) ? Math.max(max, numero) : max;
  }, 0);
  return Math.max(maximo + 1, secuencia + 1, remoto);
}

async function flush() {
  if (enviando || partes.size === 0 || !sincroniza) return;
  enviando = true;
  const lote = [...partes];
  partes.clear();
  const cuerpo: Record<string, unknown> = {};
  if (lote.includes('casos')) cuerpo.casos = leerCasos();
  if (lote.includes('borrador')) cuerpo.borrador = leerBorrador();
  if (lote.includes('catalogos')) cuerpo.catalogos = leerCatalogos();
  try {
    await enviar(cuerpo);
  } catch (error) {
    console.error('[pc/sync]', error instanceof Error ? error.message : 'error');
    window.dispatchEvent(new CustomEvent('pc-sync-error'));
  } finally {
    enviando = false;
    if (partes.size > 0) void flush();
  }
}

export async function guardarCasosAhora() {
  window.clearTimeout(timer);
  partes.delete('casos');
  if (!sincroniza) throw new Error('Espere a que terminen de cargar los datos.');
  await enviar({ casos: leerCasos() });
}

export function programarEstado(parte: Parte) {
  if (!sincroniza || silencio) return;
  partes.add(parte);
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void flush(), 400);
}

async function publicarUno(activo: ActivoPc, archivo: File, evidenciaId?: string) {
  const form = new FormData();
  form.set('activo', JSON.stringify(activo));
  form.set('archivo', archivo);
  if (evidenciaId) form.set('evidenciaId', evidenciaId);
  const respuesta = await fetch('/api/pc/evidencias', { method: 'POST', body: form });
  const data: unknown = await respuesta.json();
  if (!respuesta.ok || !data || typeof data !== 'object' || !('disposicion' in data)) {
    throw new Error(mensajeDe(data, 'No se pudo guardar el PDF.'));
  }
  return (data as { disposicion: unknown }).disposicion;
}

export async function publicarEvidencias(activo: ActivoPc, archivos: File[]) {
  for (const archivo of archivos) {
    const disposicion = await publicarUno(activo, archivo);
    if (!incorporarDisposicion(disposicion)) throw new Error('No se pudo pasar la línea a disposición.');
  }
}

async function migrarPdfs(remotos: { id: string; evidencias: { id: string }[] }[], locales: ReturnType<typeof leerDisposicion>) {
  for (const local of locales) {
    const remoto = remotos.find((item) => item.id === local.id);
    for (const pdf of local.evidencias) {
      if (remoto?.evidencias.some((item) => item.id === pdf.id)) continue;
      const blob = await leerEvidenciaLocal(pdf.id);
      if (!blob) continue;
      const archivo = new File([blob], pdf.nombre, { type: 'application/pdf' });
      await publicarUno(local, archivo, pdf.id);
    }
  }
}

async function ejecutar() {
  silencio = true;
  sincroniza = false;
  try {
    const remoto = await obtenerEstado();
    const casosLocales = leerCasos();
    const catalogosLocales = leerCatalogos();
    const borradorLocal = leerBorrador();
    const cuerpo: Record<string, unknown> = {};
    if (Array.isArray(remoto.casos) && remoto.casos.length === 0 && casosLocales.length > 0) cuerpo.casos = casosLocales;
    if (Array.isArray(remoto.catalogos) && remoto.catalogos.length === 0 && catalogosLocales.length > 0) cuerpo.catalogos = catalogosLocales;
    if (remoto.borrador == null && borradorLocal) cuerpo.borrador = borradorLocal;
    const ordenesRemotas = Array.isArray(remoto.casos)
      ? remoto.casos.flatMap((caso) => (caso && typeof caso === 'object' && 'ordenCaso' in caso && typeof caso.ordenCaso === 'string' ? [{ ordenCaso: caso.ordenCaso }] : []))
      : [];
    cuerpo.siguienteOrden = siguienteDe(cuerpo.casos ? casosLocales : ordenesRemotas, leerSecuenciaLocal(), Number(remoto.siguienteOrden) || 1);
    await enviar(cuerpo);
    const disposicionesRemotas = Array.isArray(remoto.disposiciones)
      ? remoto.disposiciones.flatMap((item) => {
          if (!item || typeof item !== 'object' || !('id' in item) || typeof item.id !== 'string') return [];
          const evidencias = 'evidencias' in item && Array.isArray(item.evidencias)
            ? item.evidencias.flatMap((pdf: unknown) => (pdf && typeof pdf === 'object' && 'id' in pdf && typeof pdf.id === 'string' ? [{ id: pdf.id }] : []))
            : [];
          return [{ id: item.id, evidencias }];
        })
      : [];
    await migrarPdfs(disposicionesRemotas, leerDisposicion());
    aplicarEstado(await obtenerEstado());
    sincroniza = true;
  } finally {
    silencio = false;
  }
}

export function reiniciarPc() {
  if (!sincroniza) tarea = null;
}

export function hidratarPc() {
  if (!tarea) {
    tarea = ejecutar().catch((error: unknown) => {
      tarea = null;
      throw error;
    });
  }
  return tarea;
}

export async function reservarOrdenRemota() {
  const respuesta = await fetch('/api/pc/orden', { method: 'POST' });
  const data: unknown = await respuesta.json();
  if (!respuesta.ok || !data || typeof data !== 'object' || !('orden' in data) || typeof data.orden !== 'string') {
    throw new Error(mensajeDe(data, 'No se pudo reservar la orden.'));
  }
  const orden = (data as { orden: string; siguiente?: number }).orden;
  const siguiente = (data as { siguiente?: number }).siguiente;
  if (typeof siguiente === 'number') escribirSecuenciaLocal(siguiente - 1);
  return orden;
}
