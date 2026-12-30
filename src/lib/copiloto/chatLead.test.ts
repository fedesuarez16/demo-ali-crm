import { describe, expect, it } from 'vitest';
import { crearHerramientaChatLead } from './chatLead';

/** Supabase de mentira: select/update de leads por id. */
function fakeSupabase(leads: any[]) {
  const updates: any[] = [];
  return {
    updates,
    from() {
      let id: unknown;
      let cambios: any = null;
      const q: any = {
        select: () => q,
        update: (c: any) => ((cambios = c), q),
        eq: (_c: string, v: unknown) => ((id = v), q),
        maybeSingle: () => q,
        then: (ok: (r: { data: any; error: null }) => unknown) => {
          const lead = leads.find((l) => l.id === id) ?? null;
          if (lead && cambios) {
            updates.push({ id, ...cambios });
            Object.assign(lead, cambios);
          }
          return Promise.resolve({ data: lead && { ...lead }, error: null }).then(ok);
        },
      };
      return q;
    },
  };
}

function armar(estado_chat: number | null = 1) {
  const sb = fakeSupabase([{ id: 12, nombre: 'Laura Díaz', whatsapp_id: '5492215735321', estado_chat }]);
  const h = crearHerramientaChatLead({ supabase: () => sb });
  return { sb, ejecutar: (i: Record<string, unknown>) => h.ejecutar(i) as Promise<any> };
}

describe('cambiar_estado_chat', () => {
  it('desactiva el chat tocando solo estado_chat', async () => {
    const { sb, ejecutar } = armar();
    const r = await ejecutar({ lead_id: 12, activo: false });
    expect(sb.updates).toEqual([{ id: 12, estado_chat: 0 }]);
    expect(r).toEqual({ lead_id: 12, cliente: 'Laura Díaz', telefono: '5492215735321', chat_activo: false, ya_estaba: false });
  });

  it('lo vuelve a activar', async () => {
    const { sb, ejecutar } = armar(0);
    expect(await ejecutar({ lead_id: 12, activo: true })).toMatchObject({ chat_activo: true, ya_estaba: false });
    expect(sb.updates).toEqual([{ id: 12, estado_chat: 1 }]);
  });

  it('si ya estaba así no escribe y lo avisa (null cuenta como activo)', async () => {
    const apagado = armar(0);
    expect(await apagado.ejecutar({ lead_id: 12, activo: false })).toMatchObject({ chat_activo: false, ya_estaba: true });
    expect(apagado.sb.updates).toEqual([]);
    const nulo = armar(null);
    expect(await nulo.ejecutar({ lead_id: 12, activo: true })).toMatchObject({ chat_activo: true, ya_estaba: true });
    expect(nulo.sb.updates).toEqual([]);
  });

  it('rechaza un lead inexistente o un `activo` que no sea booleano', async () => {
    const { sb, ejecutar } = armar();
    await expect(ejecutar({ lead_id: 99, activo: false })).rejects.toThrow(/lead/);
    await expect(ejecutar({ lead_id: 12 })).rejects.toThrow(/activo/);
    expect(sb.updates).toEqual([]);
  });
});
