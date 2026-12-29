// Solapa "Alternativas": separa el texto pegado en pares descripción + link y arma la salida con
// el formato de emojis que el equipo carga en Propiedades. Funciones puras, sin IA: lo que falta
// en el aviso se omite, nunca se inventa.

export type EstadoAlternativa = 'publicada' | 'caida' | 'sin_verificar';

export interface DatosPropiedad {
  direccion: string | null;
  tipo: string | null;
  dormitorios: number | null;
  m2_total: number | null;
  m2_cubiertos: number | null;
  m2_terreno: number | null;
  cocheras: number | null;
  extras: string[];
  precio: number | null;
  moneda: string | null;
}

/** Lo que responde PropSearch por cada link. */
export interface ResultadoLink {
  url: string;
  estado: EstadoAlternativa;
  motivo: string;
  datos: DatosPropiedad | null;
}

export interface AlternativaPegada {
  url: string;
  descripcion: string;
}

export interface Alternativa extends AlternativaPegada {
  estado: EstadoAlternativa;
  motivo: string;
  cambioPrecio: { antes: number; ahora: number; moneda: string } | null;
}

/** Tope del backend por pedido. */
export const MAX_LINKS = 50;

const LINK = /(?:https?:\/\/|www\.)[^\s<>"]+/gi;

export function parsearAlternativas(texto: string): AlternativaPegada[] {
  const porUrl = new Map<string, string>();
  let desde = 0;
  for (const m of texto.matchAll(LINK)) {
    const descripcion = texto
      .slice(desde, m.index)
      .split('\n')
      .map((l) => l.replace(/^[\s).,;]+|[\s(:]+$/g, ''))
      .filter(Boolean)
      .join('\n');
    desde = m.index! + m[0].length;
    const limpio = m[0].replace(/[).,;\]]+$/, '');
    const url = /^https?:/i.test(limpio) ? limpio : `https://${limpio}`;
    porUrl.set(url, porUrl.get(url) || descripcion);
  }
  return Array.from(porUrl, ([url, descripcion]) => ({ url, descripcion }));
}

/** "39 Entre 19 y 20 1200" → "39 e/ 19 y 20": Remax agrega la altura al final de las entrecalles, y las fichas la localidad. */
export function normalizarDireccion(direccion: string): string {
  return direccion
    .split(',')[0]
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^calle (?=\d)/i, '')
    .replace(/^(\d+\w*) \d+\.? (?=entre |e\/)/i, '$1 ')
    .replace(/ (?:entre |e\/ ?|e (?=\d))/i, ' e/ ')
    .replace(/ esquina /i, ' esq ')
    .replace(/( e\/ .+? y \S+(?: .+)?) \d+$/i, '$1');
}

const numero = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, '.');

export const formatearPrecio = (precio: number, moneda: string | null) =>
  `${moneda ?? 'USD'} $${numero(precio)}`;

const EN_ALTURA = new Set(['Balcón', 'Terraza']);

export function describirPropiedad(d: DatosPropiedad): string | null {
  if (!d.direccion) return null;
  const esLote = /terreno|lote/i.test(d.tipo ?? '');
  const m2 = d.m2_cubiertos ?? d.m2_total;
  const m2Lote = d.m2_terreno ?? m2;
  const partes = [`📍 ${normalizarDireccion(d.direccion)}`];
  if (esLote) {
    if (m2Lote) partes.push(`🌳 ${numero(m2Lote)} m²`);
  } else {
    if (d.dormitorios) partes.push(`🛏️ ${d.dormitorios} ${d.dormitorios === 1 ? 'Dormitorio' : 'Dormitorios'}`);
    if (m2) partes.push(`📏 ${numero(m2)} m²`);
    if (d.cocheras) partes.push(d.cocheras === 1 ? '🚗 Cochera' : `🚗 ${d.cocheras} Cocheras`);
    const altura = d.extras.filter((e) => EN_ALTURA.has(e));
    const verde = d.extras.filter((e) => !EN_ALTURA.has(e));
    if (verde.length) partes.push(`🌳 ${verde.join(', ')}`);
    if (altura.length) partes.push(`🏙️ ${altura.join(', ')}`);
  }
  if (d.precio) partes.push(`💰 ${formatearPrecio(d.precio, d.moneda)}`);
  return partes.join(' | ');
}

export function extraerPrecio(texto: string): number | null {
  const m = texto.match(/(?:💰|USD|U\$S)[^\d|\n]*(\d[\d. ]*)/i);
  return m ? Number(m[1].replace(/\D/g, '')) : null;
}

const TIENE_FORMATO = /📍|💰/u;

export function procesarAlternativas(pegadas: AlternativaPegada[], resultados: ResultadoLink[]): Alternativa[] {
  const porUrl = new Map(resultados.map((r) => [r.url, r]));
  return pegadas.map(({ url, descripcion }) => {
    const r = porUrl.get(url);
    if (!r) return { url, descripcion, estado: 'sin_verificar', motivo: 'sin respuesta', cambioPrecio: null };
    const conFormato = TIENE_FORMATO.test(descripcion);
    const antes = conFormato ? extraerPrecio(descripcion) : null;
    const ahora = r.datos?.precio ?? null;
    return {
      url,
      descripcion: conFormato ? descripcion : (r.datos && describirPropiedad(r.datos)) || descripcion,
      estado: r.estado,
      motivo: r.motivo,
      cambioPrecio: antes && ahora && antes !== ahora ? { antes, ahora, moneda: r.datos?.moneda ?? 'USD' } : null,
    };
  });
}

export function armarTexto(alternativas: AlternativaPegada[]): string {
  return alternativas.map((a) => (a.descripcion ? `${a.descripcion}\n${a.url}` : a.url)).join('\n\n');
}
