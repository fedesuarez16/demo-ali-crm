// Mensajes que alguien del equipo le pide al copiloto para un cliente ("mandale a Laura que ...").
// El copiloto NO los envía: la API de WhatsApp solo deja mandar texto libre dentro de las 24 h desde el
// último mensaje del cliente. Queda una tarea en /tareas ("Mensajes a enviar") y se devuelve el link
// wa.me con el texto precargado, para mandarlo desde el WhatsApp de quien lo pidió.

import { getSupabase } from '@/lib/calendario/config';
import { linkWhatsApp } from '@/lib/tareas/tareas';
import type { Herramienta } from './herramientas';

interface DepsMensaje {
  supabase: () => any;
  ahora?: () => Date;
}

const MAX_MENSAJE = 4000;
/** Margen para "mandalo ahora": la hora que calcula el modelo puede venir un poco atrasada */
const TOLERANCIA_PASADO_MS = 5 * 60_000;

export function crearHerramientaMensaje({ supabase, ahora = () => new Date() }: DepsMensaje): Herramienta {
  return {
    nombre: 'agendar_mensaje',
    descripcion:
      'Deja agendado un mensaje de WhatsApp para un cliente como tarea en /tareas y devuelve el link wa.me con el texto precargado. ' +
      'NO lo envía. Requiere lead_id de buscar_lead y `fecha` (ISO 8601): para cuándo hay que mandarlo. ' +
      'Si no te dijeron cuándo, preguntá antes de llamarla; no inventes la fecha.',
    input_schema: {
      type: 'object',
      properties: {
        lead_id: { type: 'integer' },
        mensaje: { type: 'string', description: 'El texto exacto a mandarle al cliente.' },
        fecha: { type: 'string', description: 'ISO 8601 con zona: cuándo hay que mandarlo. Si no lo dijeron, preguntá.' },
      },
      required: ['lead_id', 'mensaje', 'fecha'],
    },
    ejecutar: async (i) => {
      const mensaje = typeof i.mensaje === 'string' ? i.mensaje.trim().slice(0, MAX_MENSAJE) : '';
      if (!mensaje) throw new Error('Falta el mensaje');
      // Sin fecha quedaba vencida al minuto de crearla: que el copiloto pregunte
      if (i.fecha == null || String(i.fecha).trim() === '') {
        throw new Error('Falta la fecha: preguntale para cuándo hay que mandar el mensaje');
      }
      const vence = new Date(String(i.fecha));
      if (Number.isNaN(vence.getTime())) throw new Error(`fecha inválida: ${i.fecha}`);
      if (vence.getTime() < ahora().getTime() - TOLERANCIA_PASADO_MS) {
        throw new Error(`La fecha ya pasó (${i.fecha}): preguntale para cuándo hay que mandarlo`);
      }

      const sb = supabase();
      const { data: lead, error: errLead } = await sb
        .from('leads')
        .select('id, nombre, whatsapp_id')
        .eq('id', Number(i.lead_id))
        .maybeSingle();
      if (errLead) throw new Error(errLead.message);
      if (!lead) throw new Error(`No existe el lead ${i.lead_id}`);

      const { data: tarea, error } = await sb
        .from('tareas_mensaje')
        .insert({ lead_id: lead.id, mensaje, vence_at: vence.toISOString() })
        .select('id')
        .single();
      if (error) throw new Error(error.message);

      const telefono = String(lead.whatsapp_id ?? '').replace(/\D/g, '') || null;
      return {
        tarea_id: tarea.id,
        cliente: lead.nombre,
        telefono,
        whatsapp_link: linkWhatsApp(telefono, mensaje),
        vence: vence.toISOString(),
      };
    },
  };
}

export const HERRAMIENTA_MENSAJE = crearHerramientaMensaje({ supabase: getSupabase });
