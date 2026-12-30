// "Desactivale el chat a Laura": prende o apaga el bot para un lead, igual que el botón del CRM.
// leads.estado_chat es la fuente de verdad: n8n lo lee antes de responder y antes de mandar seguimientos.
// Se escribe directo (sin updateLead) para no recalificar el lead en el Kanban de rebote.

import { getSupabase } from '@/lib/calendario/config';
import type { Herramienta } from './herramientas';

export function crearHerramientaChatLead({ supabase }: { supabase: () => any }): Herramienta {
  return {
    nombre: 'cambiar_estado_chat',
    descripcion:
      'Desactiva (activo=false) o reactiva (activo=true) el chat de un lead: con el chat desactivado el bot no le responde ' +
      'ni le manda seguimientos automáticos. Requiere lead_id de buscar_lead. `ya_estaba` = true si no hubo nada que cambiar.',
    input_schema: {
      type: 'object',
      properties: {
        lead_id: { type: 'integer' },
        activo: { type: 'boolean', description: 'false para desactivar el chat, true para reactivarlo.' },
      },
      required: ['lead_id', 'activo'],
    },
    ejecutar: async (i) => {
      if (typeof i.activo !== 'boolean') throw new Error('Falta `activo` (true o false)');
      const sb = supabase();
      const id = Number(i.lead_id);
      const { data: lead, error } = await sb
        .from('leads')
        .select('id, nombre, whatsapp_id, estado_chat')
        .eq('id', id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      if (!lead) throw new Error(`No existe el lead ${i.lead_id}`);

      // Sin valor cuenta como activo, igual que en n8n (COALESCE(estado_chat, 1))
      const yaEstaba = (Number(lead.estado_chat ?? 1) !== 0) === i.activo;
      if (!yaEstaba) {
        const { data: guardado, error: errUpdate } = await sb
          .from('leads')
          .update({ estado_chat: i.activo ? 1 : 0 })
          .eq('id', id)
          .select('id')
          .maybeSingle();
        if (errUpdate) throw new Error(errUpdate.message);
        if (!guardado) throw new Error('No se pudo guardar el cambio en el lead');
      }
      return {
        lead_id: lead.id,
        cliente: lead.nombre,
        telefono: lead.whatsapp_id,
        chat_activo: i.activo,
        ya_estaba: yaEstaba,
      };
    },
  };
}

export const HERRAMIENTA_CHAT_LEAD = crearHerramientaChatLead({ supabase: getSupabase });
