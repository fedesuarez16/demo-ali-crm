import { describe, expect, it, vi } from 'vitest';
import { contactoDeAgente, crearHerramientasRueda, mensajeContacto } from './rueda';

const AHORA = new Date('2026-12-18T12:00:00-03:00');

const casaCityBell = {
  id: 7, tipo_de_propiedad: 'Casa', direccion: '473 e/ 14 y 15', zona: 'City Bell',
  valor: 'USD 180.000', dormitorios: '3', link: 'https://app.test/p/abc',
};
const deptoLP = {
  id: 8, tipo_de_propiedad: 'Departamento', direccion: '7 y 50', zona: 'La Plata',
  valor: 'USD 95.000', dormitorios: '2', link: '',
};
const busquedaMarta = {
  id: 31, agente_cliente: 'Marta Gómez (RE/MAX Plaza) 221 555-1234', tipo_de_propiedad: 'Casa',
  zona: 'City Bell / Gonnet', valor: 'hasta USD 200.000', dormitorios: '3',
};
const busquedaJuan = {
  id: 32, agente_cliente: 'Juan Pérez', tipo_de_propiedad: 'Departamento', zona: 'La Plata',
  valor: 'USD 100.000', dormitorios: '2',
};

function match(id: number, over: Record<string, unknown>) {
  return {
    id, score: 70, estado: 'revisado', bajo_umbral: false,
    first_seen_at: '2026-12-01T10:00:00Z',
    motivos: [{ criterio: 'zona', estado: 'ok', texto: 'Misma zona' }],
    ...over,
  };
}

const MATCHES = [
  match(1, { busqueda_id: 32, propiedad_id: 8, score: 72, propiedad: deptoLP, busqueda: busquedaJuan }),
  match(2, {
    busqueda_id: 31, propiedad_id: 7, score: 91, estado: 'nuevo',
    first_seen_at: '2026-12-16T09:00:00Z', propiedad: casaCityBell, busqueda: busquedaMarta,
  }),
  match(3, { busqueda_id: 32, propiedad_id: 7, score: 66, estado: 'descartado', propiedad: casaCityBell, busqueda: busquedaJuan }),
];

/** Supabase de mentira: guarda los filtros y devuelve las filas de la tabla pedida que los cumplen. */
function fakeSupabase(tablas: Record<string, any[]>) {
  const llamadas: Array<{ tabla: string; filtros: Array<[string, string, unknown]> }> = [];
  return {
    llamadas,
    from(tabla: string) {
      const filtros: Array<[string, string, unknown]> = [];
      llamadas.push({ tabla, filtros });
      const q: any = {
        select: () => q, order: () => q, limit: () => q,
        eq: (c: string, v: unknown) => (filtros.push(['eq', c, v]), q),
        in: (c: string, v: unknown) => (filtros.push(['in', c, v]), q),
        or: (v: string) => (filtros.push(['or', '', v]), q),
        ilike: (c: string, v: unknown) => (filtros.push(['ilike', c, v]), q),
        then: (ok: (r: { data: any[]; error: null }) => unknown) => {
          const data = (tablas[tabla] ?? []).filter((r) =>
            filtros.every(([op, c, v]) =>
              op === 'eq' ? r[c] === v : op === 'in' ? (v as unknown[]).includes(r[c]) : true,
            ),
          );
          return Promise.resolve({ data, error: null }).then(ok);
        },
      };
      return q;
    },
  };
}

const sinCompradores = vi.fn(async () => ({ matches: [], casi: [], umbral: 70 }));

function herramientas(
  tablas: Record<string, any[]> = {},
  casiMatches = vi.fn(async () => ({ cercanos: [], umbral: 70 })),
  compradoresDeFila: any = sinCompradores,
) {
  const sb = fakeSupabase({ rueda_matches: MATCHES, propiedades: [casaCityBell, deptoLP], propiedad_busquedas: [busquedaMarta, busquedaJuan], ...tablas });
  const hs = crearHerramientasRueda({ supabase: () => sb, casiMatches, compradoresDeFila, ahora: () => AHORA });
  const tool = (nombre: string) => {
    const h = hs.find((x) => x.nombre === nombre);
    if (!h) throw new Error(`no existe ${nombre}`);
    return h;
  };
  return { sb, tool, casiMatches };
}

describe('contactoDeAgente', () => {
  it('separa el nombre del teléfono y arma el número de WhatsApp argentino', () => {
    expect(contactoDeAgente('Marta Gómez (RE/MAX Plaza) 221 555-1234')).toEqual({
      nombre: 'Marta Gómez (RE/MAX Plaza)', telefono: '221 555-1234', whatsapp: '5492215551234',
    });
  });

  it('sin teléfono devuelve sólo el nombre', () => {
    expect(contactoDeAgente('Juan Pérez')).toEqual({ nombre: 'Juan Pérez', telefono: null, whatsapp: null });
  });

  it('respeta un número que ya trae el 54', () => {
    expect(contactoDeAgente('Ana +54 9 221 477-0660').whatsapp).toBe('5492214770660');
  });
});

describe('mensajeContacto', () => {
  it('le ofrece al agente nuestra propiedad para su búsqueda, con el link', () => {
    const m = mensajeContacto({ busqueda: busquedaMarta, propiedad: casaCityBell });
    expect(m).toContain('Hola Marta!');
    expect(m).toContain('Casa en City Bell / Gonnet');
    expect(m).toContain('473 e/ 14 y 15, City Bell');
    expect(m).toContain('USD 180.000');
    expect(m).toContain('https://app.test/p/abc');
    expect(m).toContain('Rueda de Negocios');
  });
});

describe('rueda_matches', () => {
  it('por defecto: sin descartados, de mayor a menor compatibilidad, con el contacto del agente', async () => {
    const { tool } = herramientas();
    const r: any = await tool('rueda_matches').ejecutar({});

    expect(r.total).toBe(2);
    expect(r.matches.map((m: any) => m.match_id)).toEqual([2, 1]);
    expect(r.matches[0]).toMatchObject({
      score: 91, estado: 'nuevo',
      propiedad: { id: 7, direccion: '473 e/ 14 y 15', zona: 'City Bell' },
      busqueda: { id: 31, tipo: 'Casa', zona: 'City Bell / Gonnet' },
      agente: { nombre: 'Marta Gómez (RE/MAX Plaza)', whatsapp: '5492215551234' },
    });
    expect(r.por_propiedad).toEqual([
      { propiedad_id: 7, direccion: '473 e/ 14 y 15, City Bell', matches: 1, mejor_score: 91 },
      { propiedad_id: 8, direccion: '7 y 50, La Plata', matches: 1, mejor_score: 72 },
    ]);
  });

  it('"los nuevos de esta semana": filtra por fecha de aparición', async () => {
    const { tool } = herramientas();
    const r: any = await tool('rueda_matches').ejecutar({ dias: 7 });
    expect(r.matches.map((m: any) => m.match_id)).toEqual([2]);
  });

  it('ordena por más recientes si se lo piden', async () => {
    const { tool } = herramientas();
    const r: any = await tool('rueda_matches').ejecutar({ orden: 'recientes' });
    expect(r.matches.map((m: any) => m.match_id)).toEqual([2, 1]);
    const r2: any = await tool('rueda_matches').ejecutar({ orden: 'recientes', incluir_descartados: true });
    expect(r2.matches.map((m: any) => m.match_id)).toEqual([2, 1, 3]);
  });

  it('filtra por propiedad en la consulta y suma los casi matches si se piden', async () => {
    const casiMatches = vi.fn(async () => ({
      umbral: 70,
      cercanos: [{ id: -32, busqueda_id: 32, propiedad_id: 7, score: 55, motivos: [], busqueda: busquedaJuan }],
    }));
    const { tool, sb } = herramientas({}, casiMatches);
    const r: any = await tool('rueda_matches').ejecutar({ propiedad_id: 7, incluir_casi_matches: true });

    expect(sb.llamadas[0].filtros).toContainEqual(['eq', 'propiedad_id', 7]);
    expect(casiMatches).toHaveBeenCalledWith(null, 7);
    expect(r.casi_matches).toEqual([
      expect.objectContaining({ busqueda: expect.objectContaining({ id: 32 }), score: 55, match_id: null }),
    ]);
  });
});

describe('buscar_propiedad_cartera', () => {
  it('busca por dirección o zona y filtra por tipo', async () => {
    const { tool, sb } = herramientas();
    const r: any = await tool('buscar_propiedad_cartera').ejecutar({ texto: 'City Bell', tipo: 'casa' });

    expect(sb.llamadas[0].filtros).toContainEqual(['or', '', 'direccion.ilike.%City Bell%,zona.ilike.%City Bell%']);
    expect(sb.llamadas[0].filtros).toContainEqual(['ilike', 'tipo_de_propiedad', '%casa%']);
    expect(r[0]).toMatchObject({ id: 7, direccion: '473 e/ 14 y 15', zona: 'City Bell' });
  });

  it('no deja que el texto rompa el filtro de PostgREST', async () => {
    const { tool, sb } = herramientas();
    await tool('buscar_propiedad_cartera').ejecutar({ texto: '7 y 50, (La Plata)' });
    expect(sb.llamadas[0].filtros).toContainEqual(['or', '', 'direccion.ilike.%7 y 50 La Plata%,zona.ilike.%7 y 50 La Plata%']);
  });
});

describe('mensaje_contacto_match', () => {
  it('arma el mensaje y el link de WhatsApp desde un match', async () => {
    const { tool } = herramientas();
    const r: any = await tool('mensaje_contacto_match').ejecutar({ match_id: 2 });

    expect(r.mensaje).toContain('Hola Marta!');
    expect(r.agente).toMatchObject({ nombre: 'Marta Gómez (RE/MAX Plaza)', telefono: '221 555-1234' });
    expect(r.whatsapp_link).toMatch(/^https:\/\/wa\.me\/5492215551234\?text=Hola%20Marta!/);
  });

  it('sirve también para un casi match (búsqueda + propiedad) y sin teléfono no inventa link', async () => {
    const { tool } = herramientas();
    const r: any = await tool('mensaje_contacto_match').ejecutar({ busqueda_id: 32, propiedad_id: 7 });

    expect(r.mensaje).toContain('Hola Juan!');
    expect(r.whatsapp_link).toBeNull();
  });

  it('pide un match o el par búsqueda + propiedad', async () => {
    const { tool } = herramientas();
    await expect(tool('mensaje_contacto_match').ejecutar({ propiedad_id: 7 })).rejects.toThrow(/match_id/);
  });
});

describe('compradores_para_publicacion', () => {
  const ML = 'https://casa.mercadolibre.com.ar/MLA-1739373695-casa-en-city-bell-_JM';
  const datos = {
    url: ML, tipo_propiedad: 'casa', direccion: '473 e/ 14 y 15, City Bell', precio: 120000, moneda: 'USD',
    dormitorios: 3, banos: 2, m2_cubiertos: 140, m2_terreno: 300, cocheras: 1,
    amenities: ['pileta'], descripcion: 'Apta crédito',
  };

  it('si la publicación ya está en la cartera, usa sus matches guardados', async () => {
    const compradores = vi.fn();
    const enCartera = { ...casaCityBell, link: ML };
    const { tool } = herramientas({ propiedades: [enCartera, deptoLP] }, undefined, compradores);
    const r: any = await tool('compradores_para_publicacion').ejecutar(datos);

    expect(r.en_cartera).toBe(true);
    expect(r.propiedad_id).toBe(7);
    expect(r.matches.map((m: any) => m.match_id)).toEqual([2]);
    expect(compradores).not.toHaveBeenCalled();
  });

  it('si no está, puntúa la publicación contra todas las búsquedas y trae su agente', async () => {
    const compradores = vi.fn(async () => ({
      umbral: 70,
      matches: [{ id: 31, score: 84, motivos: [{ criterio: 'zona', estado: 'ok', texto: 'Misma zona' }] }],
      casi: [{ id: 32, score: 52, motivos: [] }],
    }));
    const { tool } = herramientas({}, undefined, compradores);
    const r: any = await tool('compradores_para_publicacion').ejecutar(datos);

    expect(r.en_cartera).toBe(false);
    expect(compradores).toHaveBeenCalledWith(expect.objectContaining({
      tipo_de_propiedad: 'casa', direccion: '473 e/ 14 y 15, City Bell', zona: 'City Bell',
      valor: 'USD 120000', dormitorios: '3', banos: '2', mts_const: '140', lote: '300', garage: 'SI',
    }));
    expect(r.matches[0]).toMatchObject({
      match_id: null, score: 84, busqueda: { id: 31, zona: 'City Bell / Gonnet' },
      agente: { nombre: 'Marta Gómez (RE/MAX Plaza)', whatsapp: '5492215551234' },
    });
    expect(r.casi_matches[0]).toMatchObject({ score: 52, busqueda: { id: 32 } });
  });

  it('pide al menos tipo o zona: sin datos no hay con qué comparar', async () => {
    const { tool } = herramientas();
    await expect(tool('compradores_para_publicacion').ejecutar({ url: ML })).rejects.toThrow(/leer_publicacion/);
  });
});

describe('mensaje_contacto_match con una publicación que no está en la cartera', () => {
  it('arma el mensaje con los datos de la publicación', async () => {
    const { tool } = herramientas();
    const r: any = await tool('mensaje_contacto_match').ejecutar({
      busqueda_id: 31,
      publicacion: { tipo: 'Casa', direccion: '473 e/ 14 y 15, City Bell', valor: 'USD 120.000', dormitorios: 3, link: 'https://app.test/p/z' },
    });
    expect(r.mensaje).toContain('Hola Marta!');
    expect(r.mensaje).toContain('Casa en 473 e/ 14 y 15, City Bell');
    expect(r.mensaje).toContain('https://app.test/p/z');
  });
});
