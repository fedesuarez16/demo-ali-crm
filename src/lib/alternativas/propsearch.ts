// Cliente server-only del verificador de PropSearch. Remax bloquea los pedidos desde servidor, así
// que la consulta la hace ese backend con su navegador de Apify. Usa las mismas env que el copiloto
// (src/lib/copiloto/acm.ts): PROPSEARCH_API_URL y PROPSEARCH_API_TOKEN.
import type { ResultadoLink } from './alternativas';

type Env = Record<string, string | undefined>;
type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const TIMEOUT_MS = 240_000;

export async function verificarLinks(
  urls: string[],
  { env, fetchFn }: { env: Env; fetchFn: FetchFn },
): Promise<ResultadoLink[]> {
  const base = env.PROPSEARCH_API_URL?.trim().replace(/\/+$/, '');
  const token = env.PROPSEARCH_API_TOKEN?.trim();
  if (!base || !token) throw new Error('Faltan PROPSEARCH_API_URL o PROPSEARCH_API_TOKEN');

  const res = await fetchFn(`${base}/api/v1/copilot/verificar-alternativas`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ urls }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !Array.isArray(data?.resultados)) {
    throw new Error(typeof data?.detail === 'string' ? data.detail : `PropSearch respondió ${res.status}`);
  }
  return data.resultados;
}
