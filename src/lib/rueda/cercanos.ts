// "Casi matches" de la rueda: bajo el umbral y sobre el piso, calculados en vivo.
// Sin LLM y sin escrituras: usan sólo los normalizados ya cacheados. Los usan la ruta
// /api/rueda/matches y el copiloto.
import { getSupabase } from './supabase';
import { loadConfig } from './config';
import { cercanosParaBusqueda, cercanosParaPropiedad, compradoresParaPropiedad, type Compradores } from '@/app/utils/ruedaCercanos';
import type { FilaCruda } from '@/app/utils/ruedaNormalizadorFallback';
import { normalizarFilaSuelta } from './normalizador';
import type { RuedaNormalizado } from '@/app/types';

const PAGINA = 1000;

async function normalizadosDe(supabase: any, tabla: 'propiedad' | 'busqueda') {
  const out: Array<{ id: number; normalizado: RuedaNormalizado }> = [];
  for (let from = 0; ; from += PAGINA) {
    const { data, error } = await supabase
      .from('rueda_normalizados').select('fila_id,normalizado').eq('tabla', tabla).order('fila_id').range(from, from + PAGINA - 1);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) out.push({ id: r.fila_id, normalizado: r.normalizado });
    if (!data || data.length < PAGINA) break;
  }
  return out;
}

/** Exactamente uno de los dos ids. */
export async function casiMatches(busquedaId: number | null, propiedadId: number | null) {
  const supabase = getSupabase() as any;
  const cfg = await loadConfig(supabase);
  const ladoBusqueda = busquedaId !== null;
  const ancla = ladoBusqueda ? busquedaId : propiedadId;
  const { data: filaAncla, error: e1 } = await supabase
    .from('rueda_normalizados').select('normalizado').eq('tabla', ladoBusqueda ? 'busqueda' : 'propiedad').eq('fila_id', ancla).maybeSingle();
  if (e1) throw new Error(e1.message);
  if (!filaAncla) return { cercanos: [], umbral: cfg.umbral };

  const colAncla = ladoBusqueda ? 'busqueda_id' : 'propiedad_id';
  const colOtro = ladoBusqueda ? 'propiedad_id' : 'busqueda_id';
  const { data: existentes, error: e2 } = await supabase
    .from('rueda_matches').select(colOtro).eq(colAncla, ancla).eq('bajo_umbral', false);
  if (e2) throw new Error(e2.message);
  const excluirIds = new Set<number>((existentes ?? []).map((r: any) => r[colOtro]));

  const candidatos = await normalizadosDe(supabase, ladoBusqueda ? 'propiedad' : 'busqueda');
  const top = ladoBusqueda
    ? cercanosParaBusqueda(filaAncla.normalizado, candidatos, cfg, { excluirIds })
    : cercanosParaPropiedad(filaAncla.normalizado, candidatos, cfg, { excluirIds });
  if (top.length === 0) return { cercanos: [], umbral: cfg.umbral };

  const { data: filas, error: e3 } = await supabase
    .from(ladoBusqueda ? 'propiedades' : 'propiedad_busquedas').select('*').in('id', top.map((t) => t.id));
  if (e3) throw new Error(e3.message);
  const porId = new Map<number, any>((filas ?? []).map((f: any) => [f.id, f]));
  const ahora = new Date().toISOString();
  // Forma de RuedaMatch (id negativo = no persistido) para reutilizar MatchCard.
  const items = top
    .filter((t) => porId.has(t.id))
    .map((t) => ({
      id: -t.id,
      busqueda_id: ladoBusqueda ? ancla : t.id,
      propiedad_id: ladoBusqueda ? t.id : ancla,
      score: t.score,
      motivos: t.motivos,
      estado: 'revisado',
      estado_origen: 'sistema',
      bajo_umbral: true,
      notas: null,
      first_seen_at: ahora,
      estado_updated_at: ahora,
      score_updated_at: ahora,
      ...(ladoBusqueda ? { propiedad: porId.get(t.id) } : { busqueda: porId.get(t.id) }),
    }));
  return { cercanos: items, umbral: cfg.umbral };
}

/** Búsquedas compatibles con una fila suelta (una publicación que no está en la cartera). Sin escrituras. */
export async function compradoresDeFila(fila: FilaCruda): Promise<Compradores & { umbral: number }> {
  const supabase = getSupabase() as any;
  const cfg = await loadConfig(supabase);
  const [normalizado, busquedas] = await Promise.all([
    normalizarFilaSuelta(fila, 'propiedad', cfg),
    normalizadosDe(supabase, 'busqueda'),
  ]);
  return { ...compradoresParaPropiedad(normalizado, busquedas, cfg), umbral: cfg.umbral };
}
