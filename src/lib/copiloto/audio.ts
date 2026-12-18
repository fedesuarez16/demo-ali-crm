// Audios de WhatsApp al copiloto: n8n manda `mensaje` vacío cuando llega una nota de voz.
// El audio se busca en el historial de Chatwoot (adjunto file_type 'audio') y se transcribe con OpenAI.

import OpenAI, { toFile } from 'openai';

const ENTRANTE = new Set(['0', 'incoming']);
// Límite de la API de transcripción de OpenAI
const MAX_BYTES = 25 * 1024 * 1024;

const PROMPT_VOCABULARIO =
  'Nota de voz de un asesor inmobiliario argentino (La Plata, City Bell) a su asistente: ' +
  'pedidos de agendar visitas y llamadas, mandar mensajes a clientes, búsquedas, ACM, tasación, ' +
  'ficha, selección, Rueda de Negocios, dólares, ambientes, dormitorios, metros cuadrados.';

interface MensajeConAdjuntos {
  id: number;
  message_type: number | string;
  attachments?: Array<{ file_type?: string; data_url?: string }> | null;
}

const urlAudio = (m: MensajeConAdjuntos) => m.attachments?.find((a) => a?.file_type === 'audio' && a.data_url)?.data_url ?? null;

/** URL del audio del mensaje actual (o, sin id, del último mensaje entrante con audio). */
export function audioDelMensaje(historial: MensajeConAdjuntos[], idActual: number | null): string | null {
  const entrantes = historial.filter((m) => ENTRANTE.has(String(m.message_type)));
  if (idActual) {
    const actual = entrantes.find((m) => m.id === idActual);
    return actual ? urlAudio(actual) : null;
  }
  const conAudio = entrantes.filter(urlAudio).sort((a, b) => b.id - a.id);
  return conAudio.length ? urlAudio(conAudio[0]) : null;
}

/** Descarga el audio de Chatwoot y lo transcribe. Devuelve el texto (puede ser ''). */
export async function transcribirAudio(url: string): Promise<string> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('Falta OPENAI_API_KEY');
  const res = await fetch(url);
  if (!res.ok) throw new Error(`No se pudo bajar el audio (${res.status})`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0) throw new Error('El audio está vacío');
  if (bytes.length > MAX_BYTES) throw new Error('El audio es demasiado largo');
  const tipo = (res.headers.get('content-type') || 'audio/ogg').split(';')[0];
  const extension = tipo.includes('mpeg') ? 'mp3' : tipo.includes('mp4') || tipo.includes('m4a') ? 'm4a' : 'ogg';
  const archivo = await toFile(bytes, `nota.${extension}`, { type: tipo });
  const r = await new OpenAI({ apiKey: key }).audio.transcriptions.create({
    file: archivo,
    model: process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-4o-transcribe',
    language: 'es',
    prompt: PROMPT_VOCABULARIO,
  });
  return (r.text || '').trim();
}
