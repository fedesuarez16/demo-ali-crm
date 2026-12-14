// Lógica pura para los resúmenes del copiloto: pasar mensajes y conversaciones de Chatwoot
// a una forma compacta que el modelo pueda leer y resumir.

const TZ = 'America/Argentina/Buenos_Aires';
const ultimos10 = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-10);

const partes = new Intl.DateTimeFormat('es-AR', {
  timeZone: TZ,
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function fechaLocal(unix: number): string {
  const p = Object.fromEntries(partes.formatToParts(new Date(unix * 1000)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`;
}

export interface LineaTranscripcion {
  de: 'Cliente' | 'Equipo';
  texto: string;
  fecha: string;
}

/** Mensajes de Chatwoot → líneas "quién / qué / cuándo", sin notas privadas ni actividad. */
export function transcribir(
  mensajes: any[],
  opciones: { max?: number; maxChars?: number; desde?: number } = {},
): LineaTranscripcion[] {
  const { max = 40, maxChars = 500, desde = 0 } = opciones;
  return [...mensajes]
    .filter((m) => !m.private && (m.message_type === 0 || m.message_type === 1) && (m.created_at ?? 0) >= desde)
    .sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0) || a.id - b.id)
    .map((m) => {
      let texto = String(m.content ?? '').trim();
      if (!texto && m.attachments?.length) texto = `[${m.attachments[0]?.file_type || 'adjunto'}]`;
      if (texto.length > maxChars) texto = `${texto.slice(0, maxChars)}…`;
      return { de: m.message_type === 0 ? 'Cliente' : 'Equipo', texto, fecha: fechaLocal(m.created_at ?? 0) } as LineaTranscripcion;
    })
    .filter((l) => l.texto)
    .slice(-max);
}

export interface ConversacionActiva {
  id: number;
  nombre: string;
  telefono: string;
  ultima_actividad: number;
}

/** Conversaciones con actividad desde `desde` (unix), una por contacto, de la más reciente a la más vieja. */
export function conversacionesActivas(
  conversaciones: any[],
  opciones: { desde: number; excluir?: string[] },
): ConversacionActiva[] {
  const excluir = new Set(opciones.excluir ?? []);
  const vistos = new Set<string>();
  return [...conversaciones]
    .filter((c) => (c.last_activity_at ?? 0) >= opciones.desde)
    .sort((a, b) => (b.last_activity_at ?? 0) - (a.last_activity_at ?? 0))
    .flatMap((c) => {
      const telefono = String(c.meta?.sender?.phone_number ?? '');
      const clave = ultimos10(telefono) || `id:${c.id}`;
      if (excluir.has(clave) || vistos.has(clave)) return [];
      vistos.add(clave);
      return [{ id: c.id, nombre: String(c.meta?.sender?.name ?? 'Sin nombre'), telefono, ultima_actividad: c.last_activity_at }];
    });
}
