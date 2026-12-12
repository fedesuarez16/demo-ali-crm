// Adjuntos del Asistente IA (fotos, PDF, Word, texto). Lógica pura: sin red ni Supabase,
// para poder testearla. La subida va directo del navegador a Storage con URL firmada
// (evita el límite de body de Vercel) y el server solo recibe la metadata.

export type TipoAdjunto = 'imagen' | 'pdf' | 'docx' | 'texto';

export type Adjunto = {
  path: string;
  nombre: string;
  mime: string;
  tamano: number;
  tipo: TipoAdjunto;
};

/** Adjunto ya descargado y listo para mandar al modelo */
export type AdjuntoResuelto = {
  tipo: TipoAdjunto;
  nombre: string;
  mime: string;
  base64?: string; // imagen / pdf
  texto?: string; // docx / texto
  error?: string; // no se pudo descargar o leer
};

export const BUCKET_ADJUNTOS = 'asistente-adjuntos';
export const MAX_ADJUNTOS = 10;
export const MAX_BYTES_ADJUNTO = 20 * 1024 * 1024; // 20 MB
// HEIC se acepta en el input porque el navegador lo convierte a JPEG antes de subir.
export const ACCEPT_ADJUNTOS =
  'image/jpeg,image/png,image/webp,image/gif,image/heic,.heic,application/pdf,.pdf,.docx,.txt,.md';

const IMAGENES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const PATH_RE = new RegExp(`^subidas/${UUID}/[^/\\\\]+$`, 'i');

export function clasificarAdjunto(mime: string, nombre: string): TipoAdjunto | null {
  const m = (mime || '').toLowerCase();
  const ext = (nombre.split('.').pop() || '').toLowerCase();
  if (IMAGENES.has(m)) return 'imagen';
  if (m === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (m === DOCX_MIME || ext === 'docx') return 'docx';
  if (m === 'text/plain' || m === 'text/markdown' || ext === 'txt' || ext === 'md') return 'texto';
  return null;
}

/** Solo paths del tipo subidas/<uuid>/<archivo>, que es lo que genera el server */
export function pathAdjuntoValido(path: string): boolean {
  return PATH_RE.test(path) && !path.includes('..');
}

type Resultado = { ok: true; adjuntos: Adjunto[] } | { ok: false; error: string };

export function normalizarAdjuntos(entrada: unknown): Resultado {
  if (entrada == null) return { ok: true, adjuntos: [] };
  if (!Array.isArray(entrada)) return { ok: false, error: 'Adjuntos inválidos.' };
  if (entrada.length > MAX_ADJUNTOS) {
    return { ok: false, error: `Máximo ${MAX_ADJUNTOS} archivos por mensaje.` };
  }

  const adjuntos: Adjunto[] = [];
  for (const raw of entrada) {
    const path = typeof raw?.path === 'string' ? raw.path : '';
    const nombre = typeof raw?.nombre === 'string' ? raw.nombre.trim() : '';
    const mime = typeof raw?.mime === 'string' ? raw.mime : '';
    const tamano = Number(raw?.tamano);

    if (!nombre || !pathAdjuntoValido(path)) return { ok: false, error: 'Adjunto inválido.' };
    const tipo = clasificarAdjunto(mime, nombre);
    if (!tipo) {
      return {
        ok: false,
        error: `«${nombre}»: formato no soportado. Usá fotos (JPG/PNG), PDF, Word (.docx) o texto.`,
      };
    }
    if (!Number.isFinite(tamano) || tamano <= 0 || tamano > MAX_BYTES_ADJUNTO) {
      return { ok: false, error: `«${nombre}» supera los ${MAX_BYTES_ADJUNTO / 1024 / 1024} MB.` };
    }
    adjuntos.push({ path, nombre, mime, tamano, tipo });
  }
  return { ok: true, adjuntos };
}

type Parte =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail: 'high' } }
  | { type: 'file'; file: { filename: string; file_data: string } };

const SIN_MENSAJE =
  '(El usuario adjuntó archivos sin mensaje. Resumí qué son y qué datos importantes contienen.)';

/** Contenido del mensaje de usuario para Chat Completions (texto + partes por adjunto) */
export function construirContenidoUsuario(texto: string, adjuntos: AdjuntoResuelto[]): string | Parte[] {
  if (adjuntos.length === 0) return texto;

  const partes: Parte[] = [{ type: 'text', text: texto.trim() || SIN_MENSAJE }];
  adjuntos.forEach((a, i) => {
    const n = i + 1;
    if (a.error) {
      partes.push({
        type: 'text',
        text: `Adjunto ${n}: «${a.nombre}» — no se pudo leer (${a.error}). Avisale al usuario.`,
      });
      return;
    }
    if (a.tipo === 'imagen' && a.base64) {
      partes.push({ type: 'text', text: `Adjunto ${n}: imagen «${a.nombre}»` });
      partes.push({
        type: 'image_url',
        image_url: { url: `data:${a.mime};base64,${a.base64}`, detail: 'high' },
      });
    } else if (a.tipo === 'pdf' && a.base64) {
      partes.push({ type: 'text', text: `Adjunto ${n}: PDF «${a.nombre}»` });
      partes.push({
        type: 'file',
        file: { filename: a.nombre, file_data: `data:application/pdf;base64,${a.base64}` },
      });
    } else {
      partes.push({
        type: 'text',
        text: `Adjunto ${n}: documento «${a.nombre}» (texto extraído)\n<<<\n${a.texto ?? ''}\n>>>`,
      });
    }
  });
  return partes;
}
