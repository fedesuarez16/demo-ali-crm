import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

// Alertas operativas activas (tabla alertas_sistema, la escribe n8n).
// Hoy: saldo de YCloud bajo o agotado. Las muestra AlertasSistemaBanner.
let supabase: ReturnType<typeof createClient> | null = null;

const getSupabase = () => {
  if (supabase) return supabase;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    throw new Error('Faltan NEXT_PUBLIC_SUPABASE_URL o NEXT_PUBLIC_SUPABASE_ANON_KEY');
  }
  supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return supabase;
};

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { data, error } = await (getSupabase() as any)
      .from('alertas_sistema')
      .select('clave, nivel, titulo, mensaje, updated_at')
      .eq('activa', true)
      .order('updated_at', { ascending: false });

    if (error) throw error;
    return NextResponse.json({ alertas: data || [] });
  } catch (error) {
    console.error('Error leyendo alertas_sistema:', error);
    // El banner es informativo: si falla, no rompe la página.
    return NextResponse.json({ alertas: [] });
  }
}
