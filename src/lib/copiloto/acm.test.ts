import { describe, expect, it, vi } from 'vitest';
import { cargarHerramientasAcm } from './acm';

const ENV = { PROPSEARCH_API_URL: 'https://api.test/', PROPSEARCH_API_TOKEN: 'tok' };
const DEFS = {
  tools: [
    {
      name: 'crear_acm',
      description: 'Crea un ACM.',
      input_schema: { type: 'object', properties: { url: { type: 'string' } }, additionalProperties: false },
    },
  ],
};

function respuesta(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

describe('cargarHerramientasAcm', () => {
  it('arma una herramienta por cada definición del backend', async () => {
    const fetchFn = vi.fn(async () => respuesta(DEFS));
    const hs = await cargarHerramientasAcm({ env: ENV, fetchFn });

    expect(hs.map((h) => h.nombre)).toEqual(['crear_acm']);
    expect(hs[0].descripcion).toBe('Crea un ACM.');
    expect(hs[0].input_schema.properties).toEqual({ url: { type: 'string' } });
    expect(fetchFn).toHaveBeenCalledWith('https://api.test/api/v1/copilot/tools', {
      headers: { Authorization: 'Bearer tok' },
      signal: expect.anything(),
    });
  });

  it('ejecutar hace POST con el input y devuelve el resultado', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(respuesta(DEFS))
      .mockResolvedValueOnce(respuesta({ resultado: { acm_id: 'a1' }, error: false }));
    const [crear] = await cargarHerramientasAcm({ env: ENV, fetchFn });

    await expect(crear.ejecutar({ url: 'https://x.com/1' })).resolves.toEqual({ acm_id: 'a1' });
    const [url, init] = fetchFn.mock.calls[1];
    expect(url).toBe('https://api.test/api/v1/copilot/tools/crear_acm');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ url: 'https://x.com/1' });
  });

  it('un error de la herramienta se lanza con el mensaje del backend', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(respuesta(DEFS))
      .mockResolvedValueOnce(respuesta({ resultado: { error: 'No existe el ACM x.' }, error: true }));
    const [crear] = await cargarHerramientasAcm({ env: ENV, fetchFn });

    await expect(crear.ejecutar({})).rejects.toThrow('No existe el ACM x.');
  });

  it('sin configuración no hay herramientas de ACM (y no llama a nada)', async () => {
    const fetchFn = vi.fn();
    expect(await cargarHerramientasAcm({ env: {}, fetchFn })).toEqual([]);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('si el backend no responde, el copiloto sigue sin ACM', async () => {
    const fetchFn = vi.fn(async () => respuesta({ detail: 'caído' }, 503));
    expect(await cargarHerramientasAcm({ env: ENV, fetchFn })).toEqual([]);
  });
});
