// Dictado por voz del Asistente: lógica pura (sin red), compartida entre navegador y server.

// El audio viaja en el body del request: Vercel corta en 4.5 MB.
export const MAX_BYTES_AUDIO = 4 * 1024 * 1024;
// A 32 kbps, 10 minutos son ~2.4 MB: entra holgado.
export const MAX_SEGUNDOS_DICTADO = 10 * 60;
export const BITRATE_DICTADO = 32_000;

const EXTENSIONES: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/mp4': 'mp4',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
};

export function extensionAudio(mime: string): string | null {
  const base = (mime || '').split(';')[0].trim().toLowerCase();
  return EXTENSIONES[base] ?? null;
}

export function validarAudio(
  mime: string,
  tamano: number
): { ok: true; extension: string } | { ok: false; error: string } {
  const extension = extensionAudio(mime);
  if (!extension) return { ok: false, error: 'Formato de audio no soportado.' };
  if (!Number.isFinite(tamano) || tamano <= 0) return { ok: false, error: 'El audio está vacío.' };
  if (tamano > MAX_BYTES_AUDIO) return { ok: false, error: 'El audio es demasiado largo. Dictá en partes más cortas.' };
  return { ok: true, extension };
}

/** Agrega lo dictado al texto que ya hay en la caja, en una línea nueva */
export function unirDictado(actual: string, dictado: string): string {
  const nuevo = dictado.trim();
  if (!nuevo) return actual;
  const base = actual.replace(/\s+$/, '');
  return base ? `${base}\n${nuevo}` : nuevo;
}
