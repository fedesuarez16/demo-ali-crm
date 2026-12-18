// Lógica pura del copiloto por WhatsApp: quién puede usarlo y cómo se arma el historial
// que viene de Chatwoot para el modelo.

// Debe coincidir con el IF "Es copiloto?" del workflow "Team ali - agente" en n8n.
const TELEFONOS_DEFAULT = ['1133370937', '2214770671', '2214770660'];

const ultimos10 = (valor: unknown) => String(valor ?? '').replace(/\D/g, '').slice(-10);

/** COPILOTO_TELEFONOS: lista separada por comas. Se compara por los últimos 10 dígitos. */
export function telefonosCopiloto(env: string | undefined): string[] {
  if (!env?.trim()) return TELEFONOS_DEFAULT;
  return env
    .split(',')
    .map(ultimos10)
    .filter((t) => t.length === 10);
}

export function esTelefonoCopiloto(telefono: unknown, lista: string[]): boolean {
  const tel = ultimos10(telefono);
  return tel.length === 10 && lista.includes(tel);
}

export interface MensajeChatwoot {
  id: number;
  message_type: number | string;
  content?: string | null;
  private?: boolean;
  attachments?: Array<{ file_type?: string; data_url?: string }> | null;
}

export interface MensajeModelo {
  role: 'user' | 'assistant';
  content: string;
}

const ROL: Record<string, MensajeModelo['role']> = { '0': 'user', incoming: 'user', '1': 'assistant', outgoing: 'assistant' };

/**
 * Historial de Chatwoot → mensajes alternados user/assistant, terminando en el mensaje actual.
 * Descarta notas privadas, actividad y el propio mensaje actual (que ya viene en el historial).
 */
export function armarMensajes(
  historial: MensajeChatwoot[],
  mensajeActual: string,
  idActual: number | null,
  maxMensajes = 20,
): MensajeModelo[] {
  const previos = [...historial]
    .sort((a, b) => a.id - b.id)
    .filter((m) => m.id !== idActual && !m.private && ROL[String(m.message_type)] && String(m.content ?? '').trim())
    .slice(-maxMensajes)
    .map((m) => ({ role: ROL[String(m.message_type)], content: String(m.content).trim() }));

  const out: MensajeModelo[] = [];
  for (const m of [...previos, { role: 'user' as const, content: mensajeActual.trim() }]) {
    if (!m.content) continue;
    const ultimo = out[out.length - 1];
    if (ultimo?.role === m.role) ultimo.content += `\n\n${m.content}`;
    else if (out.length > 0 || m.role === 'user') out.push({ ...m });
  }
  return out;
}
