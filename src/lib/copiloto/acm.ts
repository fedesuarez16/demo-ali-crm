// Herramientas que viven en OTRO sistema, el backend de búsquedas (PropSearch): búsqueda de propiedades en
// portales y ACM (análisis comparativo de mercado / tasación). Las definiciones se piden al backend en vez de copiarlas acá, así no se
// desincronizan; cada `ejecutar` es un POST a ese backend.
//
// Env (server-only): PROPSEARCH_API_URL (base del backend, sin /api/v1) y PROPSEARCH_API_TOKEN (el
// COPILOT_SERVICE_TOKEN del backend). Sin alguna de las dos, o con el backend caído, el copiloto sigue
// andando sin ellas.

import type { Herramienta } from './herramientas';

type Env = Record<string, string | undefined>;
type FetchFn = (url: string, init?: any) => Promise<Response>;

interface DefinicionRemota {
  name: string;
  description: string;
  input_schema: Herramienta['input_schema'];
}

const CACHE_MS = 10 * 60_000;
const TIMEOUT_DEFINICIONES_MS = 5_000;
// Importar una publicación o valuar con IA puede tardar: el límite real es el maxDuration de la ruta.
const TIMEOUT_EJECUCION_MS = 240_000;

let cache: { hasta: number; herramientas: Herramienta[] } | null = null;

/** Herramientas de PropSearch (búsquedas y ACM) para el agente (cacheadas 10 min). */
export async function herramientasAcm(): Promise<Herramienta[]> {
  if (cache && cache.hasta > Date.now()) return cache.herramientas;
  const herramientas = await cargarHerramientasAcm({ env: process.env, fetchFn: fetch });
  // Un fallo no se cachea: el próximo mensaje vuelve a intentar.
  if (herramientas.length) cache = { hasta: Date.now() + CACHE_MS, herramientas };
  return herramientas;
}

export async function cargarHerramientasAcm({ env, fetchFn }: { env: Env; fetchFn: FetchFn }): Promise<Herramienta[]> {
  const base = env.PROPSEARCH_API_URL?.trim().replace(/\/+$/, '');
  const token = env.PROPSEARCH_API_TOKEN?.trim();
  if (!base || !token) return [];
  const headers = { Authorization: `Bearer ${token}` };

  let defs: DefinicionRemota[];
  try {
    const res = await fetchFn(`${base}/api/v1/copilot/tools`, {
      headers,
      signal: AbortSignal.timeout(TIMEOUT_DEFINICIONES_MS),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    defs = (await res.json()).tools ?? [];
  } catch (e: any) {
    console.error('copiloto: no se pudieron cargar las herramientas de PropSearch:', e?.message ?? e);
    return [];
  }

  return defs.map((d) => ({
    nombre: d.name,
    descripcion: d.description,
    input_schema: d.input_schema,
    ejecutar: async (input) => {
      const res = await fetchFn(`${base}/api/v1/copilot/tools/${encodeURIComponent(d.name)}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify(input ?? {}),
        signal: AbortSignal.timeout(TIMEOUT_EJECUCION_MS),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.detail ?? `PropSearch respondió ${res.status}`);
      if (data?.error) throw new Error(data.resultado?.error ?? 'PropSearch devolvió un error');
      return data?.resultado ?? null;
    },
  }));
}
