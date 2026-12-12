// Helpers de navegador del Asistente: achicar fotos antes de subir, subir a Storage con URL
// firmada y descargar una respuesta como Word.

import { supabase } from '@/lib/supabase';
import { BUCKET_ADJUNTOS, MAX_BYTES_ADJUNTO, clasificarAdjunto, type Adjunto } from '@/lib/asistente/adjuntos';

const LADO_MAX = 2400; // suficiente para leer nomenclaturas en una foto de escritura
const CALIDAD_JPEG = 0.85;

/** Convierte HEIC y achica fotos grandes a JPEG. Lo demás pasa sin tocar. */
export async function prepararArchivo(file: File): Promise<File> {
  const esHeic = /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  const esImagen = file.type.startsWith('image/') && file.type !== 'image/gif';
  if (!esHeic && (!esImagen || file.size < 1.5 * 1024 * 1024)) return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    if (esHeic) throw new Error(`«${file.name}»: este navegador no puede abrir HEIC. Sacá la foto en JPG o exportala.`);
    return file;
  }
  const escala = Math.min(1, LADO_MAX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * escala);
  canvas.height = Math.round(bitmap.height * escala);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', CALIDAD_JPEG));
  if (!blob) return file;
  const nombre = file.name.replace(/\.[^.]+$/, '') + '.jpg';
  return new File([blob], nombre, { type: 'image/jpeg' });
}

/** Sube los archivos directo a Storage y devuelve la metadata para /api/ai-chat */
export async function subirAdjuntos(files: File[]): Promise<Adjunto[]> {
  for (const f of files) {
    if (!clasificarAdjunto(f.type, f.name)) {
      throw new Error(`«${f.name}»: formato no soportado. Usá fotos (JPG/PNG), PDF, Word (.docx) o texto.`);
    }
    if (f.size > MAX_BYTES_ADJUNTO) throw new Error(`«${f.name}» supera los 20 MB.`);
  }

  const res = await fetch('/api/ai-chat/adjuntos', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ archivos: files.map((f) => ({ nombre: f.name, mime: f.type, tamano: f.size })) }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'No se pudo preparar la subida');

  const subidas: Array<{ path: string; token: string }> = data.subidas;
  await Promise.all(
    files.map(async (f, i) => {
      const { error } = await supabase.storage
        .from(BUCKET_ADJUNTOS)
        .uploadToSignedUrl(subidas[i].path, subidas[i].token, f, { contentType: f.type || undefined });
      if (error) throw new Error(`No se pudo subir «${f.name}»: ${error.message}`);
    })
  );

  return files.map((f, i) => ({
    path: subidas[i].path,
    nombre: f.name,
    mime: f.type,
    tamano: f.size,
    tipo: clasificarAdjunto(f.type, f.name)!,
  }));
}

/** Texto con negritas **así** → runs de docx */
async function runs(linea: string) {
  const { TextRun } = await import('docx');
  return linea
    .split(/(\*\*[^*]+\*\*)/g)
    .filter(Boolean)
    .map((t) =>
      t.startsWith('**') && t.endsWith('**')
        ? new TextRun({ text: t.slice(2, -2), bold: true })
        : new TextRun({ text: t.replace(/\*([^*]+)\*/g, '$1') })
    );
}

/** Descarga una respuesta del asistente como .docx (títulos, listas y negritas) */
export async function descargarComoWord(texto: string, nombreBase = 'documento') {
  const { Document, Packer, Paragraph, HeadingLevel } = await import('docx');
  const parrafos = [];
  for (const cruda of texto.replace(/\r/g, '').split('\n')) {
    const linea = cruda.trimEnd();
    const titulo = linea.match(/^(#{1,4})\s+(.*)$/);
    const vineta = linea.match(/^\s*[-*•]\s+(.*)$/);
    if (/^```/.test(linea) || /^-{3,}$/.test(linea)) continue;
    if (titulo) {
      const nivel = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4];
      parrafos.push(new Paragraph({ heading: nivel[titulo[1].length - 1], children: await runs(titulo[2]) }));
    } else if (vineta) {
      parrafos.push(new Paragraph({ bullet: { level: 0 }, children: await runs(vineta[1]) }));
    } else {
      parrafos.push(new Paragraph({ children: await runs(linea), spacing: { after: 120 } }));
    }
  }

  const doc = new Document({
    styles: { default: { document: { run: { font: 'Times New Roman', size: 24 } } } },
    sections: [{ children: parrafos }],
  });
  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${nombreBase.replace(/[^\p{L}\p{N} _-]+/gu, '').trim().slice(0, 60) || 'documento'}.docx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
