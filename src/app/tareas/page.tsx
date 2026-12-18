'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bot,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Handshake,
  MapPin,
  MessageSquare,
  Phone,
  RefreshCw,
  RotateCcw,
  Search,
  SearchCheck,
  Send,
  Settings2,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import AppLayout from '../components/AppLayout';
import { getAllLeads } from '../services/leadService';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import {
  PLAZO_DEFAULT_DIAS,
  PLAZO_MAX_DIAS,
  TIPOS_TAREA,
  agruparTareas,
  aplicarAccion,
  construirTareas,
  diaLocal,
  linkWhatsApp,
  plazoValido,
  type AccionTarea,
  type EventoTarea,
  type LeadTarea,
  type MensajeTarea,
  type RecontactoTarea,
  type SeguimientoTarea,
  type Solapa,
  type Tarea,
  type TipoTarea,
} from '@/lib/tareas/tareas';

const SOLAPAS: { solapa: Solapa; label: string; icon: LucideIcon; color: string }[] = [
  { solapa: 'pendientes', label: 'Pendientes', icon: CalendarDays, color: 'text-sky-600 dark:text-sky-400' },
  { solapa: 'vencidas', label: 'Vencidas', icon: AlertTriangle, color: 'text-red-600 dark:text-red-400' },
  { solapa: 'realizadas', label: 'Realizadas', icon: CheckCircle2, color: 'text-emerald-600 dark:text-emerald-400' },
];

const ICONO_TIPO: Record<TipoTarea, LucideIcon> = {
  llamada: Phone,
  visita: MapPin,
  reunion: Handshake,
  contactar: UserRound,
  busqueda: SearchCheck,
  recontacto: Bot,
  mensaje: Send,
};

const POR_PAGINA = 50;

const formatoFecha = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', day: 'numeric', month: 'short' });
const formatoHora = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' });

function textoVencimiento(t: Tarea, ahora: Date): string {
  if (t.estado === 'realizada' && t.realizadaAt) {
    return `Realizada ${formatoFecha.format(new Date(t.realizadaAt))}`;
  }
  const dias = Math.round((Date.parse(diaLocal(t.vence)) - Date.parse(diaLocal(ahora))) / 86_400_000);
  const hora = t.conHora ? ` · ${formatoHora.format(new Date(t.vence))} hs` : '';
  if (dias === 0) return `Vence hoy${hora}`;
  if (dias === 1) return `Vence mañana${hora}`;
  if (dias === -1) return 'Venció ayer';
  if (dias < 0) return `Venció hace ${-dias} días`;
  return `Vence ${formatoFecha.format(new Date(t.vence))}${hora}`;
}

/** Valor para <input type="datetime-local"> en la hora del navegador */
function aInputLocal(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

type Accionar = (t: Tarea, a: AccionTarea) => Promise<void>;

function TareaFila({
  t,
  ahora,
  vencida,
  guardando,
  onAccion,
  onEditar,
}: {
  t: Tarea;
  ahora: Date;
  vencida: boolean;
  guardando: boolean;
  onAccion: Accionar;
  onEditar: (t: Tarea) => void;
}) {
  const Icono = ICONO_TIPO[t.tipo];
  const telefono = t.telefono.replace(/\D/g, '');
  const realizada = t.estado === 'realizada';
  // Columna y Miranda se pueden posponer y reprogramar; el calendario manda su propia hora
  const deColumna = t.origen !== 'calendario';
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted">
        <Icono className="h-4 w-4 text-muted-foreground" />
      </span>
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-sm font-medium', realizada && 'text-muted-foreground line-through')}>{t.nombre}</p>
        <p className="truncate text-xs text-muted-foreground">
          {t.origen === 'calendario' ? (
            <span className="inline-flex items-center gap-1"><CalendarClock className="h-3 w-3" />{t.titulo}</span>
          ) : t.origen === 'copiloto' ? (
            <span className="inline-flex items-center gap-1" title={t.mensaje}>
              <Send className="h-3 w-3" />
              Mensaje: {t.mensaje}
            </span>
          ) : t.origen === 'miranda' ? (
            <span className="inline-flex items-center gap-1" title={t.cita ? `“${t.cita}”` : undefined}>
              <Bot className="h-3 w-3" />
              Miranda: {t.motivo}
              {t.cita && <span className="italic">· “{t.cita}”</span>}
            </span>
          ) : (
            <>Columna: {t.columna}</>
          )}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn('text-xs font-medium', vencida ? 'text-red-600 dark:text-red-400' : 'text-foreground')}>{textoVencimiento(t, ahora)}</p>
        {t.origen === 'miranda' && !realizada ? (
          <p className="text-[10px] text-muted-foreground">{t.fechaAproximada ? 'fecha estimada por el bot' : 'fecha que dijo el cliente'}</p>
        ) : deColumna && !realizada && (
          <p className="text-[10px] text-muted-foreground">
            plazo {t.plazoDias} {t.plazoDias === 1 ? 'día' : 'días'}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {realizada ? (
          <Button size="sm" variant="outline" disabled={guardando} onClick={() => onAccion(t, { accion: 'pendiente' })} title="Volver a pendiente">
            <RotateCcw className="h-4 w-4" />
            <span className="hidden md:inline">Pendiente</span>
          </Button>
        ) : (
          <>
            {deColumna && (
              <Button
                size="sm"
                variant="outline"
                disabled={guardando}
                onClick={() => onAccion(t, { accion: 'posponer' })}
                title={`Posponer ${t.plazoDias} ${t.plazoDias === 1 ? 'día' : 'días'} desde hoy`}
              >
                <Clock className="h-4 w-4" />
                <span className="hidden md:inline">Posponer</span>
              </Button>
            )}
            <Button size="sm" disabled={guardando} onClick={() => onAccion(t, { accion: 'realizada' })} title="Marcar como realizada">
              <Check className="h-4 w-4" />
              <span className="hidden md:inline">Realizado</span>
            </Button>
          </>
        )}
        {deColumna && !realizada && (
          <Button size="icon" variant="ghost" className="h-8 w-8" disabled={guardando} onClick={() => onEditar(t)} title="Cambiar plazo o vencimiento">
            <Settings2 className="h-4 w-4" />
          </Button>
        )}
        {t.origen === 'copiloto' && !realizada && telefono && t.mensaje && (
          <Button asChild size="sm">
            <a href={linkWhatsApp(telefono, t.mensaje) ?? undefined} target="_blank" rel="noopener noreferrer" title="Abrir WhatsApp con el mensaje escrito">
              <Send className="h-4 w-4" />
              <span className="hidden md:inline">Enviar</span>
            </a>
          </Button>
        )}
        {telefono && (
          <Button asChild size="sm" variant="outline">
            <Link href={`/chat?phoneNumber=${encodeURIComponent(telefono)}`} title="Abrir chat">
              <MessageSquare className="h-4 w-4" />
              <span className="hidden md:inline">Chat</span>
            </Link>
          </Button>
        )}
      </div>
    </li>
  );
}

function EditarVencimientoDialog({ tarea, onCerrar, onAccion }: { tarea: Tarea | null; onCerrar: () => void; onAccion: Accionar }) {
  const [dias, setDias] = useState(String(PLAZO_DEFAULT_DIAS));
  const [fecha, setFecha] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!tarea) return;
    setDias(String(tarea.plazoDias));
    setFecha(aInputLocal(tarea.vence));
  }, [tarea]);

  const diasNum = Number(dias);
  const guardar = async (a: AccionTarea) => {
    if (!tarea) return;
    setGuardando(true);
    await onAccion(tarea, a);
    setGuardando(false);
    onCerrar();
  };

  return (
    <Dialog open={!!tarea} onOpenChange={(o) => !o && onCerrar()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Vencimiento de la tarea</DialogTitle>
          <DialogDescription>{tarea?.nombre}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="plazo-dias">Plazo en días</Label>
            <p className="text-xs text-muted-foreground">Vence en esa cantidad de días desde hoy. También es lo que corre el botón Posponer.</p>
            <div className="flex gap-2">
              <Input id="plazo-dias" type="number" min={1} max={PLAZO_MAX_DIAS} value={dias} onChange={(e) => setDias(e.target.value)} className="w-28" />
              <div className="flex flex-wrap gap-1">
                {[1, 3, 7, 14, 30].map((n) => (
                  <Button key={n} type="button" size="sm" variant={diasNum === n ? 'default' : 'outline'} onClick={() => setDias(String(n))}>
                    {n}d
                  </Button>
                ))}
              </div>
            </div>
            <Button className="w-full" disabled={guardando || !plazoValido(diasNum)} onClick={() => guardar({ accion: 'plazo', dias: diasNum })}>
              Guardar plazo
            </Button>
          </div>
          <div className="space-y-2 border-t pt-4">
            <Label htmlFor="vence-fecha">O una fecha y hora exacta</Label>
            <Input id="vence-fecha" type="datetime-local" value={fecha} onChange={(e) => setFecha(e.target.value)} />
            <Button
              className="w-full"
              variant="outline"
              disabled={guardando || !fecha || Number.isNaN(new Date(fecha).getTime())}
              onClick={() => guardar({ accion: 'vence', vence: new Date(fecha).toISOString() })}
            >
              Guardar fecha
            </Button>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onCerrar}>
            Cancelar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function TareasPage() {
  const [leads, setLeads] = useState<LeadTarea[]>([]);
  const [eventos, setEventos] = useState<EventoTarea[]>([]);
  const [seguimientos, setSeguimientos] = useState<SeguimientoTarea[]>([]);
  const [recontactos, setRecontactos] = useState<RecontactoTarea[]>([]);
  const [mensajes, setMensajes] = useState<MensajeTarea[]>([]);
  const [cargando, setCargando] = useState(true);
  const [avisoCalendario, setAvisoCalendario] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ahora, setAhora] = useState(() => new Date());
  const [tipo, setTipo] = useState<TipoTarea | 'todas'>('todas');
  const [solapa, setSolapa] = useState<Solapa>('pendientes');
  const [busqueda, setBusqueda] = useState('');
  const [limite, setLimite] = useState(POR_PAGINA);
  const [guardandoKey, setGuardandoKey] = useState<string | null>(null);
  const [editando, setEditando] = useState<Tarea | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    const [leadsCrm, evs, segs, recs, msgs] = await Promise.all([
      getAllLeads(),
      fetch('/api/tareas/eventos')
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((d: { eventos: EventoTarea[] }) => {
          setAvisoCalendario(false);
          return d.eventos;
        })
        .catch(() => {
          setAvisoCalendario(true);
          return [] as EventoTarea[];
        }),
      fetch('/api/tareas/seguimientos')
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((d: { seguimientos: SeguimientoTarea[] }) => d.seguimientos)
        .catch(() => {
          setError('No se pudo leer el estado de las tareas: se muestran todas como pendientes.');
          return [] as SeguimientoTarea[];
        }),
      fetch('/api/tareas/recontactos')
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((d: { recontactos: RecontactoTarea[] }) => d.recontactos)
        .catch(() => {
          setError('No se pudieron leer las tareas de Miranda.');
          return [] as RecontactoTarea[];
        }),
      fetch('/api/tareas/mensajes')
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((d: { mensajes: MensajeTarea[] }) => d.mensajes)
        .catch(() => {
          setError('No se pudieron leer los mensajes a enviar.');
          return [] as MensajeTarea[];
        }),
    ]);
    setAhora(new Date());
    setLeads(
      leadsCrm.map((l) => ({
        id: l.id,
        nombre: l.nombreCompleto || l.nombre || '',
        telefono: l.telefono,
        estado: l.estado,
        ultima_interaccion: l.ultima_interaccion,
        created_at: l.created_at,
      })),
    );
    setEventos(evs);
    setSeguimientos(segs);
    setRecontactos(recs);
    setMensajes(msgs);
    setCargando(false);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const tareas = useMemo(
    () => construirTareas(leads, eventos, ahora, seguimientos, recontactos, mensajes),
    [leads, eventos, ahora, seguimientos, recontactos, mensajes],
  );

  const accionar: Accionar = useCallback(async (t, a) => {
    const now = new Date();
    const fila = aplicarAccion(t, a, now);
    setGuardandoKey(t.key);
    setError(null);
    try {
      const r = await fetch('/api/tareas/seguimientos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fila),
      });
      if (!r.ok) throw new Error(String(r.status));
      const { seguimiento } = (await r.json()) as { seguimiento: SeguimientoTarea };
      setSeguimientos((prev) => [...prev.filter((s) => s.tarea_key !== seguimiento.tarea_key), seguimiento]);
      setAhora(now);
    } catch {
      setError('No se pudo guardar el cambio. Probá de nuevo.');
    } finally {
      setGuardandoKey(null);
    }
  }, []);

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return tareas.filter((t) => (tipo === 'todas' || t.tipo === tipo) && (!q || t.nombre.toLowerCase().includes(q) || t.telefono.includes(q)));
  }, [tareas, tipo, busqueda]);

  const agrupadas = useMemo(() => agruparTareas(filtradas, ahora), [filtradas, ahora]);
  const conteoPorTipo = useMemo(() => {
    const c: Partial<Record<TipoTarea, number>> = {};
    for (const t of tareas) c[t.tipo] = (c[t.tipo] ?? 0) + 1;
    return c;
  }, [tareas]);

  useEffect(() => setLimite(POR_PAGINA), [solapa, tipo, busqueda]);

  const lista = agrupadas[solapa];
  const solapaActual = SOLAPAS.find((s) => s.solapa === solapa)!;

  return (
    <AppLayout>
      <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4 md:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Tareas</h1>
            <p className="text-sm text-muted-foreground">
              Salen de los leads en columnas que implican una acción y de los eventos del calendario. Por defecto vencen a los {PLAZO_DEFAULT_DIAS} días de la
              última interacción; el plazo se puede cambiar en cada tarea.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={cargar} disabled={cargando}>
            <RefreshCw className={cn('h-4 w-4', cargando && 'animate-spin')} />
            Actualizar
          </Button>
        </div>

        {avisoCalendario && (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
            No se pudieron cargar los eventos del calendario. Se muestran solo las tareas de las columnas.
          </p>
        )}
        {error && (
          <p className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">{error}</p>
        )}

        <div className="grid grid-cols-3 gap-3">
          {SOLAPAS.map((s) => {
            const Icono = s.icon;
            const activo = solapa === s.solapa;
            return (
              <button
                key={s.solapa}
                type="button"
                onClick={() => setSolapa(s.solapa)}
                className={cn('rounded-lg border bg-card p-3 text-left transition-colors hover:bg-muted/50', activo && 'ring-2 ring-primary')}
              >
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Icono className={cn('h-4 w-4', s.color)} />
                  {s.label}
                </div>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{cargando ? '–' : agrupadas[s.solapa].length}</p>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="flex flex-wrap gap-1.5">
            {[{ tipo: 'todas' as const, label: 'Todas' }, ...TIPOS_TAREA].map((t) => {
              const activo = tipo === t.tipo;
              const n = t.tipo === 'todas' ? tareas.length : conteoPorTipo[t.tipo] ?? 0;
              return (
                <button
                  key={t.tipo}
                  type="button"
                  onClick={() => setTipo(t.tipo)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs transition-colors',
                    activo ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted',
                  )}
                >
                  {t.label} <span className="opacity-70">{n}</span>
                </button>
              );
            })}
          </div>
          <div className="relative md:ml-auto md:w-64">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por nombre o teléfono" className="pl-8" />
          </div>
        </div>

        {cargando ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-14 w-full" />
            ))}
          </div>
        ) : lista.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">No hay tareas {solapaActual.label.toLowerCase()} con estos filtros.</p>
        ) : (
          <section className="rounded-lg border bg-card">
            <ul className="divide-y">
              {lista.slice(0, limite).map((t) => (
                <TareaFila
                  key={t.key}
                  t={t}
                  ahora={ahora}
                  vencida={solapa === 'vencidas'}
                  guardando={guardandoKey === t.key}
                  onAccion={accionar}
                  onEditar={setEditando}
                />
              ))}
            </ul>
            {lista.length > limite && (
              <div className="border-t p-2 text-center">
                <Button size="sm" variant="ghost" onClick={() => setLimite((l) => l + POR_PAGINA)}>
                  Ver {Math.min(POR_PAGINA, lista.length - limite)} más
                </Button>
              </div>
            )}
          </section>
        )}
      </div>
      <EditarVencimientoDialog tarea={editando} onCerrar={() => setEditando(null)} onAccion={accionar} />
    </AppLayout>
  );
}
