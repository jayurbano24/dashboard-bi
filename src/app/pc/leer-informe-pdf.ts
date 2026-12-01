export type InformeDisco = {
  serie: string;
  tamano: string;
  borrado: string;
  destruccion: string;
};

export type InformePdf = {
  bateria: string;
  lote: string;
  cargador: string;
  memoria: string;
  condicionFuncional: string;
  fechaPrueba: string;
  tecnico: string;
  comentarios: string;
  valorRemarket: string;
  precioTecnico: string;
  tarifaServicio: string;
  estadoFinal: string;
  serie: string;
  discos: InformeDisco[];
};

function limpiar(valor: string) {
  return valor.replace(/\s+/g, ' ').trim();
}

function etiqueta(texto: string, nombre: string) {
  const expresion = new RegExp(`${nombre}\\s*:\\s*([^\\n]+)`, 'i');
  return limpiar(texto.match(expresion)?.[1] ?? '');
}

function tecnico(texto: string) {
  const nombrado = etiqueta(texto, 'Technician Name');
  if (nombrado) return nombrado;
  const mismaLinea = etiqueta(texto, 'Erasure Technician');
  if (mismaLinea && !/internacional|provider/i.test(mismaLinea)) return mismaLinea;
  const siguiente = texto.match(/Erasure Technician:\s*\n+\s*([^\n]+)/i)?.[1] ?? '';
  return limpiar(siguiente);
}

function bateria(texto: string) {
  const capacidad = texto.match(/Battery capacity:\s*(Failed|Successful|Pass|Fail)[^\n]*\n\s*([^\n]+)/i);
  if (capacidad) {
    const detalle = limpiar(capacidad[2] ?? '');
    const medida = /%|°|</.test(detalle) ? ` ${detalle}` : '';
    return `${capacidad[1]}${medida}`.trim();
  }
  return etiqueta(texto, 'Battery');
}

function memoria(texto: string) {
  const marca = texto.match(/\bMemory:\s*(Yes|No|Sí|Si)\b/i)?.[1];
  if (marca) return marca;
  const total = texto.match(/Total Memory:\s*([^,\n]+)/i)?.[1];
  return total ? limpiar(total) : '';
}

function comentarios(texto: string) {
  const hoja = etiqueta(texto, 'Comments');
  if (hoja) return hoja;
  const fallos: string[] = [];
  const expresion = /(Battery capacity|CPU stress|CPU basic|Motherboard|Display|Keyboard|Microphone|Webcam|Wi-Fi adapter|Speaker|PC Speaker):\s*(Failed|Successful|Not performed|Not available)/gi;
  for (const hallazgo of texto.matchAll(expresion)) {
    if (/failed/i.test(hallazgo[2] ?? '')) fallos.push(`${hallazgo[1]}: ${hallazgo[2]}`);
  }
  return fallos.join('. ');
}

function serieEquipo(texto: string) {
  const juntoAlModelo = texto.match(/Model:\s*[^\n]+\nSerial:\s*([A-Z0-9]+)/i)?.[1];
  if (juntoAlModelo) return juntoAlModelo;
  return texto.match(/\bSerial:\s*([A-Z0-9]{5,})/i)?.[1] ?? '';
}

function discos(texto: string): InformeDisco[] {
  const resultados = texto.split(/Erasure Results/i)[1]?.split(/Hardware check/i)[0] ?? '';
  if (!resultados.trim()) return [];
  const bloques = resultados.split(/Disk:\s*\d+/i).filter((bloque) => /Serial:/i.test(bloque));
  const fuente = bloques.length > 0 ? bloques : [resultados];
  return fuente.slice(0, 2).map((bloque) => {
    const metodo = etiqueta(bloque, 'Method');
    const estado = bloque.match(/(?:^|\n)Status:\s*(Erased|Failed|Successful)/i)?.[1] ?? '';
    return {
      serie: bloque.match(/Serial:\s*([A-Z0-9]+)/i)?.[1] ?? '',
      tamano: (bloque.match(/Size:\s*(\d+\s*GB)/i)?.[1] ?? '').replace(/\s+/g, ''),
      borrado: estado,
      destruccion: /destroy|destruc/i.test(metodo) ? 'Sí' : estado ? 'No' : '',
    };
  });
}

export function interpretarInforme(texto: string): InformePdf | null {
  if (!/Serial:|Data Erasure Report|Test Results|Blancco/i.test(texto)) return null;
  return {
    bateria: bateria(texto),
    lote: etiqueta(texto, 'Lot'),
    cargador: etiqueta(texto, 'Charger'),
    memoria: memoria(texto),
    condicionFuncional: etiqueta(texto, 'Functional Conditions'),
    fechaPrueba: etiqueta(texto, 'Test Date') || (texto.match(/Report Date:\s*(\d{4}-\d{2}-\d{2})/i)?.[1] ?? ''),
    tecnico: tecnico(texto),
    comentarios: comentarios(texto),
    valorRemarket: etiqueta(texto, 'Remarket Value'),
    precioTecnico: etiqueta(texto, 'Technician Price'),
    tarifaServicio: etiqueta(texto, 'Service Fee'),
    estadoFinal: etiqueta(texto, 'Final Status'),
    serie: serieEquipo(texto),
    discos: discos(texto),
  };
}

export async function textoDePdf(archivo: Blob): Promise<string> {
  const { extractText } = await import('unpdf');
  const data = new Uint8Array(await archivo.arrayBuffer());
  const resultado = await extractText(data, { mergePages: true });
  return resultado.text;
}
