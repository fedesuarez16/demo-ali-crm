import { NextRequest, NextResponse } from 'next/server';
import { requireCrmSession } from '@/lib/requireCrmSession';
import { MAX_LINKS } from '@/lib/alternativas/alternativas';
import { verificarLinks } from '@/lib/alternativas/propsearch';

export const maxDuration = 300;

/** POST /api/alternativas/verificar { urls: string[] } → { resultados }. Solo consulta, no modifica nada. */
export async function POST(request: NextRequest) {
  const noAuth = await requireCrmSession(request);
  if (noAuth) return noAuth;

  const body = await request.json().catch(() => null);
  const urls: unknown = body?.urls;
  if (!Array.isArray(urls) || !urls.length || !urls.every((u) => typeof u === 'string')) {
    return NextResponse.json({ error: 'Pegá al menos un link' }, { status: 400 });
  }
  if (urls.length > MAX_LINKS) {
    return NextResponse.json({ error: `Máximo ${MAX_LINKS} links por vez` }, { status: 400 });
  }

  try {
    return NextResponse.json({ resultados: await verificarLinks(urls, { env: process.env, fetchFn: fetch }) });
  } catch (err: any) {
    console.error('alternativas/verificar:', err);
    return NextResponse.json({ error: `No se pudo verificar: ${err?.message || 'error inesperado'}` }, { status: 502 });
  }
}
