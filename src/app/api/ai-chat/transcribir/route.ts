import { NextRequest, NextResponse } from 'next/server';
import OpenAI, { toFile } from 'openai';
import { requireCrmSession } from '@/lib/requireCrmSession';
import { validarAudio } from '@/lib/asistente/voz';

export const maxDuration = 60;

// Vocabulario del rubro: mejora nombres de documentos, siglas y números dictados.
const PROMPT_VOCABULARIO =
  'Dictado de una inmobiliaria argentina para armar reservas y documentos. ' +
  'Vocabulario: reserva ad referéndum, boleto de compraventa, escritura, escribano, seña, ' +
  'DNI, CUIT, CUIL, nomenclatura catastral, circunscripción, sección, manzana, parcela, ' +
  'unidad funcional, partida inmobiliaria, matrícula, dólares estadounidenses, pesos.';

/** POST multipart { audio: File } → { texto } */
export async function POST(request: NextRequest) {
  const noAutorizado = await requireCrmSession(request);
  if (noAutorizado) return noAutorizado;

  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    return NextResponse.json({ error: 'Falta OPENAI_API_KEY en el entorno del servidor.' }, { status: 503 });
  }

  let audio: File | null = null;
  try {
    const form = await request.formData();
    const valor = form.get('audio');
    audio = valor instanceof File ? valor : null;
  } catch {
    return NextResponse.json({ error: 'Pedido inválido.' }, { status: 400 });
  }
  if (!audio) return NextResponse.json({ error: 'Falta el audio.' }, { status: 400 });

  const v = validarAudio(audio.type, audio.size);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });

  try {
    const openai = new OpenAI({ apiKey: key });
    const archivo = await toFile(Buffer.from(await audio.arrayBuffer()), `dictado.${v.extension}`, {
      type: audio.type.split(';')[0],
    });
    const r = await openai.audio.transcriptions.create({
      file: archivo,
      model: process.env.OPENAI_TRANSCRIBE_MODEL || 'gpt-4o-transcribe',
      language: 'es',
      prompt: PROMPT_VOCABULARIO,
    });
    return NextResponse.json({ texto: (r.text || '').trim() });
  } catch (e) {
    console.error('ai-chat transcribir:', e);
    const msg = e instanceof Error ? e.message : '';
    if (msg.includes('429')) {
      return NextResponse.json({ error: 'Límite de uso de OpenAI alcanzado. Intentá más tarde.' }, { status: 429 });
    }
    return NextResponse.json({ error: 'No se pudo transcribir el audio.' }, { status: 500 });
  }
}
