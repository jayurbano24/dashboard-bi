import { createWorker, PSM, type Worker } from 'tesseract.js';
import { interpretarRecibo, type ReciboLeido } from './leer-recibo';

let workerPromise: Promise<Worker> | null = null;

async function workerOcr(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = createWorker('eng').catch((error: unknown) => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

export async function leerImagenRecibo(file: File): Promise<ReciboLeido> {
  const worker = await workerOcr();
  await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_COLUMN });
  const { data } = await worker.recognize(file);
  return interpretarRecibo(data.text);
}
