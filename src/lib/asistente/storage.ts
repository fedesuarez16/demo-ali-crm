// Server-only: Storage de adjuntos del asistente con service role (el bucket no tiene
// policies para anon). Falla lazy: tira al primer uso si faltan las variables.

import { createClient } from '@supabase/supabase-js';
import mammoth from 'mammoth';
import { BUCKET_ADJUNTOS, type Adjunto, type AdjuntoResuelto } from './adjuntos';

const MAX_CHARS_TEXTO = 60_000;

let client: any = null;

function getSupabase(): any {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  client = createClient(url, key, { auth: { persistSession: false } });
  return client;
}

function nombreSeguro(nombre: string): string {
  const limpio = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (limpio || 'archivo').slice(-100);
}

/** URL firmada de subida para un archivo; el navegador sube directo a Storage */
export async function crearSubida(nombre: string) {
  const path = `subidas/${crypto.randomUUID()}/${nombreSeguro(nombre)}`;
  const { data, error } = await getSupabase().storage
    .from(BUCKET_ADJUNTOS)
    .createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message || 'No se pudo preparar la subida');
  return { path, token: data.token as string, signedUrl: data.signedUrl as string };
}

function recortar(texto: string): string {
  return texto.length > MAX_CHARS_TEXTO
    ? `${texto.slice(0, MAX_CHARS_TEXTO)}\n[… texto recortado: el documento es más largo]`
    : texto;
}

/** Descarga y prepara un adjunto para el modelo. Nunca tira: devuelve error en el resultado */
export async function resolverAdjunto(a: Adjunto): Promise<AdjuntoResuelto> {
  const base = { tipo: a.tipo, nombre: a.nombre, mime: a.mime };
  try {
    const { data, error } = await getSupabase().storage.from(BUCKET_ADJUNTOS).download(a.path);
    if (error || !data) return { ...base, error: 'archivo no disponible' };
    const buffer = Buffer.from(await (data as Blob).arrayBuffer());

    if (a.tipo === 'imagen' || a.tipo === 'pdf') return { ...base, base64: buffer.toString('base64') };
    if (a.tipo === 'docx') {
      const { value } = await mammoth.extractRawText({ buffer });
      return { ...base, texto: recortar(value.trim()) || '(documento vacío)' };
    }
    return { ...base, texto: recortar(buffer.toString('utf8')) };
  } catch (e) {
    console.warn('asistente resolverAdjunto:', a.path, e);
    return { ...base, error: 'no se pudo leer el archivo' };
  }
}
