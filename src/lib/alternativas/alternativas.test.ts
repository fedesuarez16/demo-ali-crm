import { describe, expect, it, vi } from 'vitest';
import {
  armarTexto,
  describirPropiedad,
  extraerPrecio,
  normalizarDireccion,
  parsearAlternativas,
  procesarAlternativas,
  type DatosPropiedad,
} from './alternativas';
import { verificarLinks } from './propsearch';

const R1 = 'https://www.remax.com.ar/420161532-16?associate=420161202';
const R2 = 'https://www.remax.com.ar/420161322-77?associate=420161202';

const DATOS: DatosPropiedad = {
  direccion: '39 Entre 19 y 20 1200',
  tipo: 'ph',
  dormitorios: 2,
  m2_total: 59.7,
  m2_cubiertos: 56.9,
  m2_terreno: null,
  cocheras: null,
  extras: ['Patio'],
  precio: 79000,
  moneda: 'USD',
};

describe('parsearAlternativas', () => {
  it('empareja cada descripción con el link de abajo, como se cargan hoy', () => {
    const texto = `\n📍 39 Entre 19 y 20 | 💰 USD $79.000\n${R1}\n\n📍 19 Esq. 50 | 💰 USD $68.000\n${R2}\n`;
    expect(parsearAlternativas(texto)).toEqual([
      { url: R1, descripcion: '📍 39 Entre 19 y 20 | 💰 USD $79.000' },
      { url: R2, descripcion: '📍 19 Esq. 50 | 💰 USD $68.000' },
    ]);
  });

  it('acepta links pelados, varios por línea y sin https', () => {
    expect(parsearAlternativas(`${R1} ${R2}\nwww.remax.com.ar/420161527-26`).map((a) => a.url)).toEqual([
      R1,
      R2,
      'https://www.remax.com.ar/420161527-26',
    ]);
  });

  it('acepta descripción y link en la misma línea, y saca la puntuación final', () => {
    expect(parsearAlternativas(`📍 39 e/ 19 y 20: (${R1}).`)).toEqual([{ url: R1, descripcion: '📍 39 e/ 19 y 20' }]);
  });

  it('un link repetido se toma una sola vez y se queda con la descripción', () => {
    expect(parsearAlternativas(`${R1}\n📍 39 e/ 19 y 20\n${R1}`)).toEqual([{ url: R1, descripcion: '📍 39 e/ 19 y 20' }]);
  });

  it('sin links devuelve vacío', () => {
    expect(parsearAlternativas('hola')).toEqual([]);
  });
});

describe('normalizarDireccion', () => {
  it.each([
    ['39 Entre 19 y 20 1200', '39 e/ 19 y 20'],
    ['26 E/ 35 y 36 100', '26 e/ 35 y 36'],
    ['471 E/ 15a y 17 City Bell 1000', '471 e/ 15a y 17 City Bell'],
    ['Calle 15 Entre 43 y 44 500', '15 e/ 43 y 44'],
    ['18 e/ 37 y 38', '18 e/ 37 y 38'],
    ['Montevideo 1250', 'Montevideo 1250'],
    ['Calle 487 Entre 18 y 20 0', '487 e/ 18 y 20'],
    ['Calle 21 00. Entre 462 y 464', '21 e/ 462 y 464'],
    ['6 y 55', '6 y 55'],
    ['Calle 70 entre 11 y 12 819, La Plata, Provincia de Buenos Aires', '70 e/ 11 y 12'],
    ['58 e 16 y 17, La Plata', '58 e/ 16 y 17'],
    ['Calle 48 esquina 8, La Plata', '48 esq 8'],
  ])('%s → %s', (entrada, salida) => expect(normalizarDireccion(entrada)).toBe(salida));
});

describe('describirPropiedad', () => {
  it('arma la línea con el formato del equipo', () => {
    expect(describirPropiedad(DATOS)).toBe('📍 39 e/ 19 y 20 | 🛏️ 2 Dormitorios | 📏 57 m² | 🌳 Patio | 💰 USD $79.000');
  });

  it('singulares y cocheras', () => {
    expect(describirPropiedad({ ...DATOS, dormitorios: 1, cocheras: 1, extras: [] })).toContain('🛏️ 1 Dormitorio | 📏 57 m² | 🚗 Cochera |');
    expect(describirPropiedad({ ...DATOS, cocheras: 2, extras: [] })).toContain('🚗 2 Cocheras');
  });

  it('los m² son los cubiertos, como los carga el equipo; sin ese dato, los totales', () => {
    expect(describirPropiedad({ ...DATOS, m2_total: 330, m2_cubiertos: 280 })).toContain('📏 280 m²');
    expect(describirPropiedad({ ...DATOS, m2_total: 118, m2_cubiertos: null })).toContain('📏 118 m²');
  });

  it('el balcón lleva su propio emoji', () => {
    expect(describirPropiedad({ ...DATOS, extras: ['Patio', 'Balcón', 'Terraza'] })).toContain('🌳 Patio | 🏙️ Balcón, Terraza |');
  });

  it('un terreno usa la superficie del lote', () => {
    expect(
      describirPropiedad({ ...DATOS, tipo: 'terrenos_y_lotes', dormitorios: null, m2_total: null, m2_cubiertos: null, m2_terreno: 2600, extras: [] }),
    ).toBe('📍 39 e/ 19 y 20 | 🌳 2.600 m² | 💰 USD $79.000');
  });

  it('omite lo que falta, sin inventar', () => {
    expect(describirPropiedad({ ...DATOS, dormitorios: null, m2_total: null, m2_cubiertos: null, extras: [], precio: null })).toBe('📍 39 e/ 19 y 20');
    expect(describirPropiedad({ ...DATOS, direccion: null })).toBeNull();
  });
});

describe('extraerPrecio', () => {
  it.each([
    ['💰 USD $79.000', 79000],
    ['📍 1 | 💰 USD $140 .000', 140000],
    ['💰 USD $ 1.250.000 | Patio', 1250000],
    ['📏 59 m²', null],
  ])('%s', (texto, precio) => expect(extraerPrecio(texto)).toBe(precio));
});

describe('procesarAlternativas', () => {
  const pub = (url: string, datos: DatosPropiedad | null = DATOS) => ({ url, estado: 'publicada' as const, motivo: 'ok', datos });

  it('respeta la descripción que ya tiene el formato y avisa si cambió el precio', () => {
    const [a] = procesarAlternativas([{ url: R1, descripcion: '📍 A mano | 💰 USD $85.000' }], [pub(R1)]);
    expect(a.descripcion).toBe('📍 A mano | 💰 USD $85.000');
    expect(a.cambioPrecio).toEqual({ antes: 85000, ahora: 79000, moneda: 'USD' });
  });

  it('un link pelado o con texto suelto recibe la línea con emojis', () => {
    const [a, b] = procesarAlternativas([{ url: R1, descripcion: '' }, { url: R2, descripcion: 'mirá esta' }], [pub(R1), pub(R2)]);
    expect(a.descripcion).toContain('📍 39 e/ 19 y 20');
    expect(b.descripcion).toContain('📍 39 e/ 19 y 20');
    expect(a.cambioPrecio).toBeNull();
  });

  it('sin datos conserva el texto original, y un link sin respuesta queda sin verificar', () => {
    const [a, b] = procesarAlternativas([{ url: R1, descripcion: 'mirá esta' }, { url: R2, descripcion: '' }], [pub(R1, null)]);
    expect(a.descripcion).toBe('mirá esta');
    expect(b.estado).toBe('sin_verificar');
  });

  it('armarTexto deja el link intacto debajo de cada descripción', () => {
    const r = procesarAlternativas([{ url: R1, descripcion: '📍 A' }, { url: R2, descripcion: '' }], [pub(R1), pub(R2, null)]);
    expect(armarTexto(r)).toBe(`📍 A\n${R1}\n\n${R2}`);
  });
});

describe('verificarLinks', () => {
  const ENV = { PROPSEARCH_API_URL: 'https://api.test/', PROPSEARCH_API_TOKEN: 'tok' };
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

  it('llama al backend con el token', async () => {
    const fetchFn = vi.fn(async (_u: string, _i?: RequestInit) => json({ resultados: [] }));
    await expect(verificarLinks([R1], { env: ENV, fetchFn })).resolves.toEqual([]);
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('https://api.test/api/v1/copilot/verificar-alternativas');
    expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(JSON.parse(init!.body as string)).toEqual({ urls: [R1] });
  });

  it('falla claro sin configuración o si el backend da error', async () => {
    await expect(verificarLinks([R1], { env: {}, fetchFn: vi.fn() })).rejects.toThrow('PROPSEARCH');
    await expect(verificarLinks([R1], { env: ENV, fetchFn: async () => json({ detail: 'roto' }, 422) })).rejects.toThrow('roto');
  });
});
