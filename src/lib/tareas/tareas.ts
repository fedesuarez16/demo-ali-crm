// Tareas derivadas del CRM, sin tabla propia: una tarea sale de
//   1. un lead que está en una columna del kanban que implica una acción (llamada, visita, ...), o
//   2. un evento del calendario vinculado a un lead (tiene hora exacta y gana sobre la columna).
// El vencimiento de (1) se estima desde la última interacción + un plazo según el tipo.

import { canonicalEstado } from '@/app/services/columnService';

export type TipoTarea = 'llamada' | 'visita' | 'reunion' | 'contactar' | 'busqueda';

export const TIPOS_TAREA: { tipo: TipoTarea; label: string }[] = [
  { tipo: 'llamada', label: 'Llamadas' },
  { tipo: 'visita', label: 'Visitas' },
  { tipo: 'reunion', label: 'Reuniones' },
  { tipo: 'contactar', label: 'Clientes a contactar' },
  { tipo: 'busqueda', label: 'Búsquedas a revisar' },
];

/** Días desde la última interacción hasta que la tarea vence */
const PLAZO_DIAS: Record<TipoTarea, number> = {
  llamada: 0,
  visita: 1,
  reunion: 1,
  contactar: 3,
  busqueda: 7,
};
const PLAZO_CALIENTE_DIAS = 1;

const ZONA = 'America/Argentina/Buenos_Aires';
const DIA_MS = 86_400_000;

/** Columnas que significan "ya no hay nada que hacer" aunque contengan una palabra clave */
const SIN_TAREA = /trash|realizad|freno|resolvio|otro agente/;

export function tipoTareaDeColumna(columna: string | null | undefined): TipoTarea | null {
  const c = canonicalEstado(columna);
  if (!c || SIN_TAREA.test(c)) return null;
  if (c.includes('llamada')) return 'llamada';
  if (c.includes('visita')) return 'visita';
  if (/reunion|precactacion|captacion/.test(c)) return 'reunion';
  if (c.includes('busqueda')) return 'busqueda';
  if (/seguimiento|caliente|tibio|vender|referido|ofertaron/.test(c)) return 'contactar';
  return null;
}

export interface LeadTarea {
  id: string;
  nombre: string;
  telefono: string;
  estado: string;
  ultima_interaccion?: string;
  created_at?: string;
}

export interface EventoTarea {
  id: number;
  lead_id: number;
  titulo: string;
  inicio: string;
  tipo: TipoTarea;
  lead_nombre: string | null;
  lead_telefono: string | null;
}

export interface Tarea {
  key: string;
  leadId: string;
  nombre: string;
  telefono: string;
  tipo: TipoTarea;
  columna: string | null;
  titulo: string;
  vence: string; // ISO UTC
  conHora: boolean; // true = hora exacta del calendario; false = fecha estimada
  origen: 'columna' | 'calendario';
}

/** Los timestamps "without time zone" de Supabase llegan sin sufijo y están en UTC */
function parsearUtc(valor: string | undefined): Date | null {
  if (!valor) return null;
  const conZona = /[zZ]|[+-]\d{2}:?\d{2}$/.test(valor) ? valor : `${valor}Z`;
  const d = new Date(conZona);
  return Number.isNaN(d.getTime()) ? null : d;
}

function plazoDias(tipo: TipoTarea, columna: string): number {
  return canonicalEstado(columna) === 'caliente' ? PLAZO_CALIENTE_DIAS : PLAZO_DIAS[tipo];
}

export function construirTareas(leads: LeadTarea[], eventos: EventoTarea[], ahora: Date): Tarea[] {
  const tareas: Tarea[] = eventos.map((e) => ({
    key: `ev-${e.id}`,
    leadId: String(e.lead_id),
    nombre: e.lead_nombre || 'Sin nombre',
    telefono: e.lead_telefono || '',
    tipo: e.tipo,
    columna: null,
    titulo: e.titulo,
    vence: new Date(e.inicio).toISOString(),
    conHora: true,
    origen: 'calendario',
  }));
  const conEvento = new Set(tareas.map((t) => t.leadId));

  for (const l of leads) {
    const tipo = tipoTareaDeColumna(l.estado);
    if (!tipo || conEvento.has(String(l.id))) continue;
    const base = parsearUtc(l.ultima_interaccion) ?? parsearUtc(l.created_at) ?? ahora;
    tareas.push({
      key: `lead-${l.id}`,
      leadId: String(l.id),
      nombre: l.nombre || 'Sin nombre',
      telefono: l.telefono,
      tipo,
      columna: l.estado,
      titulo: l.estado,
      vence: new Date(base.getTime() + plazoDias(tipo, l.estado) * DIA_MS).toISOString(),
      conHora: false,
      origen: 'columna',
    });
  }
  return tareas.sort((a, b) => a.vence.localeCompare(b.vence));
}

const formatoDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' });

/** YYYY-MM-DD en hora de Buenos Aires */
export function diaLocal(fecha: Date | string): string {
  return formatoDia.format(typeof fecha === 'string' ? new Date(fecha) : fecha);
}

export interface TareasAgrupadas {
  vencidas: Tarea[];
  hoy: Tarea[];
  manana: Tarea[];
  proximas: Tarea[];
}

export function agruparTareas(tareas: Tarea[], ahora: Date): TareasAgrupadas {
  const hoy = diaLocal(ahora);
  const manana = diaLocal(new Date(ahora.getTime() + DIA_MS));
  const g: TareasAgrupadas = { vencidas: [], hoy: [], manana: [], proximas: [] };
  for (const t of [...tareas].sort((a, b) => a.vence.localeCompare(b.vence))) {
    const dia = diaLocal(t.vence);
    if (dia < hoy) g.vencidas.push(t);
    else if (dia === hoy) g.hoy.push(t);
    else if (dia === manana) g.manana.push(t);
    else g.proximas.push(t);
  }
  // Las vencidas más recientes primero: son las más recuperables
  g.vencidas.reverse();
  return g;
}
