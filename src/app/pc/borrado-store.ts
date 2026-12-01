import { z } from 'zod';
import { leerCasos } from './ingreso-store';
import { interpretarInforme, textoDePdf, type InformePdf } from './leer-informe-pdf';

const META_KEY = 'pc-disposicion-v1';
const DB_NAME = 'pc-borrado-v1';
const DB_STORE = 'evidencias';
const EVENTO = 'pc-disposicion';
const MAX_PDF = 10 * 1024 * 1024;

export type ActivoPc = {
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

export type EvidenciaPdf = {
  id: string;
  nombre: string;
  tamano: number;
  informe?: InformePdf;
};

export type ActivoDisposicion = ActivoPc & {
  evidencias: EvidenciaPdf[];
  enviadoEn: string;
};

const discoSchema = z.object({
  serie: z.string(),
  tamano: z.string(),
  borrado: z.string(),
  destruccion: z.string(),
});

const informeSchema = z.object({
  bateria: z.string(),
  lote: z.string(),
  cargador: z.string(),
  memoria: z.string(),
  condicionFuncional: z.string(),
  fechaPrueba: z.string(),
  tecnico: z.string(),
  comentarios: z.string(),
  valorRemarket: z.string(),
  precioTecnico: z.string(),
  tarifaServicio: z.string(),
  estadoFinal: z.string(),
  serie: z.string(),
  discos: z.array(discoSchema),
});

const evidenciaSchema = z.object({
  id: z.string().min(1),
  nombre: z.string().min(1),
  tamano: z.number().int().nonnegative(),
  informe: informeSchema.optional(),
});

const disposicionSchema = z.object({
  id: z.string().min(1),
  casoId: z.string().min(1),
  lineaId: z.string().min(1),
  indice: z.number().int().nonnegative(),
  orden: z.string(),
  cliente: z.string(),
  empresa: z.string(),
  equipo: z.string(),
  serie: z.string(),
  cosmetica: z.string(),
  funcionalidad: z.string(),
  flujoR2: z.string(),
  evidencias: z.array(evidenciaSchema),
  enviadoEn: z.string().min(1),
});

export function activosIngreso(): ActivoPc[] {
  return leerCasos()
    .filter((caso) => caso.guardado)
    .flatMap((caso) =>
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

export function aplicarDisposicionRemota(valor: unknown) {
  const parsed = z.array(disposicionSchema).safeParse(valor);
  if (!parsed.success) return false;
  window.localStorage.setItem(META_KEY, JSON.stringify(parsed.data));
  window.dispatchEvent(new Event(EVENTO));
  return true;
}

export function leerDisposicion(): ActivoDisposicion[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(META_KEY);
    if (!raw) return [];
    const parsed = z.array(disposicionSchema).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function guardarDisposicion(registros: ActivoDisposicion[]) {
  window.localStorage.setItem(META_KEY, JSON.stringify(registros));
  window.dispatchEvent(new Event(EVENTO));
}

export function incorporarDisposicion(valor: unknown) {
  const parsed = disposicionSchema.safeParse(valor);
  if (!parsed.success) return false;
  const resto = leerDisposicion().filter((item) => item.id !== parsed.data.id);
  guardarDisposicion([parsed.data, ...resto]);
  return true;
}

export function pendientesBorrado(): ActivoPc[] {
  const enviados = new Set(leerDisposicion().map((item) => item.id));
  return activosIngreso().filter((activo) => !enviados.has(activo.id));
}

export function validarPdfs(archivos: File[]): string | null {
  if (archivos.length === 0) return 'Seleccione al menos un PDF.';
  if (archivos.some((archivo) => archivo.size === 0)) return 'Hay un PDF vacío.';
  if (archivos.some((archivo) => archivo.size > MAX_PDF)) return 'Cada PDF debe pesar hasta 10 MB.';
  const invalido = archivos.some((archivo) => {
    const tipo = archivo.type.toLocaleLowerCase('es');
    const nombre = archivo.name.toLocaleLowerCase('es');
    return tipo !== 'application/pdf' && tipo !== 'application/x-pdf' && !nombre.endsWith('.pdf');
  });
  if (invalido) return 'Solo se aceptan archivos PDF.';
  return null;
}

function abrirDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(DB_STORE)) {
        request.result.createObjectStore(DB_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('No se pudo abrir el almacén de PDF.'));
  });
}

export async function leerEvidenciaLocal(id: string): Promise<Blob | null> {
  const db = await abrirDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, 'readonly');
    const request = tx.objectStore(DB_STORE).get(id);
    request.onsuccess = () => {
      db.close();
      const valor = request.result;
      resolve(valor instanceof Blob ? valor : null);
    };
    request.onerror = () => {
      db.close();
      reject(request.error ?? new Error('No se pudo leer el PDF.'));
    };
  });
}

export async function leerEvidencia(id: string): Promise<Blob | null> {
  try {
    const respuesta = await fetch(`/api/pc/evidencias/${id}`, { cache: 'no-store' });
    if (respuesta.ok) return respuesta.blob();
  } catch {
    return leerEvidenciaLocal(id);
  }
  return leerEvidenciaLocal(id);
}

export async function completarInformes() {
  const registros = leerDisposicion();
  let cambio = false;
  const siguientes = await Promise.all(
    registros.map(async (registro) => {
      const evidencias = await Promise.all(
        registro.evidencias.map(async (evidencia) => {
          if (evidencia.informe) return evidencia;
          const blob = await leerEvidencia(evidencia.id);
          if (!blob) return evidencia;
          try {
            const informe = interpretarInforme(await textoDePdf(blob));
            if (!informe) return evidencia;
            cambio = true;
            void fetch(`/api/pc/evidencias/${evidencia.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ informe }),
            });
            return { ...evidencia, informe };
          } catch {
            return evidencia;
          }
        }),
      );
      return { ...registro, evidencias };
    }),
  );
  if (cambio) guardarDisposicion(siguientes);
}

export async function enviarADisposicion(activo: ActivoPc, archivos: File[]) {
  const { publicarEvidencias } = await import('./pc-remoto');
  await publicarEvidencias(activo, archivos);
}

export async function agregarPdfs(activoId: string, archivos: File[]) {
  const registro = leerDisposicion().find((item) => item.id === activoId);
  if (!registro) throw new Error('El activo no está en disposición.');
  const { publicarEvidencias } = await import('./pc-remoto');
  await publicarEvidencias(registro, archivos);
}
