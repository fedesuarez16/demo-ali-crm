import { NextRequest, NextResponse } from 'next/server';
import { requireCrmSession } from '@/lib/requireCrmSession';
import { getSupabase } from '@/lib/rueda/supabase';
import { casiMatches } from '@/lib/rueda/cercanos';

/**
 * GET /api/rueda/matches?busquedaId=|propiedadId=|estado=nuevo&incluirDescartados=1
 * Matches visibles (bajo_umbral=false) con propiedad y búsqueda embebidas.
 * Orden: score desc, first_seen_at desc.
 * Con cercanos=1 (+ busquedaId o propiedadId): { cercanos, umbral } con los 3 "casi matches" calculados en vivo.
 */
export async function GET(request: NextRequest) {
  const noAuth = await requireCrmSession(request);
  if (noAuth) return noAuth;

  const sp = request.nextUrl.searchParams;
  const entero = (k: string) => {
    const v = sp.get(k);
    if (v === null || v === '') return null;
    const n = Number(v);
    return Number.isInteger(n) ? n : NaN;
  };
  const busquedaId = entero('busquedaId');
  const propiedadId = entero('propiedadId');
  if (Number.isNaN(busquedaId) || Number.isNaN(propiedadId)) {
    return NextResponse.json({ error: 'busquedaId/propiedadId inválidos' }, { status: 400 });
  }
  const estado = sp.get('estado');
  const incluirDescartados = sp.get('incluirDescartados') === '1' || sp.get('incluirDescartados') === 'true';

  try {
    if (sp.get('cercanos') === '1') {
      if ((busquedaId === null) === (propiedadId === null)) {
        return NextResponse.json({ error: 'cercanos requiere busquedaId o propiedadId (solo uno)' }, { status: 400 });
      }
      return NextResponse.json(await casiMatches(busquedaId, propiedadId));
    }
    let q = getSupabase()
      .from('rueda_matches')
      .select('*, propiedad:propiedades(*), busqueda:propiedad_busquedas(*)')
      .eq('bajo_umbral', false)
      .order('score', { ascending: false })
      .order('first_seen_at', { ascending: false })
      .order('id', { ascending: true })
      .limit(1000);
    if (busquedaId !== null) q = q.eq('busqueda_id', busquedaId);
    if (propiedadId !== null) q = q.eq('propiedad_id', propiedadId);
    if (estado) q = q.eq('estado', estado);
    else if (!incluirDescartados) q = q.neq('estado', 'descartado');

    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return NextResponse.json({ matches: data ?? [] });
  } catch (err: any) {
    console.error('rueda/matches GET:', err);
    return NextResponse.json({ error: err?.message || 'Error inesperado' }, { status: 500 });
  }
}
