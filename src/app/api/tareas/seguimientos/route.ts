import { NextRequest, NextResponse } from 'next/server';
import { autenticar } from '@/lib/calendario/auth';
import { getSupabase } from '@/lib/calendario/config';
import { plazoValido, type SeguimientoTarea } from '@/lib/tareas/tareas';

export const dynamic = 'force-dynamic';

const COLUMNAS = 'tarea_key, columna, estado, plazo_dias, vence_at, vence_con_hora, realizada_at';

/** GET /api/tareas/seguimientos -> todas las filas de tareas_seguimiento */
export async function GET(request: NextRequest) {
  const auth = await autenticar(request, ['crm']);
  if (auth instanceof NextResponse) return auth;
  const { data, error } = await getSupabase().from('tareas_seguimiento').select(COLUMNAS);
  if (error) {
    console.error('tareas/seguimientos GET:', error.message);
    return NextResponse.json({ error: 'No se pudieron leer las tareas' }, { status: 500 });
  }
  return NextResponse.json({ seguimientos: data ?? [] });
}

function esFecha(v: unknown): boolean {
  return v === null || (typeof v === 'string' && !Number.isNaN(Date.parse(v)));
}

/** POST /api/tareas/seguimientos -> guarda (upsert) el estado de una tarea */
export async function POST(request: NextRequest) {
  const auth = await autenticar(request, ['crm']);
  if (auth instanceof NextResponse) return auth;
  const b = (await request.json().catch(() => null)) as SeguimientoTarea | null;
  const valido =
    b &&
    typeof b.tarea_key === 'string' &&
    /^(lead|ev|mi|msg)-\d+$/.test(b.tarea_key) &&
    (b.columna === null || typeof b.columna === 'string') &&
    (b.estado === 'pendiente' || b.estado === 'realizada') &&
    plazoValido(b.plazo_dias) &&
    esFecha(b.vence_at) &&
    esFecha(b.realizada_at) &&
    typeof b.vence_con_hora === 'boolean';
  if (!valido) return NextResponse.json({ error: 'Datos inválidos' }, { status: 400 });

  const fila = {
    tarea_key: b.tarea_key,
    columna: b.columna,
    estado: b.estado,
    plazo_dias: b.plazo_dias,
    vence_at: b.vence_at,
    vence_con_hora: b.vence_con_hora,
    realizada_at: b.realizada_at,
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await getSupabase().from('tareas_seguimiento').upsert(fila).select(COLUMNAS).single();
  if (error) {
    console.error('tareas/seguimientos POST:', error.message);
    return NextResponse.json({ error: 'No se pudo guardar la tarea' }, { status: 500 });
  }
  return NextResponse.json({ seguimiento: data });
}
