import { NextRequest, NextResponse } from 'next/server';
import { requireCrmSession } from '@/lib/requireCrmSession';
import { MAX_ADJUNTOS, MAX_BYTES_ADJUNTO, clasificarAdjunto } from '@/lib/asistente/adjuntos';
import { crearSubida } from '@/lib/asistente/storage';

/**
 * POST: prepara URLs firmadas para subir adjuntos directo a Storage.
 * Body: { archivos: [{ nombre, mime, tamano }] } → { subidas: [{ path, token, signedUrl }] }
 */
export async function POST(request: NextRequest) {
  const noAutorizado = await requireCrmSession(request);
  if (noAutorizado) return noAutorizado;

  let body: { archivos?: Array<{ nombre?: string; mime?: string; tamano?: number }> };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  const archivos = Array.isArray(body.archivos) ? body.archivos : [];
  if (archivos.length === 0 || archivos.length > MAX_ADJUNTOS) {
    return NextResponse.json({ error: `Entre 1 y ${MAX_ADJUNTOS} archivos.` }, { status: 400 });
  }

  for (const a of archivos) {
    const nombre = String(a.nombre ?? '');
    if (!clasificarAdjunto(String(a.mime ?? ''), nombre)) {
      return NextResponse.json(
        { error: `«${nombre}»: formato no soportado. Usá fotos (JPG/PNG), PDF, Word (.docx) o texto.` },
        { status: 400 }
      );
    }
    const tamano = Number(a.tamano);
    if (!Number.isFinite(tamano) || tamano <= 0 || tamano > MAX_BYTES_ADJUNTO) {
      return NextResponse.json(
        { error: `«${nombre}» supera los ${MAX_BYTES_ADJUNTO / 1024 / 1024} MB.` },
        { status: 400 }
      );
    }
  }

  try {
    const subidas = await Promise.all(archivos.map((a) => crearSubida(String(a.nombre))));
    return NextResponse.json({ subidas });
  } catch (e) {
    console.error('ai-chat adjuntos:', e);
    return NextResponse.json({ error: 'No se pudo preparar la subida de archivos.' }, { status: 500 });
  }
}
