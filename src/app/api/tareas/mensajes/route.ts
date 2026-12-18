import { NextRequest, NextResponse } from 'next/server';
import { autenticar } from '@/lib/calendario/auth';
import { getSupabase } from '@/lib/calendario/config';
import type { MensajeTarea } from '@/lib/tareas/tareas';

export const dynamic = 'force-dynamic';

/** GET /api/tareas/mensajes -> mensajes que el copiloto dejó agendados para mandar a clientes, con el lead */
export async function GET(request: NextRequest) {
  const auth = await autenticar(request, ['crm']);
  if (auth instanceof NextResponse) return auth;
  const { data, error } = await getSupabase()
    .from('tareas_mensaje')
    .select('id, lead_id, mensaje, vence_at, leads(nombre, whatsapp_id)')
    .order('vence_at');
  if (error) {
    console.error('tareas/mensajes GET:', error.message);
    return NextResponse.json({ error: 'No se pudieron leer los mensajes' }, { status: 500 });
  }
  const mensajes: MensajeTarea[] = (data ?? []).map((m: any) => ({
    id: m.id,
    lead_id: m.lead_id,
    mensaje: m.mensaje,
    vence_at: m.vence_at,
    lead_nombre: m.leads?.nombre ?? null,
    lead_telefono: m.leads?.whatsapp_id ?? null,
  }));
  return NextResponse.json({ mensajes });
}
