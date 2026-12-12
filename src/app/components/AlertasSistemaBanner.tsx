'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';

type Alerta = {
  clave: string;
  nivel: 'info' | 'warning' | 'error';
  titulo: string;
  mensaje: string | null;
  updated_at: string;
};

// n8n revisa el saldo cada 15 min; con 5 min acá el aviso aparece rápido sin cargar la API.
const INTERVALO_MS = 5 * 60 * 1000;
const RUTAS_SIN_BANNER = ['/login', '/privacidad'];

const ESTILOS: Record<Alerta['nivel'], string> = {
  error: 'bg-red-600 text-white',
  warning: 'bg-amber-400 text-amber-950',
  info: 'bg-sky-600 text-white',
};

export default function AlertasSistemaBanner() {
  const pathname = usePathname();
  const [alertas, setAlertas] = useState<Alerta[]>([]);
  const oculto = RUTAS_SIN_BANNER.some((r) => pathname?.startsWith(r));

  useEffect(() => {
    if (oculto) return;
    let cancelado = false;

    const cargar = async () => {
      try {
        const res = await fetch('/api/alertas', { cache: 'no-store' });
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelado) setAlertas(Array.isArray(json.alertas) ? json.alertas : []);
      } catch {
        // Sin red o API caída: se reintenta en el próximo ciclo.
      }
    };

    cargar();
    const id = setInterval(cargar, INTERVALO_MS);
    return () => {
      cancelado = true;
      clearInterval(id);
    };
  }, [oculto]);

  if (oculto || alertas.length === 0) return null;

  return (
    <div className="sticky top-0 z-[100]" role="alert">
      {alertas.map((a) => (
        <div key={a.clave} className={`${ESTILOS[a.nivel] || ESTILOS.error} px-4 py-2 text-sm font-medium text-center`}>
          <span className="font-semibold">{a.titulo}:</span> {a.mensaje}
        </div>
      ))}
    </div>
  );
}
