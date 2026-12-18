// Herramientas del copiloto para la Rueda de Negocios (/propiedades/busquedas): ver los matches entre
// nuestras propiedades y las búsquedas de otros agentes, y armar el mensaje para contactarlos.
//
// Lee las MISMAS tablas que la pantalla (rueda_matches, propiedades, propiedad_busquedas) y los casi
// matches salen del mismo cálculo que el botón de la web (lib/rueda/cercanos). No recalcula ni escribe:
// sólo consulta. Las dependencias se inyectan para poder testear sin base.

import { getSupabase } from '@/lib/rueda/supabase';
import { casiMatches as casiMatchesReal, compradoresDeFila as compradoresDeFilaReal } from '@/lib/rueda/cercanos';
import type { FilaCruda } from '@/app/utils/ruedaNormalizadorFallback';
import type { Herramienta } from './herramientas';

const LIMITE_DEFAULT = 10;
const LIMITE_MAX = 30;
const MAX_FILAS = 1000;
const FIRMA_DEFAULT = 'el Team Alí (RE/MAX Diagonal II)';
const ESTADOS = ['nuevo', 'revisado', 'contactado', 'pendiente', 'interesado', 'descartado'] as const;

type Fila = Record<string, any>;
interface Puntaje { id: number; score: number; motivos: Fila[] }

export interface DepsRueda {
  supabase: () => any;
  casiMatches: (busquedaId: number | null, propiedadId: number | null) => Promise<{ cercanos: Fila[]; umbral: number }>;
  /** Puntúa una publicación que no está en la cartera contra todas las búsquedas (ids de propiedad_busquedas). */
  compradoresDeFila: (fila: FilaCruda) => Promise<{ matches: Puntaje[]; casi: Puntaje[]; umbral: number }>;
  ahora: () => Date;
}

// ───────────────────────── Contacto y mensaje ─────────────────────────

export interface ContactoAgente {
  nombre: string | null;
  telefono: string | null;
  /** Número listo para wa.me (549 + área + número), o null si no se puede armar sin adivinar. */
  whatsapp: string | null;
}

/** `agente_cliente` es texto libre ("Marta Gómez (RE/MAX Plaza) 221 555-1234"): separa nombre y teléfono. */
export function contactoDeAgente(texto: string | null | undefined): ContactoAgente {
  const t = (texto ?? '').trim();
  const tel = t.match(/\+?\d[\d\s\-.()]{6,}\d/);
  const telefono = tel ? tel[0].trim() : null;
  const nombre = (telefono ? t.replace(tel![0], ' ') : t).replace(/\s+/g, ' ').replace(/[\s\-–·,:|]+$/, '').trim();
  return { nombre: nombre || null, telefono, whatsapp: telefono ? whatsappArgentino(telefono) : null };
}

function whatsappArgentino(telefono: string): string | null {
  let d = telefono.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('54')) {
    const resto = d.slice(2).replace(/^9/, '');
    return resto.length === 10 ? `549${resto}` : null;
  }
  d = d.replace(/^0/, '');
  return d.length === 10 ? `549${d}` : null;
}

const limpio = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const unir = (partes: unknown[], sep: string) => partes.map(limpio).filter(Boolean).join(sep);

function direccionCompleta(p: Fila | null | undefined): string {
  return unir([p?.direccion, p?.zona], ', ');
}

/** Mensaje para el agente de la búsqueda ofreciéndole nuestra propiedad. */
export function mensajeContacto({ busqueda, propiedad, firma }: { busqueda: Fila; propiedad: Fila; firma?: string | null }) {
  const { nombre } = contactoDeAgente(busqueda?.agente_cliente);
  const primerNombre = nombre?.split(/\s+/)[0];
  const queBusca = unir([
    unir([busqueda?.tipo_de_propiedad, busqueda?.zona && `en ${limpio(busqueda.zona)}`], ' '),
  ], '');
  const detalleBusqueda = unir([busqueda?.valor, busqueda?.dormitorios && `${limpio(busqueda.dormitorios)} dorm.`], ', ');
  const oferta = unir([
    unir([propiedad?.tipo_de_propiedad, direccionCompleta(propiedad) && `en ${direccionCompleta(propiedad)}`], ' '),
    unir([propiedad?.valor, propiedad?.dormitorios && `${limpio(propiedad.dormitorios)} dorm.`], ' · '),
  ], ' — ');

  const lineas = [
    `Hola${primerNombre ? ` ${primerNombre}` : ''}! Te escribo de ${limpio(firma) || FIRMA_DEFAULT}. ` +
      `Vi en la Rueda de Negocios tu búsqueda${queBusca ? ` de ${queBusca}` : ''}` +
      `${detalleBusqueda ? ` (${detalleBusqueda})` : ''} y tenemos una propiedad que puede andarte:`,
    '',
    `• ${oferta || 'Te paso los datos'}`,
  ];
  if (limpio(propiedad?.link)) lineas.push(limpio(propiedad.link) as string);
  lineas.push('', '¿Te interesa que coordinemos una visita o te paso más info?');
  return lineas.join('\n');
}

// ───────────────────────── Formas compactas para el modelo ─────────────────────────

function propiedadCompacta(p: Fila | null | undefined) {
  if (!p) return null;
  return {
    id: p.id,
    tipo: p.tipo_de_propiedad || null,
    direccion: p.direccion || null,
    zona: p.zona || null,
    valor: p.valor || null,
    dormitorios: p.dormitorios || null,
    link: p.link || null,
  };
}

function busquedaCompacta(b: Fila | null | undefined) {
  if (!b) return null;
  return {
    id: b.id,
    tipo: b.tipo_de_propiedad || null,
    zona: b.zona || null,
    valor: b.valor || null,
    dormitorios: b.dormitorios || null,
    notas: b.notas || null,
  };
}

function matchCompacto(m: Fila) {
  return {
    // Un casi match no está guardado (la API le pone id negativo): no tiene match_id.
    match_id: typeof m.id === 'number' && m.id > 0 ? m.id : null,
    score: m.score,
    estado: m.estado,
    visto: m.first_seen_at ?? null,
    motivos: (m.motivos ?? []).slice(0, 8).map((x: Fila) => `${x.estado}: ${x.texto}`),
    propiedad: propiedadCompacta(m.propiedad) ?? { id: m.propiedad_id },
    busqueda: busquedaCompacta(m.busqueda) ?? { id: m.busqueda_id },
    agente: contactoDeAgente(m.busqueda?.agente_cliente),
  };
}

function porPropiedad(matches: Fila[]) {
  const grupos = new Map<number, { propiedad_id: number; direccion: string; matches: number; mejor_score: number }>();
  for (const m of matches) {
    const g = grupos.get(m.propiedad_id) ?? {
      propiedad_id: m.propiedad_id, direccion: direccionCompleta(m.propiedad), matches: 0, mejor_score: 0,
    };
    g.matches += 1;
    g.mejor_score = Math.max(g.mejor_score, m.score ?? 0);
    grupos.set(m.propiedad_id, g);
  }
  return [...grupos.values()].sort((a, b) => b.mejor_score - a.mejor_score).slice(0, 15);
}

// ───────────────────────── Publicaciones fuera de la cartera ─────────────────────────

/** Lo que identifica a un aviso dentro de un link: el id de MercadoLibre, o el link sin protocolo ni query. */
export function claveDeLink(url: string): string | null {
  const ml = url.match(/ML[A-Z]-?(\d{6,})/i);
  if (ml) return ml[1];
  const sinQuery = url.trim().replace(/^https?:\/\/(www\.)?/i, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
  return sinQuery.length >= 8 ? sinQuery : null;
}

const num = (v: unknown) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

/** Los datos de leer_publicacion (PropSearch) con la forma de una fila de `propiedades`, para el normalizador. */
export function filaDePublicacion(i: Fila): FilaCruda {
  const direccion = limpio(i.direccion);
  const zona = limpio(i.zona) || (direccion.includes(',') ? direccion.split(',').pop()!.trim() : '');
  const precio = num(i.precio);
  const cocheras = num(i.cocheras);
  const amenities: string[] = Array.isArray(i.amenities) ? i.amenities.map(String) : [];
  const descripcion = limpio(i.descripcion);
  return {
    tipo_de_propiedad: limpio(i.tipo_propiedad),
    direccion,
    zona,
    valor: precio !== null ? unir([i.moneda, precio], ' ') : '',
    dormitorios: num(i.dormitorios) !== null ? String(num(i.dormitorios)) : '',
    banos: num(i.banos) !== null ? String(num(i.banos)) : '',
    mts_const: String(num(i.m2_cubiertos) ?? num(i.m2_total) ?? ''),
    lote: num(i.m2_terreno) !== null ? String(num(i.m2_terreno)) : '',
    garage: cocheras === null ? '' : cocheras > 0 ? 'SI' : 'NO',
    patio_parque: amenities.some((a) => /patio|jard[ií]n|parque/i.test(a)) ? 'SI' : '',
    apto_banco: /apt[oa]\s+(a\s+)?(cr[eé]dito|banco)/i.test(descripcion) ? 'SI' : '',
    notas: unir([amenities.join(', '), descripcion.slice(0, 1000)], '. '),
  };
}

/** Matches guardados de la rueda, filtrados y ordenados como los pide el copiloto. */
async function listarMatches(deps: DepsRueda, i: Fila, propiedadId: number | null, busquedaId: number | null) {
  const estado = ESTADOS.includes(i.estado) ? (i.estado as string) : null;
  let q = deps.supabase()
    .from('rueda_matches')
    .select('*, propiedad:propiedades(*), busqueda:propiedad_busquedas(*)')
    .eq('bajo_umbral', false);
  if (propiedadId) q = q.eq('propiedad_id', propiedadId);
  if (busquedaId) q = q.eq('busqueda_id', busquedaId);
  let matches = await filas(q.order('score', { ascending: false }).limit(MAX_FILAS));

  if (estado) matches = matches.filter((m) => m.estado === estado);
  else if (i.incluir_descartados !== true) matches = matches.filter((m) => m.estado !== 'descartado');
  const dias = entero(i.dias);
  if (dias) {
    const desde = deps.ahora().getTime() - dias * 86_400_000;
    matches = matches.filter((m) => new Date(m.first_seen_at).getTime() >= desde);
  }
  const fecha = (m: Fila) => new Date(m.first_seen_at).getTime() || 0;
  matches.sort((a, b) =>
    i.orden === 'recientes'
      ? fecha(b) - fecha(a) || b.score - a.score
      : b.score - a.score || fecha(b) - fecha(a),
  );
  return matches;
}

const limiteDe = (v: unknown) => Math.min(entero(v) ?? LIMITE_DEFAULT, LIMITE_MAX);

// ───────────────────────── Herramientas ─────────────────────────

const entero = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
/** El texto va dentro de un filtro `or` de PostgREST: comas, paréntesis y comodines lo romperían. */
const textoFiltro = (v: unknown) => limpio(v).replace(/[,()%*\\]/g, ' ').replace(/\s+/g, ' ').trim();

async function filas(q: any): Promise<Fila[]> {
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export function crearHerramientasRueda(deps: DepsRueda): Herramienta[] {
  return [
    {
      nombre: 'buscar_propiedad_cartera',
      descripcion:
        'Busca propiedades de NUESTRA cartera (las que entran en la Rueda de Negocios) por dirección o zona, y opcionalmente tipo. ' +
        'Usala para identificar "la casa de City Bell" antes de pedir sus matches. Si devuelve varias, preguntá cuál.',
      input_schema: {
        type: 'object',
        properties: {
          texto: { type: 'string', description: 'Parte de la dirección o la zona, ej. "City Bell" o "7 y 50".' },
          tipo: { type: 'string', description: 'Opcional: casa, departamento, ph, terreno, local…' },
        },
        required: ['texto'],
      },
      ejecutar: async (i) => {
        const texto = textoFiltro(i.texto);
        if (!texto) throw new Error('Decime la dirección o la zona de la propiedad.');
        let q = deps.supabase().from('propiedades').select('*')
          .or(`direccion.ilike.%${texto}%,zona.ilike.%${texto}%`);
        const tipo = textoFiltro(i.tipo);
        if (tipo) q = q.ilike('tipo_de_propiedad', `%${tipo}%`);
        return (await filas(q.limit(10))).map(propiedadCompacta);
      },
    },
    {
      nombre: 'rueda_matches',
      descripcion:
        'Matches de la Rueda de Negocios: qué búsquedas de otros agentes (compradores potenciales) coinciden con nuestras propiedades, con score de ' +
        'compatibilidad (0-100), motivos y el contacto del agente de cada búsqueda. Sin filtros trae todos (sin descartados) y un resumen `por_propiedad`. ' +
        'Filtrá con propiedad_id (compradores para una propiedad) o busqueda_id. "Nuevos de esta semana" = dias: 7. ' +
        'Con incluir_casi_matches (y propiedad_id o busqueda_id) suma los que quedaron apenas bajo el umbral.',
      input_schema: {
        type: 'object',
        properties: {
          propiedad_id: { type: 'integer', description: 'Id de nuestra propiedad (de buscar_propiedad_cartera).' },
          busqueda_id: { type: 'integer' },
          estado: { type: 'string', enum: [...ESTADOS], description: 'Sólo matches en ese estado. "nuevo" = todavía sin revisar.' },
          dias: { type: 'integer', description: 'Sólo los matches que aparecieron en los últimos N días.' },
          orden: { type: 'string', enum: ['score', 'recientes'], description: 'Default score (mayor a menor compatibilidad).' },
          incluir_descartados: { type: 'boolean' },
          incluir_casi_matches: { type: 'boolean' },
          limite: { type: 'integer', description: `1 a ${LIMITE_MAX}. Default ${LIMITE_DEFAULT}.` },
        },
      },
      ejecutar: async (i) => {
        const propiedadId = entero(i.propiedad_id);
        const busquedaId = entero(i.busqueda_id);
        const matches = await listarMatches(deps, i, propiedadId, busquedaId);

        const limite = limiteDe(i.limite);
        const out: Record<string, unknown> = {
          total: matches.length,
          matches: matches.slice(0, limite).map(matchCompacto),
        };
        if (!propiedadId && !busquedaId) out.por_propiedad = porPropiedad(matches);
        if (i.incluir_casi_matches === true && (propiedadId === null) !== (busquedaId === null)) {
          const { cercanos, umbral } = await deps.casiMatches(busquedaId, propiedadId);
          out.casi_matches = cercanos.map(matchCompacto);
          out.umbral = umbral;
        }
        return out;
      },
    },
    {
      nombre: 'compradores_para_publicacion',
      descripcion:
        'Busca en la Rueda de Negocios compradores (búsquedas de otros agentes) para una publicación de un portal, esté o no en nuestra cartera. ' +
        'Primero leé el link con leer_publicacion y pasá acá esos datos tal cual (más el url). Si el link ya está en la cartera usa sus matches ' +
        'guardados; si no, puntúa la publicación contra todas las búsquedas. Devuelve matches (sobre el umbral) y casi_matches, con el agente de cada búsqueda.',
      input_schema: {
        type: 'object',
        properties: {
          url: { type: 'string' },
          tipo_propiedad: { type: 'string' },
          direccion: { type: 'string', description: 'Con la localidad, ej. "473 e/ 14 y 15, City Bell".' },
          zona: { type: 'string', description: 'Opcional: localidad o barrio, si no viene en la dirección.' },
          precio: { type: 'number' },
          moneda: { type: 'string', enum: ['USD', 'ARS'] },
          dormitorios: { type: 'integer' },
          banos: { type: 'integer' },
          cocheras: { type: 'integer' },
          m2_total: { type: 'number' },
          m2_cubiertos: { type: 'number' },
          m2_terreno: { type: 'number' },
          amenities: { type: 'array', items: { type: 'string' } },
          descripcion: { type: 'string' },
          limite: { type: 'integer', description: `1 a ${LIMITE_MAX}. Default ${LIMITE_DEFAULT}.` },
        },
      },
      ejecutar: async (i) => {
        const limite = limiteDe(i.limite);
        const clave = limpio(i.url) ? claveDeLink(limpio(i.url) as string) : null;
        if (clave) {
          const enCartera = (await filas(
            deps.supabase().from('propiedades').select('*').ilike('link', `%${clave.replace(/[%_\\]/g, '')}%`).limit(5),
          )).find((p) => limpio(p.link).includes(clave));
          if (enCartera) {
            const matches = await listarMatches(deps, {}, Number(enCartera.id), null);
            return {
              en_cartera: true,
              propiedad_id: Number(enCartera.id),
              propiedad: propiedadCompacta(enCartera),
              total: matches.length,
              matches: matches.slice(0, limite).map(matchCompacto),
            };
          }
        }

        const fila = filaDePublicacion(i);
        if (!fila.tipo_de_propiedad && !fila.zona && !fila.direccion) {
          throw new Error('Faltan los datos de la publicación: leela primero con leer_publicacion y pasame tipo, dirección, precio, etc.');
        }
        const { matches, casi, umbral } = await deps.compradoresDeFila(fila);
        const top = matches.slice(0, limite);
        const ids = [...top, ...casi].map((x) => x.id);
        const busquedas = ids.length
          ? await filas(deps.supabase().from('propiedad_busquedas').select('*').in('id', ids))
          : [];
        const porId = new Map(busquedas.map((b) => [Number(b.id), b]));
        const compacto = (x: Puntaje) => {
          const { propiedad: _p, estado: _e, visto: _v, ...resto } = matchCompacto({
            id: -x.id, busqueda_id: x.id, score: x.score, motivos: x.motivos, busqueda: porId.get(x.id),
          });
          return resto;
        };
        return {
          en_cartera: false,
          umbral,
          total: matches.length,
          matches: top.map(compacto),
          casi_matches: casi.map(compacto),
        };
      },
    },
    {
      nombre: 'mensaje_contacto_match',
      descripcion:
        'Arma el mensaje de WhatsApp para contactar al agente de una búsqueda de la Rueda y ofrecerle nuestra propiedad, más el link wa.me si su ' +
        'teléfono está cargado. Pasá match_id; o busqueda_id + propiedad_id para un casi match; o busqueda_id + publicacion para una publicación ' +
        'que no está en la cartera (en `link` poné, si la hay, nuestra Ficha Propio en vez del portal). Mostrá el mensaje para que lo revisen: NO lo envía.',
      input_schema: {
        type: 'object',
        properties: {
          match_id: { type: 'integer' },
          busqueda_id: { type: 'integer' },
          propiedad_id: { type: 'integer' },
          publicacion: {
            type: 'object',
            description: 'Datos de una publicación fuera de la cartera.',
            properties: {
              tipo: { type: 'string' },
              direccion: { type: 'string' },
              valor: { type: 'string', description: 'Precio legible, ej. "USD 120.000".' },
              dormitorios: { type: 'integer' },
              link: { type: 'string' },
            },
          },
          firma: { type: 'string', description: 'Opcional: de parte de quién, ej. "Nahir Alí, de RE/MAX Diagonal II".' },
        },
      },
      ejecutar: async (i) => {
        const sb = deps.supabase();
        let busquedaId = entero(i.busqueda_id);
        let propiedadId = entero(i.propiedad_id);
        let busqueda: Fila | null = null;
        let propiedad: Fila | null = null;
        const matchId = entero(i.match_id);

        if (matchId) {
          const [m] = await filas(
            sb.from('rueda_matches').select('*, propiedad:propiedades(*), busqueda:propiedad_busquedas(*)').eq('id', matchId).limit(1),
          );
          if (!m) throw new Error(`No existe el match ${matchId}.`);
          busquedaId = m.busqueda_id;
          propiedadId = m.propiedad_id;
          busqueda = m.busqueda ?? null;
          propiedad = m.propiedad ?? null;
        } else if (busquedaId && !propiedadId && i.publicacion && typeof i.publicacion === 'object') {
          const pub = i.publicacion as Fila;
          propiedad = {
            tipo_de_propiedad: pub.tipo, direccion: pub.direccion, zona: '', valor: pub.valor,
            dormitorios: pub.dormitorios, link: pub.link,
          };
        } else if (!busquedaId || !propiedadId) {
          throw new Error('Pasame match_id, o busqueda_id con propiedad_id (casi match) o con publicacion (fuera de la cartera).');
        }

        if (!busqueda) [busqueda] = await filas(sb.from('propiedad_busquedas').select('*').eq('id', busquedaId).limit(1));
        if (!propiedad) [propiedad] = await filas(sb.from('propiedades').select('*').eq('id', propiedadId).limit(1));
        if (!busqueda) throw new Error(`No existe la búsqueda ${busquedaId}.`);
        if (!propiedad) throw new Error(`No existe la propiedad ${propiedadId}.`);

        const mensaje = mensajeContacto({ busqueda, propiedad, firma: i.firma });
        const agente = contactoDeAgente(busqueda.agente_cliente);
        return {
          match_id: matchId,
          agente,
          mensaje,
          whatsapp_link: agente.whatsapp ? `https://wa.me/${agente.whatsapp}?text=${encodeURIComponent(mensaje)}` : null,
        };
      },
    },
  ];
}

export const HERRAMIENTAS_RUEDA: Herramienta[] = crearHerramientasRueda({
  supabase: getSupabase,
  casiMatches: casiMatchesReal,
  compradoresDeFila: compradoresDeFilaReal,
  ahora: () => new Date(),
});
