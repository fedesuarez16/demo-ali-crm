'use client';

import { useMemo, useState } from 'react';
import { Check, CheckCircle2, Copy, ExternalLink, HelpCircle, Loader2, SearchCheck, XCircle, type LucideIcon } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  MAX_LINKS,
  armarTexto,
  formatearPrecio,
  parsearAlternativas,
  procesarAlternativas,
  type Alternativa,
  type EstadoAlternativa,
} from '@/lib/alternativas/alternativas';

const LISTAS: { estado: EstadoAlternativa; titulo: string; ayuda: string; vacio: string; icono: LucideIcon; color: string }[] = [
  {
    estado: 'publicada',
    titulo: 'Publicadas',
    ayuda: 'Listas para copiar y pegar en Propiedades.',
    vacio: 'Ninguna sigue publicada.',
    icono: CheckCircle2,
    color: 'text-emerald-600 dark:text-emerald-400',
  },
  {
    estado: 'sin_verificar',
    titulo: 'Sin verificar',
    ayuda: 'No se pudo confirmar. Pueden seguir publicadas: abrilas antes de descartarlas.',
    vacio: '',
    icono: HelpCircle,
    color: 'text-amber-600 dark:text-amber-400',
  },
  {
    estado: 'caida',
    titulo: 'Caídas',
    ayuda: 'Ya no aparecen. No se incluyen al copiar.',
    vacio: 'Ninguna se cayó.',
    icono: XCircle,
    color: 'text-red-600 dark:text-red-400',
  },
];

export default function AlternativasPage() {
  const [texto, setTexto] = useState('');
  const [resultado, setResultado] = useState<Alternativa[] | null>(null);
  const [verificando, setVerificando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  const pegadas = useMemo(() => parsearAlternativas(texto), [texto]);
  const excedido = pegadas.length > MAX_LINKS;

  const verificar = async () => {
    setVerificando(true);
    setError(null);
    setResultado(null);
    setCopiado(false);
    try {
      const res = await fetch('/api/alternativas/verificar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: pegadas.map((a) => a.url) }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) throw new Error(data?.error ?? `Error ${res.status}`);
      setResultado(procesarAlternativas(pegadas, data.resultados));
    } catch (e: any) {
      setError(e?.message ?? 'No se pudo verificar');
    } finally {
      setVerificando(false);
    }
  };

  const copiar = async (alternativas: Alternativa[]) => {
    try {
      await navigator.clipboard.writeText(armarTexto(alternativas));
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      setError('El navegador no dejó copiar. Seleccioná el texto a mano.');
    }
  };

  return (
    <AppLayout>
      <div className="mx-auto flex max-w-4xl flex-col gap-6 p-4 md:p-6">
        <div>
          <h1 className="text-xl font-semibold">Alternativas</h1>
          <p className="text-sm text-muted-foreground">
            Pegá las alternativas y te separo las que siguen publicadas de las que ya no están.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="alternativas">Alternativas o links</Label>
          <textarea
            id="alternativas"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            disabled={verificando}
            rows={9}
            placeholder={'📍 39 e/ 19 y 20 | 🛏️ 2 Dormitorios | 💰 USD $79.000\nhttps://www.remax.com.ar/420161532-16'}
            className="w-full resize-y rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          />
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={verificar} disabled={verificando || !pegadas.length || excedido}>
              {verificando ? <Loader2 className="h-4 w-4 animate-spin" /> : <SearchCheck className="h-4 w-4" />}
              {verificando ? 'Verificando…' : 'Verificar'}
            </Button>
            <p className={cn('text-xs text-muted-foreground', excedido && 'text-red-600 dark:text-red-400')} aria-live="polite">
              {verificando
                ? 'Se consulta cada aviso en su portal. Suele tardar cerca de un minuto.'
                : excedido
                  ? `Hay ${pegadas.length} links y el máximo es ${MAX_LINKS} por vez.`
                  : texto.trim()
                    ? `${pegadas.length} ${pegadas.length === 1 ? 'link detectado' : 'links detectados'}`
                    : ''}
            </p>
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
            {error}
          </p>
        )}

        {resultado &&
          LISTAS.map(({ estado, titulo, ayuda, vacio, icono: Icono, color }) => {
            const items = resultado.filter((a) => a.estado === estado);
            if (!items.length && !vacio) return null;
            return (
              <section key={estado} className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className={cn('flex items-center gap-1.5 text-sm font-semibold', color)}>
                      <Icono className="h-4 w-4" />
                      {titulo} ({items.length})
                    </h2>
                    <p className="text-xs text-muted-foreground">{items.length ? ayuda : vacio}</p>
                  </div>
                  {estado === 'publicada' && items.length > 0 && (
                    <Button size="sm" variant="outline" onClick={() => copiar(items)}>
                      {copiado ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                      {copiado ? 'Copiado' : 'Copiar publicadas'}
                    </Button>
                  )}
                </div>
                {items.length > 0 && (
                  <ul className="divide-y divide-border rounded-md border border-border">
                    {items.map((a) => (
                      <li key={a.url} className="flex flex-col gap-1 px-3 py-2.5 text-sm">
                        {a.descripcion && (
                          <p className={cn('whitespace-pre-line', estado === 'caida' && 'text-muted-foreground line-through')}>{a.descripcion}</p>
                        )}
                        <a href={a.url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground hover:underline">
                          <span className="truncate">{a.url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                        {a.cambioPrecio && estado !== 'caida' && (
                          <p className="text-xs text-amber-700 dark:text-amber-400">
                            Cambió el precio: dice {formatearPrecio(a.cambioPrecio.antes, a.cambioPrecio.moneda)} y hoy está a{' '}
                            {formatearPrecio(a.cambioPrecio.ahora, a.cambioPrecio.moneda)}.
                          </p>
                        )}
                        {estado !== 'publicada' && <p className="text-xs text-muted-foreground">Motivo: {a.motivo}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
      </div>
    </AppLayout>
  );
}
