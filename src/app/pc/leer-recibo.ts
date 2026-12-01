import { TIPOS_PRODUCTO } from './ingreso-store';

export type LineaRecibo = {
  tipoProducto: string;
  marca: string;
  modelo: string;
  cantidad: number;
  series: string[];
  contieneDatos: '' | 'Y' | 'N';
  notas: string;
};

export type ReciboLeido = {
  ordenCliente: string;
  cliente: string;
  empresa: string;
  direccion: string;
  fechaRecoleccion: string;
  projectId: string;
  totalItems: number | null;
  advertencia: string;
  lineas: LineaRecibo[];
};

const MESES: Record<string, string> = {
  january: '01',
  febrero: '02',
  february: '02',
  marzo: '03',
  march: '03',
  abril: '04',
  april: '04',
  mayo: '05',
  may: '05',
  junio: '06',
  june: '06',
  julio: '07',
  july: '07',
  agosto: '08',
  august: '08',
  septiembre: '09',
  september: '09',
  octubre: '10',
  october: '10',
  noviembre: '11',
  november: '11',
  diciembre: '12',
  december: '12',
  enero: '01',
};

const MARCAS = ['Dell', 'HP', 'Lenovo', 'Acer', 'ASUS', 'Apple', 'Toshiba', 'Dynabook', 'Microsoft', 'Samsung', 'Huawei', 'LG'];

const TIPOS: { needle: string; nombre: (typeof TIPOS_PRODUCTO)[number] }[] = [
  { needle: 'all-in-one', nombre: 'All-in-One' },
  { needle: 'all in one', nombre: 'All-in-One' },
  { needle: 'laptop', nombre: 'Laptop' },
  { needle: 'notebook', nombre: 'Laptop' },
  { needle: 'portatil', nombre: 'Laptop' },
  { needle: 'desktop', nombre: 'Desktop' },
  { needle: 'monitor', nombre: 'Monitor' },
  { needle: 'servidor', nombre: 'Servidor' },
  { needle: 'server', nombre: 'Servidor' },
  { needle: 'tablet', nombre: 'Tablet' },
  { needle: 'impresora', nombre: 'Impresora' },
  { needle: 'printer', nombre: 'Impresora' },
];

function limpiarSerie(raw: string): string {
  const serie = raw.trim().replace(/[©®]/g, 'C').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (serie.length < 5 || !/[A-Z]/.test(serie) || !/\d/.test(serie)) return '';
  return serie;
}

function canonMarca(token: string): string {
  const hallada = MARCAS.find((marca) => marca.toLocaleLowerCase('es') === token.toLocaleLowerCase('es'));
  if (hallada) return hallada;
  const limpia = token.replace(/[^A-Za-z0-9]/g, '');
  if (limpia.length < 2) return '';
  return limpia.charAt(0).toUpperCase() + limpia.slice(1);
}

function etiqueta(text: string, label: string): string {
  const match = text.match(new RegExp(`${label}:\\s*(.*)`, 'i'));
  return match?.[1]?.replace(/\s+/g, ' ').trim() ?? '';
}

function recortarEtiqueta(value: string): string {
  return value
    .replace(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|january|february|march|april|may|june|july|august|september|october|november|december)\b.*$/i, '')
    .replace(/\b(pickup date|project id|project i|company name|collection address|customer|total items|equipment containing data)\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function interpretarRecibo(text: string): ReciboLeido {
  const ordenMatch = text.match(/\bORD\s*-?\s*(\d{3,})\b/i);
  const ordenCliente = ordenMatch ? `ORD${ordenMatch[1]}` : '';
  const projectMatch = text.toUpperCase().match(/\b(?!ORD)[A-Z]{3,}\d{4,}\b/);
  const projectId = projectMatch?.[0] ?? '';
  const fechaMatch = text.match(/\b(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2}),?\s+(\d{4})\b/i);
  const mes = fechaMatch ? MESES[fechaMatch[1].toLocaleLowerCase('es')] : '';
  const fechaRecoleccion = fechaMatch && mes ? `${fechaMatch[3]}-${mes}-${fechaMatch[2].padStart(2, '0')}` : '';
  const totalMatch = text.match(/TOTAL ITEMS:\s*(\d+)/i);
  const totalItems = totalMatch ? Number(totalMatch[1]) : null;
  const cliente = recortarEtiqueta(etiqueta(text, 'Customer') || etiqueta(text, 'Cliente'));
  const empresa = recortarEtiqueta(
    (etiqueta(text, 'Company Name') || etiqueta(text, 'Empresa'))
      .replace(new RegExp(projectId, 'i'), '')
      .replace(/\bORD\s*-?\s*\d{3,}\b/i, ''),
  );
  const direccion = recortarEtiqueta(etiqueta(text, 'Collection Address') || etiqueta(text, 'Direccion') || etiqueta(text, 'Dirección'))
    .replace(/^sta\s+avenida/i, '5ta Avenida');

  const sueltas: { tipoProducto: string; marca: string; modelo: string; serie: string }[] = [];
  for (const cruda of text.split(/\n/)) {
    const linea = cruda.replace(/^[|\s]+/, '').replace(/\s+/g, ' ').trim();
    const lower = linea.toLocaleLowerCase('es');
    const tipo = TIPOS.find((item) => new RegExp(`(?:^|\\s)${item.needle}(?:\\s|$)`).test(lower));
    if (!tipo) continue;
    const desde = lower.indexOf(tipo.needle);
    const resto = linea.slice(desde + tipo.needle.length).trim();
    const partes = resto.split(' ').filter(Boolean);
    if (partes.length < 2) continue;
    const marca = canonMarca(partes[0]);
    let modeloPartes = partes.slice(1);
    let serie = '';
    const candidata = limpiarSerie(modeloPartes[modeloPartes.length - 1] ?? '');
    if (candidata) {
      serie = candidata;
      modeloPartes = modeloPartes.slice(0, -1);
    }
    const modelo = modeloPartes.join(' ').replace(/[|]/g, '').trim();
    if (!marca || !modelo) continue;
    sueltas.push({ tipoProducto: tipo.nombre, marca, modelo, serie });
  }

  const grupos = new Map<string, LineaRecibo>();
  for (const fila of sueltas) {
    const clave = `${fila.tipoProducto}|${fila.marca}|${fila.modelo}`.toLocaleLowerCase('es');
    const actual = grupos.get(clave);
    if (!actual) {
      grupos.set(clave, {
        tipoProducto: fila.tipoProducto,
        marca: fila.marca,
        modelo: fila.modelo,
        cantidad: 1,
        series: [fila.serie],
        contieneDatos: '',
        notas: '',
      });
      continue;
    }
    actual.cantidad += 1;
    actual.series.push(fila.serie);
  }

  let lineas = [...grupos.values()];
  let advertencia = '';
  const leidas = lineas.reduce((suma, item) => suma + item.cantidad, 0);
  if (lineas.length === 1 && totalItems && totalItems > leidas) {
    const unica = lineas[0];
    unica.series = [...unica.series, ...Array.from({ length: totalItems - leidas }, () => '')];
    unica.cantidad = totalItems;
    lineas = [unica];
  } else if (totalItems && totalItems !== leidas && leidas > 0) {
    advertencia = `El recibo indica ${totalItems} equipos y se leyeron ${leidas}. Revise las líneas.`;
  }
  if (!ordenCliente && !cliente && lineas.length === 0) {
    advertencia = 'No se pudo leer el recibo. Tome otra foto o complete la orden a mano.';
  }

  return {
    ordenCliente,
    cliente,
    empresa,
    direccion,
    fechaRecoleccion,
    projectId,
    totalItems,
    advertencia,
    lineas,
  };
}
