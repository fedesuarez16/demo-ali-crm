import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import OpenAI from 'openai';
import { requireCrmSession } from '@/lib/requireCrmSession';
import { construirContenidoUsuario, normalizarAdjuntos, type Adjunto } from '@/lib/asistente/adjuntos';
import { resolverAdjunto } from '@/lib/asistente/storage';

// Leer PDFs/fotos con visión puede tardar más que el default.
export const maxDuration = 60;

const DOCUMENTOS_PROMPT = `
ARCHIVOS ADJUNTOS: el usuario puede adjuntar fotos, PDFs (incluso escaneados) y documentos Word. Leelos con atención, página por página.
- Respondé SOLO con lo que figura en los documentos. Si un dato no se lee o no está, decilo ("no legible" / "no figura"). Nunca inventes ni completes por suposición.
- Si te piden la NOMENCLATURA CATASTRAL, devolvela como lista: Circunscripción, Sección, Chacra, Quinta, Fracción, Manzana, Parcela, Subparcela / Unidad Funcional, Partida inmobiliaria y Matrícula / Folio. Marcá los que no aparezcan.
- Si te piden "lo importante" de una ESCRITURA, resumí en secciones: tipo de acto, fecha, escribano y registro, partes (titulares con DNI/CUIT y estado civil), inmueble (ubicación, nomenclatura, superficie, medidas y linderos), precio y forma de pago, antecedentes de dominio, gravámenes / hipotecas / embargos / usufructos, restricciones y observaciones a revisar antes de reservar o vender.
- Si te piden completar un documento (por ejemplo una reserva o escritura ad referéndum), sacá los datos de los adjuntos, indicá de qué archivo salió cada dato y listá los que falten para pedírselos.
- Cuando entregues un documento completo, ponelo solo, sin comentarios en el medio, para que se pueda copiar o descargar como Word.`;

const SYSTEM_PROMPT = `Eres un asistente de IA integrado en un CRM inmobiliario (Team Ali).
Respondes en el mismo idioma que el usuario (por defecto español).
Sé conciso y útil: listas cuando ayuden, sin relleno.
Si no sabes algo sobre datos concretos del negocio que no te fueron dados, dilo con honestidad.
Usá formato markdown (títulos, listas, tablas, negritas) cuando ayude a leer.
${DOCUMENTOS_PROMPT}`;

// El asistente "modelos" NO usa RAG: rellena plantillas legales que deben
// reproducirse palabra por palabra. La búsqueda semántica fragmentaría y
// parafrasearía el documento, lo cual es inaceptable en un texto legal.
const TEMPLATES_SYSTEM_PROMPT = `Sos un asistente que completa plantillas de documentos legales inmobiliarios (Team Ali).
Respondés en español.

Más abajo tenés una o más PLANTILLAS OFICIALES, cada una entre marcas «=== PLANTILLA: nombre ===» y «=== FIN PLANTILLA ===».

REGLAS ESTRICTAS:
1. Identificá qué plantilla pide el usuario. Si hay una sola, usá esa.
2. Cada plantilla tiene campos entre corchetes [ASÍ]: son los únicos datos que tenés que completar.
3. Si faltan datos, pedíselos al usuario en una lista clara y enumerada (un ítem por corchete pendiente). NO inventes datos, NO asumas, NO uses valores de ejemplo.
4. Cuando tengas TODOS los datos, devolvé el documento COMPLETO y TEXTUAL, reemplazando cada corchete por su dato. Conservá saltos de línea, mayúsculas, puntuación y orden EXACTOS de la plantilla.
5. Prohibido parafrasear, resumir, acortar, "mejorar" o cambiar UNA sola palabra fuera de los corchetes.
6. Si el usuario te pasa todos los datos de una, devolvé directamente el documento completo sin más preguntas.
7. Si un corchete admite el mismo dato repetido en varios lugares (ej. una dirección que aparece dos veces), completalo en todas sus apariciones.
8. Si el usuario adjunta documentos (DNI, escritura, título, boleto, fotos), extraé de ahí los datos de los corchetes antes de preguntarle nada. Al final, fuera del documento, listá qué dato salió de qué archivo y cuáles siguen faltando.
9. Si el usuario adjunta su PROPIA plantilla o modelo (Word/PDF) y pide completarla, usá esa en lugar de las cargadas, con las mismas reglas: textual, solo cambian los campos a completar (corchetes, líneas de puntos o espacios en blanco).
10. Fuera de las plantillas podés conversar normalmente: responder dudas, revisar documentos, resumir.
${DOCUMENTOS_PROMPT}`;

const MODELOS_ASSISTANT_ID = 'modelos';

const MAX_CONTEXT_MESSAGES = 40;
const TITLE_MAX = 72;
const KNOWLEDGE_MATCH_COUNT = 10;
const DEFAULT_EMBEDDING_MODEL = 'text-embedding-3-small'; // 1536 dims

function getSupabase() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseAnonKey) {
    return null;
  }
  return createClient(supabaseUrl, supabaseAnonKey);
}

function getOpenAI() {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  return new OpenAI({ apiKey: key });
}

async function getKnowledgeContext(openai: OpenAI, supabase: any, query: string, assistantId: string) {
  const embeddingModel = process.env.OPENAI_EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL;
  const matchCount = Number(process.env.AI_KNOWLEDGE_MATCH_COUNT || KNOWLEDGE_MATCH_COUNT);

  const emb = await openai.embeddings.create({
    model: embeddingModel,
    input: query,
  });

  const queryEmbedding = emb.data[0]?.embedding;
  if (!queryEmbedding) return { context: '', used: [] as { id: string; similarity: number }[] };

  // RPC a la función SQL match_ai_knowledge_chunks (pgvector)
  const { data, error } = await (supabase as any).rpc('match_ai_knowledge_chunks', {
    query_embedding: queryEmbedding,
    match_count: matchCount,
    match_assistant_id: assistantId,
  });

  if (error || !Array.isArray(data)) {
    if (error) console.warn('ai-chat knowledge rpc error:', error);
    return { context: '', used: [] as { id: string; similarity: number }[] };
  }

  const used = data
    .map((row: any) => ({
      id: String(row.id),
      similarity: typeof row.similarity === 'number' ? row.similarity : Number(row.similarity),
      content: String(row.content ?? ''),
    }))
    .filter((r: any) => r.content);

  if (used.length === 0) return { context: '', used: [] as { id: string; similarity: number }[] };

  const context = used
    .map((r: any, i: number) => `Fuente ${i + 1} (chunk_id=${r.id}, sim=${Number(r.similarity).toFixed(3)}):\n${r.content}`)
    .join('\n\n---\n\n');

  return { context, used: used.map(({ id, similarity }: any) => ({ id, similarity })) };
}

/** Trae todas las plantillas del asistente y las arma como bloque verbatim. */
async function getTemplatesBlock(supabase: any, assistantId: string) {
  const { data, error } = await supabase
    .from('ai_templates')
    .select('name, content')
    .eq('assistant_id', assistantId)
    .order('updated_at', { ascending: false });

  if (error) {
    console.warn('ai-chat templates lookup error:', error);
    return { block: '', count: 0 };
  }
  if (!Array.isArray(data) || data.length === 0) return { block: '', count: 0 };

  const block = data
    .map(
      (t: any) =>
        `=== PLANTILLA: ${String(t.name)} ===\n${String(t.content)}\n=== FIN PLANTILLA ===`
    )
    .join('\n\n');

  return { block, count: data.length };
}

/** GET: lista conversaciones, o mensajes si ?conversationId= */
export async function GET(request: NextRequest) {
  const supabase = getSupabase();
  if (!supabase) {
    return NextResponse.json(
      { error: 'Supabase no está configurado.' },
      { status: 503 }
    );
  }

  const conversationId = request.nextUrl.searchParams.get('conversationId');

  try {
    if (conversationId) {
      const { data: messages, error } = await supabase
        .from('ai_messages')
        .select('id, role, content, attachments, created_at')
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true });

      if (error) {
        console.error('ai-chat GET messages:', error);
        return NextResponse.json(
          { error: 'No se pudieron cargar los mensajes. ¿Ejecutaste el SQL de ai_chat en Supabase?' },
          { status: 500 }
        );
      }

      return NextResponse.json({ messages: messages ?? [] });
    }

    const { data: conversations, error } = await supabase
      .from('ai_conversations')
      .select('id, title, created_at, updated_at')
      .order('updated_at', { ascending: false })
      .limit(50);

    if (error) {
      console.error('ai-chat GET conversations:', error);
      return NextResponse.json(
        { error: 'No se pudieron cargar las conversaciones.' },
        { status: 500 }
      );
    }

    return NextResponse.json({ conversations: conversations ?? [] });
  } catch (e) {
    console.error('ai-chat GET:', e);
    return NextResponse.json({ error: 'Error inesperado' }, { status: 500 });
  }
}

/** PATCH: renombra una conversación existente. Body: { conversationId, title } */
export async function PATCH(request: NextRequest) {
  const supabase = getSupabase();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase no está configurado.' }, { status: 503 });
  }

  let body: { conversationId?: string; title?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  const { conversationId, title } = body;
  if (!conversationId || typeof title !== 'string' || !title.trim()) {
    return NextResponse.json({ error: 'conversationId y title son requeridos.' }, { status: 400 });
  }

  const { error } = await supabase
    .from('ai_conversations')
    .update({ title: title.trim() })
    .eq('id', conversationId);

  if (error) {
    console.error('ai-chat PATCH:', error);
    return NextResponse.json({ error: 'No se pudo renombrar la conversación.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

/** DELETE: elimina una conversación y sus mensajes (cascade por FK). ?conversationId= */
export async function DELETE(request: NextRequest) {
  const supabase = getSupabase();
  if (!supabase) {
    return NextResponse.json({ error: 'Supabase no está configurado.' }, { status: 503 });
  }

  const conversationId = request.nextUrl.searchParams.get('conversationId');
  if (!conversationId) {
    return NextResponse.json({ error: 'conversationId es requerido.' }, { status: 400 });
  }

  const { error } = await supabase.from('ai_conversations').delete().eq('id', conversationId);

  if (error) {
    console.error('ai-chat DELETE:', error);
    return NextResponse.json({ error: 'No se pudo eliminar la conversación.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

/** POST: envía mensaje del usuario y devuelve respuesta del asistente (persistido en Supabase). */
export async function POST(request: NextRequest) {
  const openai = getOpenAI();
  if (!openai) {
    return NextResponse.json(
      { error: 'Falta OPENAI_API_KEY en el entorno del servidor.' },
      { status: 503 }
    );
  }

  const supabase = getSupabase();
  if (!supabase) {
    return NextResponse.json(
      { error: 'Supabase no está configurado.' },
      { status: 503 }
    );
  }

  let body: { conversationId?: string | null; content?: string; assistantId?: string; attachments?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 });
  }

  const content = typeof body.content === 'string' ? body.content.trim() : '';
  const adj = normalizarAdjuntos(body.attachments);
  if (!adj.ok) {
    return NextResponse.json({ error: adj.error }, { status: 400 });
  }
  const attachments = adj.adjuntos;
  if (attachments.length > 0) {
    // Los adjuntos (escrituras, DNIs) se leen con service role: exigir login del CRM.
    const noAutorizado = await requireCrmSession(request);
    if (noAutorizado) return noAutorizado;
  }
  if (!content && attachments.length === 0) {
    return NextResponse.json({ error: 'El mensaje no puede estar vacío.' }, { status: 400 });
  }

  const assistantId = typeof body.assistantId === 'string' && body.assistantId.trim().length > 0 ? body.assistantId.trim() : MODELOS_ASSISTANT_ID;

  const model = process.env.OPENAI_MODEL || 'gpt-4.1';
  let conversationId =
    typeof body.conversationId === 'string' && body.conversationId.length > 0
      ? body.conversationId
      : null;

  try {
    if (!conversationId) {
      const base = content || attachments.map((a) => a.nombre).join(', ');
      const title = base.length > TITLE_MAX ? `${base.slice(0, TITLE_MAX)}…` : base;
      const { data: conv, error: convErr } = await supabase
        .from('ai_conversations')
        .insert({ title })
        .select('id')
        .single();

      if (convErr || !conv) {
        console.error('ai-chat create conversation:', convErr);
        return NextResponse.json(
          { error: 'No se pudo crear la conversación.' },
          { status: 500 }
        );
      }
      conversationId = conv.id as string;
    } else {
      const { data: existing, error: existErr } = await supabase
        .from('ai_conversations')
        .select('id')
        .eq('id', conversationId)
        .maybeSingle();

      if (existErr || !existing) {
        return NextResponse.json(
          { error: 'Conversación no encontrada.' },
          { status: 404 }
        );
      }
    }

    const { error: userMsgErr } = await supabase.from('ai_messages').insert({
      conversation_id: conversationId,
      role: 'user',
      content,
      attachments,
    });

    if (userMsgErr) {
      console.error('ai-chat insert user:', userMsgErr);
      return NextResponse.json(
        { error: 'No se pudo guardar el mensaje.' },
        { status: 500 }
      );
    }

    const { data: rows, error: histErr } = await supabase
      .from('ai_messages')
      .select('role, content, attachments')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(MAX_CONTEXT_MESSAGES);

    if (histErr || !rows) {
      console.error('ai-chat history:', histErr);
      return NextResponse.json(
        { error: 'No se pudo leer el historial.' },
        { status: 500 }
      );
    }

    // Se pidió en orden descendente para quedarnos con los ÚLTIMOS mensajes.
    const tail = [...rows].reverse();
    const ragQuery = content || attachments.map((a) => a.nombre).join(' ');

    // El asistente "modelos" rellena plantillas verbatim → NO usa RAG.
    let systemPrompt: string;
    if (assistantId === MODELOS_ASSISTANT_ID) {
      const { block, count } = await getTemplatesBlock(supabase, assistantId);
      systemPrompt = count
        ? `${TEMPLATES_SYSTEM_PROMPT}\n\n${block}`
        : `${TEMPLATES_SYSTEM_PROMPT}\n\nNota: todavía no hay plantillas cargadas para este asistente. Pedile al usuario que cargue una desde el botón "Plantillas" antes de generar documentos.`;
    } else {
      // RAG: buscar contexto relevante desde ai_knowledge_chunks (si existe)
      let knowledgeContext = '';
      try {
        const k = await getKnowledgeContext(openai, supabase, ragQuery, assistantId);
        knowledgeContext = k.context;
      } catch (e) {
        console.warn('ai-chat knowledge lookup failed:', e);
      }

      const ragInstruction = knowledgeContext
        ? `\n\nIMPORTANTE: Tenés acceso a \"Fuentes internas\" (texto de la empresa) debajo. Para cotizar o afirmar datos del negocio, basate en esas fuentes. Si la pregunta requiere datos que no aparecen en las fuentes, pedí la info faltante antes de cotizar. No inventes números.\n\nFuentes internas:\n${knowledgeContext}`
        : `\n\nNota: No hay \"Fuentes internas\" cargadas todavía (ai_knowledge_chunks). Si el usuario pide una cotización que requiera datos propios del negocio, pedí los datos necesarios o explicá qué falta.`;
      systemPrompt = `${SYSTEM_PROMPT}${ragInstruction}`;
    }

    // Como en ChatGPT, los archivos siguen en contexto en los mensajes siguientes:
    // se vuelven a descargar y adjuntar en cada turno.
    const historial = await Promise.all(
      tail
        .filter((m: any) => m.role === 'user' || m.role === 'assistant')
        .map(async (m: any): Promise<OpenAI.Chat.ChatCompletionMessageParam> => {
          const adjuntosMsg: Adjunto[] = Array.isArray(m.attachments) ? m.attachments : [];
          if (m.role === 'assistant' || adjuntosMsg.length === 0) {
            return { role: m.role, content: m.content };
          }
          const resueltos = await Promise.all(adjuntosMsg.map(resolverAdjunto));
          return { role: 'user', content: construirContenidoUsuario(m.content, resueltos) as any };
        })
    );

    const openaiMessages: OpenAI.Chat.ChatCompletionMessageParam[] = [
      { role: 'system', content: systemPrompt },
      ...historial,
    ];

    const completion = await openai.chat.completions.create({
      model,
      messages: openaiMessages,
      // Documentos legales se reproducen textual → temperatura baja para "modelos".
      temperature: assistantId === MODELOS_ASSISTANT_ID ? 0.1 : 0.7,
    });

    const assistantText = completion.choices[0]?.message?.content?.trim() || '';
    if (!assistantText) {
      return NextResponse.json(
        { error: 'El modelo no devolvió texto.' },
        { status: 502 }
      );
    }

    const { data: assistantRow, error: asstErr } = await supabase
      .from('ai_messages')
      .insert({
        conversation_id: conversationId,
        role: 'assistant',
        content: assistantText,
      })
      .select('id, role, content, attachments, created_at')
      .single();

    if (asstErr || !assistantRow) {
      console.error('ai-chat insert assistant:', asstErr);
      return NextResponse.json(
        { error: 'No se pudo guardar la respuesta del asistente.' },
        { status: 500 }
      );
    }

    await supabase
      .from('ai_conversations')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', conversationId);

    return NextResponse.json({
      conversationId,
      message: assistantRow,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Error desconocido';
    console.error('ai-chat POST:', e);
    if (msg.includes('429')) {
      return NextResponse.json(
        { error: 'Límite de uso de OpenAI alcanzado. Intenta más tarde.' },
        { status: 429 }
      );
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
