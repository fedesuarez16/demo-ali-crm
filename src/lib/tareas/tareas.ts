// Tareas derivadas del CRM: una tarea sale de
//   1. un lead en una de las columnas de COLUMNAS_CON_TAREA (llamada, búsqueda, visita, seguimientos), o
//   2. un evento del calendario vinculado a un lead (tiene hora exacta y gana sobre la columna), o
//   3. un recontacto que el bot detectó en el chat ("vuelvo de vacaciones el 15"): tabla
//      tareas_recontacto, "tareas Miranda". Mientras está pendiente reemplaza a la de la columna.
//   4. un mensaje que alguien del equipo le pidió al copiloto de WhatsApp para un cliente
//      (tabla tareas_mensaje). No se envía solo: la tarea trae el link wa.me con el texto precargado.
// El vencimiento de (1) se estima desde la última interacción + un plazo (7 días por defecto).
// Lo que hace la persona sobre la tarea (realizarla, posponerla, cambiarle el plazo o la fecha)
// se guarda en `tareas_seguimiento` y se superpone a lo derivado.

import { canonicalEstado } from '@/app/services/columnService';

export type TipoTarea = 'llamada' | 'visita' | 'reunion' | 'contactar' | 'busqueda' | 'recontacto' | 'mensaje';

export const TIPOS_TAREA: { tipo: TipoTarea; label: string }[] = [
  { tipo: 'llamada', label: 'Llamadas' },
  { tipo: 'visita', label: 'Visitas' },
  { tipo: 'reunion', label: 'Reuniones' },
  { tipo: 'contactar', label: 'Clientes a contactar' },
  { tipo: 'busqueda', label: 'Búsquedas a revisar' },
  { tipo: 'recontacto', label: 'Miranda' },
  { tipo: 'mensaje', label: 'Mensajes a enviar' },
];

/** Plazo por defecto entre la última interacción (o el último "posponer") y el vencimiento */
export const PLAZO_DEFAULT_DIAS = 7;
export const PLAZO_MAX_DIAS = 365;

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

/**
 * Las únicas columnas del kanban que generan tarea (las pidió el equipo). Claves canónicas,
 * no los labels: "seguimiento importante ali" se muestra como "Seguimiento Andrés",
 * "seguimiento nanu" como "Seguimiento Nahír" y "seguimiento de magui" como "Seguimiento Magali".
 */
const COLUMNAS_CON_TAREA: Record<string, TipoTarea> = {
  llamada: 'llamada',
  'llamadas ali': 'llamada', // Llamadas Andrés
  'llamadas nanu': 'llamada', // Llamadas Nahír
  'llamo andres - (sin respuesta)': 'llamada',
  busqueda: 'busqueda',
  visita: 'visita',
  'seguimiento importante ali': 'contactar',
  'seguimiento nanu': 'contactar',
  'seguimiento de magui': 'contactar',
};

export function tipoTareaDeLead(columna: string | null | undefined): TipoTarea | null {
  return COLUMNAS_CON_TAREA[canonicalEstado(columna)] ?? null;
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

/** Fila de `tareas_recontacto` (solo las activas) con el lead */
export interface RecontactoTarea {
  id: number;
  lead_id: number;
  fecha: string; // YYYY-MM-DD, día en Buenos Aires
  motivo: string;
  cita: string | null;
  fecha_aproximada: boolean;
  lead_nombre: string | null;
  lead_telefono: string | null;
}

/** Fila de `tareas_mensaje` con el lead: un mensaje pedido al copiloto para mandarle al cliente */
export interface MensajeTarea {
  id: number;
  lead_id: number;
  mensaje: string;
  vence_at: string; // ISO UTC: cuándo hay que mandarlo
  lead_nombre: string | null;
  lead_telefono: string | null;
}

/** Link de WhatsApp con el texto precargado (se manda desde el WhatsApp de quien lo abre), o null sin teléfono */
export function linkWhatsApp(telefono: string | null | undefined, texto: string): string | null {
  const digitos = (telefono ?? '').replace(/\D/g, '');
  return digitos ? `https://wa.me/${digitos}?text=${encodeURIComponent(texto)}` : null;
}

export type EstadoTarea = 'pendiente' | 'realizada';

/** Fila de `tareas_seguimiento`: lo que la persona decidió sobre una tarea */
export interface SeguimientoTarea {
  tarea_key: string; // lead-<id>, ev-<id>, mi-<id> o msg-<id>
  columna: string | null; // columna del lead al guardarlo; si el lead se mueve, es otra tarea
  estado: EstadoTarea;
  plazo_dias: number;
  vence_at: string | null; // ISO UTC; null = calculado desde la última interacción
  vence_con_hora: boolean;
  realizada_at: string | null;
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
  conHora: boolean; // true = hora exacta (calendario o fijada a mano); false = solo cuenta el día
  origen: 'columna' | 'calendario' | 'miranda' | 'copiloto';
  motivo?: string; // recontacto: qué dijo el cliente, para el asesor
  cita?: string | null; // recontacto: frase textual del cliente
  fechaAproximada?: boolean; // recontacto: la fecha la estimó el bot ("más adelante", "en octubre")
  mensaje?: string; // mensaje del copiloto: el texto a mandarle al cliente
  estado: EstadoTarea;
  plazoDias: number;
  realizadaAt: string | null;
}

/** Los timestamps "without time zone" de Supabase llegan sin sufijo y están en UTC */
function parsearUtc(valor: string | undefined | null): Date | null {
  if (!valor) return null;
  const conZona = /[zZ]|[+-]\d{2}:?\d{2}$/.test(valor) ? valor : `${valor}Z`;
  const d = new Date(conZona);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function construirTareas(
  leads: LeadTarea[],
  eventos: EventoTarea[],
  ahora: Date,
  seguimientos: SeguimientoTarea[] = [],
  recontactos: RecontactoTarea[] = [],
  mensajes: MensajeTarea[] = [],
): Tarea[] {
  const porKey = new Map(seguimientos.map((s) => [s.tarea_key, s]));

  const miranda: Tarea[] = recontactos.map((r) => {
    const key = `mi-${r.id}`;
    const s = porKey.get(key);
    const venceGuardado = parsearUtc(s?.vence_at);
    return {
      key,
      leadId: String(r.lead_id),
      nombre: r.lead_nombre || 'Sin nombre',
      telefono: r.lead_telefono || '',
      tipo: 'recontacto',
      columna: null,
      titulo: r.motivo,
      // 09:00 de Buenos Aires del día que dijo el cliente
      vence: (venceGuardado ?? new Date(`${r.fecha}T12:00:00.000Z`)).toISOString(),
      conHora: venceGuardado ? Boolean(s?.vence_con_hora) : false,
      origen: 'miranda',
      estado: s?.estado ?? 'pendiente',
      plazoDias: s?.plazo_dias ?? PLAZO_DEFAULT_DIAS,
      realizadaAt: s?.realizada_at ?? null,
      motivo: r.motivo,
      cita: r.cita,
      fechaAproximada: r.fecha_aproximada,
    };
  });
  // El cliente pidió que lo contacten en otra fecha: la tarea de su columna no aplica hasta entonces
  const conRecontacto = new Set(miranda.filter((t) => t.estado === 'pendiente').map((t) => t.leadId));

  const tareas: Tarea[] = eventos.map((e) => {
    const key = `ev-${e.id}`;
    const s = porKey.get(key);
    return {
      key,
      leadId: String(e.lead_id),
      nombre: e.lead_nombre || 'Sin nombre',
      telefono: e.lead_telefono || '',
      tipo: e.tipo,
      columna: null,
      titulo: e.titulo,
      vence: new Date(e.inicio).toISOString(), // la hora la manda el calendario
      conHora: true,
      origen: 'calendario',
      estado: s?.estado ?? 'pendiente',
      plazoDias: s?.plazo_dias ?? PLAZO_DEFAULT_DIAS,
      realizadaAt: s?.realizada_at ?? null,
    };
  });
  const conEvento = new Set(tareas.map((t) => t.leadId));

  // Los mensajes no reemplazan a nada: son un pendiente más del lead
  const delCopiloto: Tarea[] = mensajes.map((m) => {
    const key = `msg-${m.id}`;
    const s = porKey.get(key);
    const venceGuardado = parsearUtc(s?.vence_at);
    return {
      key,
      leadId: String(m.lead_id),
      nombre: m.lead_nombre || 'Sin nombre',
      telefono: m.lead_telefono || '',
      tipo: 'mensaje',
      columna: null,
      titulo: m.mensaje,
      vence: (venceGuardado ?? parsearUtc(m.vence_at) ?? ahora).toISOString(),
      conHora: true,
      origen: 'copiloto',
      estado: s?.estado ?? 'pendiente',
      plazoDias: s?.plazo_dias ?? PLAZO_DEFAULT_DIAS,
      realizadaAt: s?.realizada_at ?? null,
      mensaje: m.mensaje,
    };
  });

  for (const l of leads) {
    const tipo = tipoTareaDeLead(l.estado);
    if (!tipo || conEvento.has(String(l.id)) || conRecontacto.has(String(l.id))) continue;
    const key = `lead-${l.id}`;
    const guardado = porKey.get(key);
    // Si el lead cambió de columna desde que se guardó, es otra tarea: arranca de cero
    const s = guardado && canonicalEstado(guardado.columna) === canonicalEstado(l.estado) ? guardado : undefined;
    const plazoDias = s?.plazo_dias ?? PLAZO_DEFAULT_DIAS;
    const base = parsearUtc(l.ultima_interaccion) ?? parsearUtc(l.created_at) ?? ahora;
    const venceGuardado = parsearUtc(s?.vence_at);
    tareas.push({
      key,
      leadId: String(l.id),
      nombre: l.nombre || 'Sin nombre',
      telefono: l.telefono,
      tipo,
      columna: l.estado,
      titulo: l.estado,
      vence: (venceGuardado ?? new Date(base.getTime() + plazoDias * DIA_MS)).toISOString(),
      conHora: venceGuardado ? Boolean(s?.vence_con_hora) : false,
      origen: 'columna',
      estado: s?.estado ?? 'pendiente',
      plazoDias,
      realizadaAt: s?.realizada_at ?? null,
    });
  }
  return [...tareas, ...miranda, ...delCopiloto].sort((a, b) => a.vence.localeCompare(b.vence));
}

const formatoDia = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' });

/** YYYY-MM-DD en hora de Buenos Aires */
export function diaLocal(fecha: Date | string): string {
  return formatoDia.format(typeof fecha === 'string' ? new Date(fecha) : fecha);
}

export type Solapa = 'pendientes' | 'vencidas' | 'realizadas';
export type TareasAgrupadas = Record<Solapa, Tarea[]>;

/** Con hora exacta vence al pasar la hora; sin hora, recién cuando termina el día */
export function estaVencida(t: Tarea, ahora: Date): boolean {
  return t.conHora ? t.vence < ahora.toISOString() : diaLocal(t.vence) < diaLocal(ahora);
}

export function solapaDeTarea(t: Tarea, ahora: Date): Solapa {
  if (t.estado === 'realizada') return 'realizadas';
  return estaVencida(t, ahora) ? 'vencidas' : 'pendientes';
}

export function agruparTareas(tareas: Tarea[], ahora: Date): TareasAgrupadas {
  const g: TareasAgrupadas = { pendientes: [], vencidas: [], realizadas: [] };
  for (const t of [...tareas].sort((a, b) => a.vence.localeCompare(b.vence))) g[solapaDeTarea(t, ahora)].push(t);
  // Las vencidas más recientes primero: son las más recuperables
  g.vencidas.reverse();
  g.realizadas.sort((a, b) => (b.realizadaAt ?? '').localeCompare(a.realizadaAt ?? ''));
  return g;
}

export type IdSeccion = 'atrasadas' | 'hoy' | 'manana' | 'semana' | 'despues';
export interface Seccion {
  id: IdSeccion;
  label: string;
  tareas: Tarea[];
}

const SECCIONES: { id: IdSeccion; label: string }[] = [
  { id: 'atrasadas', label: 'Atrasadas' },
  { id: 'hoy', label: 'Hoy' },
  { id: 'manana', label: 'Mañana' },
  { id: 'semana', label: 'Próximos 7 días' },
  { id: 'despues', label: 'Más adelante' },
];

function diasHasta(fecha: string, ahora: Date): number {
  return Math.round((Date.parse(diaLocal(fecha)) - Date.parse(diaLocal(ahora))) / DIA_MS);
}

/** Lo que falta hacer, en el orden en que conviene hacerlo. Sin realizadas ni secciones vacías. */
export function seccionesPorHacer(tareas: Tarea[], ahora: Date): Seccion[] {
  const { vencidas, pendientes } = agruparTareas(tareas, ahora);
  const porId: Record<IdSeccion, Tarea[]> = { atrasadas: vencidas, hoy: [], manana: [], semana: [], despues: [] };
  for (const t of pendientes) {
    const d = diasHasta(t.vence, ahora);
    porId[d <= 0 ? 'hoy' : d === 1 ? 'manana' : d < 7 ? 'semana' : 'despues'].push(t);
  }
  return SECCIONES.map((s) => ({ ...s, tareas: porId[s.id] })).filter((s) => s.tareas.length > 0);
}

export type AccionTarea =
  | { accion: 'posponer' }
  | { accion: 'realizada' }
  | { accion: 'pendiente' }
  | { accion: 'plazo'; dias: number }
  | { accion: 'vence'; vence: string };

export function plazoValido(dias: unknown): dias is number {
  return Number.isInteger(dias) && (dias as number) >= 1 && (dias as number) <= PLAZO_MAX_DIAS;
}

/** Devuelve la fila de `tareas_seguimiento` que resulta de aplicar la acción */
export function aplicarAccion(t: Tarea, a: AccionTarea, ahora: Date): SeguimientoTarea {
  const actual: SeguimientoTarea = {
    tarea_key: t.key,
    columna: t.columna,
    estado: t.estado,
    plazo_dias: t.plazoDias,
    vence_at: t.vence,
    vence_con_hora: t.origen !== 'calendario' && t.conHora,
    realizada_at: t.realizadaAt,
  };
  const enDias = (dias: number) => new Date(ahora.getTime() + dias * DIA_MS).toISOString();
  switch (a.accion) {
    case 'posponer':
      return { ...actual, estado: 'pendiente', realizada_at: null, vence_at: enDias(t.plazoDias), vence_con_hora: false };
    case 'realizada':
      return { ...actual, estado: 'realizada', realizada_at: ahora.toISOString() };
    case 'pendiente':
      return { ...actual, estado: 'pendiente', realizada_at: null, vence_at: enDias(t.plazoDias), vence_con_hora: false };
    case 'plazo':
      if (!plazoValido(a.dias)) throw new Error(`Plazo inválido: ${a.dias}`);
      return { ...actual, plazo_dias: a.dias, vence_at: enDias(a.dias), vence_con_hora: false };
    case 'vence': {
      const d = parsearUtc(a.vence);
      if (!d) throw new Error(`Fecha inválida: ${a.vence}`);
      return { ...actual, vence_at: d.toISOString(), vence_con_hora: true };
    }
  }
}
