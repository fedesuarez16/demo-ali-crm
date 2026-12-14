// Herramientas de resumen del copiloto: traen las conversaciones de Chatwoot (y los datos del lead)
// en forma compacta; el modelo es quien redacta el resumen.

import { getSupabase } from '@/lib/calendario/config';
import { findConversationId, getChatwoot, type ChatwootClient } from '@/lib/chatwootServer';
import { telefonosCopiloto } from './conversacion';
import { conversacionesActivas, transcribir } from './transcripcion';

const ultimos10 = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-10);

function chatwoot(): ChatwootClient {
  const cw = getChatwoot();
  if (!cw) throw new Error('Chatwoot no está configurado en el CRM');
  return cw;
}

async function getJson(cw: ChatwootClient, path: string) {
  const res = await fetch(`${cw.base}${path}`, { headers: cw.headers, cache: 'no-store' });
  if (!res.ok) throw new Error(`Chatwoot respondió ${res.status} en ${path.split('?')[0]}`);
  return res.json();
}

/** Mensajes de una conversación, paginando hacia atrás (Chatwoot devuelve 20 por pedido). */
async function mensajesDe(cw: ChatwootClient, conversationId: number, paginas: number) {
  const todos: any[] = [];
  let before: number | null = null;
  for (let i = 0; i < paginas; i++) {
    const data = await getJson(cw, `/conversations/${conversationId}/messages${before ? `?before=${before}` : ''}`);
    const page: any[] = data.payload || [];
    if (page.length === 0) break;
    todos.push(...page);
    before = Math.min(...page.map((m) => m.id));
  }
  return todos;
}

const CAMPOS_LEAD = (l: any) => ({
  id: l.id,
  nombre: l.nombre,
  telefono: l.whatsapp_id,
  estado: l.estado,
  propiedad_interes: l.propiedad_interes,
  presupuesto: l.presupuesto ?? null,
  zona: l.zona ?? null,
  forma_pago: l.forma_pago ?? null,
  resumen_guardado: l.resumen_conversacion ?? null,
});

async function leadsPorTelefono(telefonos: string[]) {
  const tels = [...new Set(telefonos.map(ultimos10).filter((t) => t.length === 10))];
  if (tels.length === 0) return new Map<string, any>();
  const { data } = await getSupabase()
    .from('leads')
    .select('*')
    .or(tels.map((t) => `whatsapp_id.ilike.%${t}%`).join(','))
    .limit(200);
  return new Map<string, any>((data ?? []).map((l: any) => [ultimos10(l.whatsapp_id), l]));
}

export async function resumenConversacion(i: { lead_id?: unknown; telefono?: unknown; nombre?: unknown; mensajes?: unknown }) {
  const sb = getSupabase();
  let telefono = typeof i.telefono === 'string' ? i.telefono : '';
  let lead: any = null;

  if (Number(i.lead_id) > 0) {
    const { data } = await sb.from('leads').select('*').eq('id', Number(i.lead_id)).maybeSingle();
    if (!data) return { error: `No existe el lead ${i.lead_id}` };
    lead = data;
    telefono = data.whatsapp_id ?? '';
  } else if (!ultimos10(telefono) && typeof i.nombre === 'string' && i.nombre.trim()) {
    const { data } = await sb.from('leads').select('*').ilike('nombre', `%${i.nombre.trim()}%`).limit(10);
    if (!data?.length) return { error: `No encontré leads con el nombre "${i.nombre}". Pedí el teléfono.` };
    if (data.length > 1) {
      return { varios: 'Hay varios leads con ese nombre: preguntá cuál.', candidatos: data.map(CAMPOS_LEAD) };
    }
    lead = data[0];
    telefono = lead.whatsapp_id ?? '';
  }
  if (!ultimos10(telefono)) return { error: 'Necesito lead_id, teléfono o nombre del cliente.' };

  lead ??= (await leadsPorTelefono([telefono])).get(ultimos10(telefono)) ?? null;
  const cw = chatwoot();
  const conversationId = await findConversationId(cw, ultimos10(telefono));
  if (!conversationId) return { lead: lead && CAMPOS_LEAD(lead), error: 'No encontré conversación de WhatsApp para ese número.' };

  const max = Math.min(Math.max(Number(i.mensajes) || 40, 5), 100);
  const mensajes = transcribir(await mensajesDe(cw, conversationId, Math.ceil(max / 20) + 1), { max });
  return { lead: lead && CAMPOS_LEAD(lead), conversation_id: conversationId, total_mensajes: mensajes.length, mensajes };
}

export async function resumenGeneral(i: { horas?: unknown; max_conversaciones?: unknown }) {
  const horas = Math.min(Math.max(Number(i.horas) || 24, 1), 168);
  const maxConv = Math.min(Math.max(Number(i.max_conversaciones) || 15, 1), 25);
  const desde = Math.floor(Date.now() / 1000) - horas * 3600;
  const cw = chatwoot();

  // Conversaciones ordenadas por última actividad: se pagina hasta pasar la fecha de corte.
  const crudas: any[] = [];
  for (let page = 1; page <= 8; page++) {
    const data = await getJson(cw, `/conversations?status=all&sort_by=last_activity_at_desc&page=${page}`);
    const payload: any[] = data?.data?.payload || [];
    crudas.push(...payload);
    if (payload.length === 0 || Math.min(...payload.map((c) => c.last_activity_at ?? 0)) < desde) break;
  }

  const activas = conversacionesActivas(crudas, { desde, excluir: telefonosCopiloto(process.env.COPILOTO_TELEFONOS) });
  const elegidas = activas.slice(0, maxConv);
  const leads = await leadsPorTelefono(elegidas.map((c) => c.telefono));

  const conversaciones = await Promise.all(
    elegidas.map(async (c) => {
      const lead = leads.get(ultimos10(c.telefono));
      let mensajes: ReturnType<typeof transcribir> = [];
      try {
        mensajes = transcribir(await mensajesDe(cw, c.id, 1), { max: 10, maxChars: 300 });
      } catch {
        /* una conversación que falla no corta el resumen */
      }
      return {
        nombre: lead?.nombre || c.nombre,
        telefono: c.telefono,
        lead_id: lead?.id ?? null,
        estado: lead?.estado ?? null,
        propiedad_interes: lead?.propiedad_interes ?? null,
        mensajes,
      };
    }),
  );

  return {
    periodo: `últimas ${horas} h`,
    conversaciones_con_actividad: activas.length,
    mostradas: conversaciones.length,
    conversaciones,
  };
}
