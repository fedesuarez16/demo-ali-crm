import { describe, expect, it } from 'vitest';
import { crearHerramientaMensaje } from './mensajes';

const AHORA = new Date('2026-12-18T17:00:00Z'); // 14:00 en Buenos Aires

/** Supabase de mentira: lee leads por id y guarda lo que se inserta en tareas_mensaje. */
function fakeSupabase(leads: any[]) {
  const insertados: any[] = [];
  return {
    insertados,
    from(tabla: string) {
      let id: unknown;
      let fila: any;
      const q: any = {
        select: () => q,
        eq: (_c: string, v: unknown) => ((id = v), q),
        insert: (f: any) => ((fila = f), q),
        single: () => q,
        maybeSingle: () => q,
        then: (ok: (r: { data: any; error: null }) => unknown) => {
          if (tabla === 'leads') return Promise.resolve({ data: leads.find((l) => l.id === id) ?? null, error: null }).then(ok);
          const guardada = { id: insertados.length + 1, ...fila };
          insertados.push(guardada);
          return Promise.resolve({ data: guardada, error: null }).then(ok);
        },
      };
      return q;
    },
  };
}

const LUNES = '2026-12-21T12:00:00Z';

const LAURA = { id: 12, nombre: 'Laura Díaz', whatsapp_id: '+54 9 221 573-5321' };

function agendar(leads: Array<{ id: number; nombre: string; whatsapp_id: string | null }> = [LAURA]) {
  const sb = fakeSupabase(leads);
  const h = crearHerramientaMensaje({ supabase: () => sb as any, ahora: () => AHORA });
  return { sb, ejecutar: (i: Record<string, unknown>) => h.ejecutar(i) as Promise<any> };
}

describe('agendar_mensaje', () => {
  it('guarda la tarea con el mensaje y devuelve el link de WhatsApp con el texto precargado', async () => {
    const { sb, ejecutar } = agendar();
    const r = await ejecutar({ lead_id: 12, mensaje: 'Hola Laura, ¿te queda bien visitar el depto el sábado?', fecha: LUNES });

    expect(sb.insertados).toEqual([
      expect.objectContaining({ id: 1, lead_id: 12, mensaje: 'Hola Laura, ¿te queda bien visitar el depto el sábado?', vence_at: '2026-12-21T12:00:00.000Z' }),
    ]);
    expect(r).toEqual({
      tarea_id: 1,
      cliente: 'Laura Díaz',
      telefono: '5492215735321',
      whatsapp_link: 'https://wa.me/5492215735321?text=Hola%20Laura%2C%20%C2%BFte%20queda%20bien%20visitar%20el%20depto%20el%20s%C3%A1bado%3F',
      vence: '2026-12-21T12:00:00.000Z',
    });
  });

  it('respeta la fecha pedida para mandarlo', async () => {
    const { sb, ejecutar } = agendar();
    const r = await ejecutar({ lead_id: 12, mensaje: 'Hola', fecha: '2026-12-21T12:00:00Z' });
    expect(sb.insertados[0].vence_at).toBe('2026-12-21T12:00:00.000Z');
    expect(r.vence).toBe('2026-12-21T12:00:00.000Z');
  });

  it('sin teléfono guarda la tarea igual pero no arma link', async () => {
    const { ejecutar } = agendar([{ id: 12, nombre: 'Laura', whatsapp_id: null }]);
    const r = await ejecutar({ lead_id: 12, mensaje: 'Hola', fecha: LUNES });
    expect(r).toMatchObject({ tarea_id: 1, telefono: null, whatsapp_link: null });
  });

  it('rechaza un lead que no existe, un mensaje vacío o una fecha inválida', async () => {
    const { sb, ejecutar } = agendar();
    await expect(ejecutar({ lead_id: 99, mensaje: 'Hola', fecha: LUNES })).rejects.toThrow(/lead/);
    await expect(ejecutar({ lead_id: 12, mensaje: '   ', fecha: LUNES })).rejects.toThrow(/mensaje/);
    await expect(ejecutar({ lead_id: 12, mensaje: 'Hola', fecha: 'el lunes' })).rejects.toThrow(/fecha/);
    expect(sb.insertados).toEqual([]);
  });

  // Sin fecha quedaba vencida al minuto de crearla: el copiloto tiene que preguntar para cuándo
  it('sin fecha no agenda: pide que pregunten para cuándo', async () => {
    const { sb, ejecutar } = agendar();
    await expect(ejecutar({ lead_id: 12, mensaje: 'Hola' })).rejects.toThrow(/para cuándo/);
    await expect(ejecutar({ lead_id: 12, mensaje: 'Hola', fecha: '' })).rejects.toThrow(/para cuándo/);
    expect(sb.insertados).toEqual([]);
  });

  it('rechaza una fecha que ya pasó, pero acepta "ahora"', async () => {
    const { sb, ejecutar } = agendar();
    await expect(ejecutar({ lead_id: 12, mensaje: 'Hola', fecha: '2026-12-18T16:00:00Z' })).rejects.toThrow(/ya pasó/);
    expect(sb.insertados).toEqual([]);
    await ejecutar({ lead_id: 12, mensaje: 'Hola', fecha: AHORA.toISOString() });
    expect(sb.insertados).toHaveLength(1);
  });
});
