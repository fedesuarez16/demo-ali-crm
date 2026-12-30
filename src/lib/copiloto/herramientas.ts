// Herramientas que el copiloto puede invocar. Cada una es { nombre, descripcion, input_schema, ejecutar }.
// Para sumar funciones de OTRO sistema, agregá una entrada más a HERRAMIENTAS (por ejemplo, una que haga
// fetch a la API del otro sistema): el agente no cambia.
//
// El copiloto actúa como el equipo (origen 'crm'): puede agendar cualquier tipo de evento y forzar turnos.

import { getSupabase } from '@/lib/calendario/config';
import {
  cancelarEvento,
  crearEvento,
  disponibilidad,
  eventosEnRango,
  listarTipos,
} from '@/lib/calendario/servicio';
import { resumenConversacion, resumenGeneral } from './resumenes';
import { HERRAMIENTA_CHAT_LEAD } from './chatLead';
import { HERRAMIENTA_MENSAJE } from './mensajes';
import { HERRAMIENTAS_RUEDA } from './rueda';

export interface Herramienta {
  nombre: string;
  descripcion: string;
  input_schema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  ejecutar: (input: Record<string, any>) => Promise<unknown>;
}

const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const entero = (v: unknown) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

export const HERRAMIENTAS: Herramienta[] = [
  {
    nombre: 'listar_tipos_evento',
    descripcion: 'Lista los tipos de evento del calendario (slug, nombre, duración). Usala si no sabés qué slug usar.',
    input_schema: { type: 'object', properties: {} },
    ejecutar: async () =>
      (await listarTipos(true)).map((t) => ({ slug: t.slug, nombre: t.nombre, duracion_min: t.duracion_min })),
  },
  {
    nombre: 'consultar_disponibilidad',
    descripcion:
      'Horarios libres reales en Google Calendar para un tipo de evento. Usala antes de agendar. Devuelve `sugeridos` y `slots` con `inicio` ISO y `texto` legible.',
    input_schema: {
      type: 'object',
      properties: {
        tipo: { type: 'string', description: 'Slug del tipo de evento, ej. "llamada" o "visita".' },
        fecha: { type: 'string', description: 'Opcional. Día puntual YYYY-MM-DD.' },
        dias: { type: 'integer', description: 'Opcional. Cuántos días mirar desde la fecha.' },
      },
      required: ['tipo'],
    },
    ejecutar: async (i) => {
      const fecha = texto(i.fecha);
      const r = await disponibilidad({
        tipo: String(i.tipo),
        desde: fecha,
        dias: entero(i.dias) ?? (fecha ? 1 : null),
        max: 20,
        origen: 'crm',
      });
      return { persona: r.persona, sugeridos: r.sugeridos, slots: r.slots, total: r.total, resumen: r.resumen };
    },
  },
  {
    nombre: 'buscar_lead',
    descripcion: 'Busca leads del CRM por nombre o teléfono. Devuelve id, nombre, teléfono, estado y propiedad de interés.',
    input_schema: {
      type: 'object',
      properties: { texto: { type: 'string', description: 'Nombre (o parte) o teléfono del lead.' } },
      required: ['texto'],
    },
    ejecutar: async (i) => {
      const q = String(i.texto ?? '').trim();
      const tel = q.replace(/\D/g, '');
      let query = getSupabase().from('leads').select('*').limit(10);
      query = tel.length >= 6 ? query.ilike('whatsapp_id', `%${tel.slice(-10)}%`) : query.ilike('nombre', `%${q}%`);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return (data ?? []).map((l: any) => ({
        id: l.id,
        nombre: l.nombre,
        telefono: l.whatsapp_id,
        estado: l.estado,
        propiedad_interes: l.propiedad_interes,
      }));
    },
  },
  {
    nombre: 'agendar_evento',
    descripcion:
      'Crea el evento en el Google Calendar del responsable del tipo. `inicio` debe salir de consultar_disponibilidad salvo que el usuario pida forzar un horario. Vinculalo a un lead con lead_id o telefono si el usuario lo menciona.',
    input_schema: {
      type: 'object',
      properties: {
        tipo: { type: 'string' },
        inicio: { type: 'string', description: 'ISO 8601, copiado de la disponibilidad.' },
        lead_id: { type: 'integer' },
        telefono: { type: 'string', description: 'Teléfono del cliente si no hay lead_id.' },
        nombre: { type: 'string', description: 'Nombre del cliente.' },
        titulo: { type: 'string' },
        notas: { type: 'string' },
        forzar: { type: 'boolean', description: 'true solo si el usuario pidió agendar aunque el horario no esté libre.' },
      },
      required: ['tipo', 'inicio'],
    },
    ejecutar: (i) =>
      crearEvento({
        tipo: String(i.tipo),
        inicio: String(i.inicio),
        leadId: entero(i.lead_id),
        whatsappId: texto(i.telefono),
        nombre: texto(i.nombre)?.slice(0, 120) ?? null,
        titulo: texto(i.titulo)?.slice(0, 200) ?? null,
        notas: texto(i.notas)?.slice(0, 2000) ?? null,
        forzar: i.forzar === true,
        origen: 'crm',
      }),
  },
  {
    nombre: 'ver_agenda',
    descripcion: 'Eventos de Google Calendar en un rango (máx. 62 días). Por defecto, los próximos 7 días.',
    input_schema: {
      type: 'object',
      properties: {
        desde: { type: 'string', description: 'ISO o YYYY-MM-DD. Default: ahora.' },
        hasta: { type: 'string', description: 'ISO o YYYY-MM-DD. Default: desde + 7 días.' },
      },
    },
    ejecutar: async (i) => {
      const desde = new Date(texto(i.desde) ?? Date.now());
      const hasta = texto(i.hasta) ? new Date(i.hasta) : new Date(desde.getTime() + 7 * 86_400_000);
      if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || hasta <= desde) {
        throw new Error('desde/hasta inválidos');
      }
      const r = await eventosEnRango({ desde, hasta: new Date(Math.min(hasta.getTime(), desde.getTime() + 62 * 86_400_000)) });
      return {
        eventos: r.eventos.map((e) => ({
          crm_evento_id: e.crm_evento_id,
          titulo: e.titulo,
          inicio: e.inicio,
          fin: e.fin,
          persona: e.persona_nombre,
          lead: e.lead_nombre,
        })),
        errores: r.errores,
      };
    },
  },
  {
    nombre: 'resumen_conversacion',
    descripcion:
      'Trae la conversación de WhatsApp de UN cliente (últimos mensajes con fecha y quién habló) más sus datos del CRM, para resumirla. Identificalo por lead_id, teléfono o nombre. Si devuelve `candidatos`, preguntá cuál.',
    input_schema: {
      type: 'object',
      properties: {
        lead_id: { type: 'integer' },
        telefono: { type: 'string' },
        nombre: { type: 'string', description: 'Nombre o parte del nombre del cliente.' },
        mensajes: { type: 'integer', description: 'Cuántos mensajes traer (5 a 100). Default 40.' },
      },
    },
    ejecutar: (i) => resumenConversacion(i),
  },
  {
    nombre: 'resumen_general',
    descripcion:
      'Trae las conversaciones con actividad reciente (las más recientes primero, con los últimos mensajes de cada una y el estado del lead) para hacer un resumen general del período.',
    input_schema: {
      type: 'object',
      properties: {
        horas: { type: 'integer', description: 'Período hacia atrás en horas (1 a 168). Default 24. "Hoy" = horas desde las 00:00.' },
        max_conversaciones: { type: 'integer', description: 'Máximo de conversaciones (1 a 25). Default 15.' },
      },
    },
    ejecutar: (i) => resumenGeneral(i),
  },
  {
    nombre: 'cancelar_evento',
    descripcion:
      'Cancela un evento creado desde el CRM (borra el evento de Google). Requiere crm_evento_id de ver_agenda. Pedí confirmación explícita antes de usarla.',
    input_schema: {
      type: 'object',
      properties: { crm_evento_id: { type: 'integer' } },
      required: ['crm_evento_id'],
    },
    ejecutar: async (i) => {
      const id = entero(i.crm_evento_id);
      if (!id) throw new Error('crm_evento_id inválido');
      await cancelarEvento(id);
      return { ok: true, cancelado: id };
    },
  },
  HERRAMIENTA_MENSAJE,
  HERRAMIENTA_CHAT_LEAD,
  ...HERRAMIENTAS_RUEDA,
];
