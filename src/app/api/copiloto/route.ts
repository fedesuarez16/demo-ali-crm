import { NextRequest, NextResponse } from 'next/server';
import { autenticar } from '@/lib/calendario/auth';
import { getChatwoot } from '@/lib/chatwootServer';
import { herramientasAcm } from '@/lib/copiloto/acm';
import { audioDelMensaje, transcribirAudio } from '@/lib/copiloto/audio';
import { responderCopiloto } from '@/lib/copiloto/agente';
import { HERRAMIENTAS } from '@/lib/copiloto/herramientas';
import { armarMensajes, esTelefonoCopiloto, telefonosCopiloto, type MensajeChatwoot } from '@/lib/copiloto/conversacion';

export const dynamic = 'force-dynamic';
// Un ACM importa la publicación y valúa con IA en otro sistema: puede pasar del minuto.
export const maxDuration = 300;

/**
 * POST /api/copiloto  (solo n8n: Authorization: Bearer CALENDARIO_API_TOKEN)
 * { telefono, mensaje, conversation_id?, message_id? } -> { respuesta, herramientas_usadas }
 * Una nota de voz llega con `mensaje` vacío: se baja el audio de Chatwoot y se transcribe.
 * Copiloto del equipo por WhatsApp: solo atiende a los números de COPILOTO_TELEFONOS.
 * n8n publica `respuesta` en la conversación de Chatwoot.
 */
export async function POST(request: NextRequest) {
  const auth = await autenticar(request, ['bot']);
  if (auth instanceof NextResponse) return auth;

  const body = await request.json().catch(() => null);
  if (!esTelefonoCopiloto(body?.telefono, telefonosCopiloto(process.env.COPILOTO_TELEFONOS))) {
    return NextResponse.json({ error: 'Número no habilitado para el copiloto', codigo: 'no_autorizado' }, { status: 403 });
  }
  const historial = await leerHistorial(Number(body.conversation_id));
  const idActual = Number(body.message_id) || null;
  let mensaje = typeof body?.mensaje === 'string' ? body.mensaje.trim() : '';
  if (!mensaje) {
    const url = audioDelMensaje(historial, idActual);
    if (!url) {
      return NextResponse.json({ respuesta: 'No me llegó ni texto ni audio. ¿Me lo mandás de nuevo?', herramientas_usadas: [] });
    }
    try {
      mensaje = await transcribirAudio(url);
    } catch (e: any) {
      console.error('copiloto audio:', e);
      return NextResponse.json({ respuesta: 'No pude escuchar el audio. ¿Me lo escribís o lo mandás de nuevo?', herramientas_usadas: [], error: e?.message ?? String(e) });
    }
    if (!mensaje) {
      return NextResponse.json({ respuesta: 'El audio llegó sin nada que se entienda. ¿Me lo mandás de nuevo?', herramientas_usadas: [] });
    }
  }

  const mensajes = armarMensajes(historial, mensaje, idActual);

  try {
    const herramientas = [...HERRAMIENTAS, ...(await herramientasAcm())];
    return NextResponse.json(await responderCopiloto(mensajes, herramientas));
  } catch (e: any) {
    console.error('copiloto:', e);
    return NextResponse.json(
      { respuesta: 'Tuve un error procesando el pedido. Probá de nuevo en un rato.', error: e?.message ?? String(e) },
      { status: 500 },
    );
  }
}

// Últimos mensajes de la conversación (memoria del copiloto). Si Chatwoot falla, sigue sin historial.
async function leerHistorial(conversationId: number): Promise<MensajeChatwoot[]> {
  const cw = getChatwoot();
  if (!cw || !Number.isInteger(conversationId) || conversationId <= 0) return [];
  try {
    const res = await fetch(`${cw.base}/conversations/${conversationId}/messages`, { headers: cw.headers });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.payload) ? data.payload : [];
  } catch {
    return [];
  }
}
