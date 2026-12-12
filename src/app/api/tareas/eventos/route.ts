import { NextRequest, NextResponse } from 'next/server';
import { autenticar } from '@/lib/calendario/auth';
import { getSupabase } from '@/lib/calendario/config';
import { tipoTareaDeColumna, type EventoTarea } from '@/lib/tareas/tareas';

export const dynamic = 'force-dynamic';

const DIA_MS = 86_400_000;

/**
 * GET /api/tareas/eventos -> eventos del calendario vinculados a un lead, desde ayer hasta 30 días.
 * Lee calendario_eventos (tabla local, no Google) con service role. Solo para el CRM.
 */
export async function GET(request: NextRequest) {
  const auth = await autenticar(request, ['crm']);
  if (auth instanceof NextResponse) return auth;
  const ahora = Date.now();
  const { data, error } = await getSupabase()
    .from('calendario_eventos')
    .select('id, lead_id, titulo, inicio, estado, calendario_tipos_evento(slug, nombre), leads(nombre, whatsapp_id)')
    .not('lead_id', 'is', null)
    .or('estado.is.null,estado.neq.cancelado') // neq solo descartaría también los NULL
    .gte('inicio', new Date(ahora - DIA_MS).toISOString())
    .lte('inicio', new Date(ahora + 30 * DIA_MS).toISOString())
    .order('inicio');
  if (error) {
    console.error('tareas/eventos GET:', error.message);
    return NextResponse.json({ error: 'No se pudieron leer los eventos' }, { status: 500 });
  }
  const eventos: EventoTarea[] = (data ?? []).map((e: any) => {
    const tipoEv = e.calendario_tipos_evento;
    return {
      id: e.id,
      lead_id: e.lead_id,
      titulo: e.titulo || tipoEv?.nombre || 'Evento',
      inicio: e.inicio,
      tipo: tipoTareaDeColumna(tipoEv?.slug) ?? tipoTareaDeColumna(tipoEv?.nombre) ?? 'reunion',
      lead_nombre: e.leads?.nombre ?? null,
      lead_telefono: e.leads?.whatsapp_id ?? null,
    };
  });
  return NextResponse.json({ eventos });
}
