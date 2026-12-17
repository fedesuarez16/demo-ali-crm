import { NextRequest, NextResponse } from 'next/server';
import { autenticar } from '@/lib/calendario/auth';
import { getSupabase } from '@/lib/calendario/config';
import type { RecontactoTarea } from '@/lib/tareas/tareas';

export const dynamic = 'force-dynamic';

/** GET /api/tareas/recontactos -> recontactos activos que detectó el bot ("tareas Miranda"), con el lead */
export async function GET(request: NextRequest) {
  const auth = await autenticar(request, ['crm']);
  if (auth instanceof NextResponse) return auth;
  const { data, error } = await getSupabase()
    .from('tareas_recontacto')
    .select('id, lead_id, fecha, motivo, cita, fecha_aproximada, leads(nombre, whatsapp_id)')
    .eq('activa', true)
    .order('fecha');
  if (error) {
    console.error('tareas/recontactos GET:', error.message);
    return NextResponse.json({ error: 'No se pudieron leer los recontactos' }, { status: 500 });
  }
  const recontactos: RecontactoTarea[] = (data ?? []).map((r: any) => ({
    id: r.id,
    lead_id: r.lead_id,
    fecha: r.fecha,
    motivo: r.motivo,
    cita: r.cita ?? null,
    fecha_aproximada: Boolean(r.fecha_aproximada),
    lead_nombre: r.leads?.nombre ?? null,
    lead_telefono: r.leads?.whatsapp_id ?? null,
  }));
  return NextResponse.json({ recontactos });
}
