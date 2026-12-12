'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarClock, CalendarDays, Handshake, MapPin, MessageSquare, Phone, RefreshCw, Search, SearchCheck, Sun, Sunrise, UserRound, type LucideIcon } from 'lucide-react';
import AppLayout from '../components/AppLayout';
import { getAllLeads } from '../services/leadService';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  TIPOS_TAREA,
  agruparTareas,
  construirTareas,
  diaLocal,
  type EventoTarea,
  type Tarea,
  type TareasAgrupadas,
  type TipoTarea,
} from '@/lib/tareas/tareas';

type Grupo = keyof TareasAgrupadas;

const GRUPOS: { grupo: Grupo; label: string; icon: LucideIcon; color: string }[] = [
  { grupo: 'vencidas', label: 'Vencidas', icon: AlertTriangle, color: 'text-red-600 dark:text-red-400' },
  { grupo: 'hoy', label: 'Hoy', icon: Sun, color: 'text-amber-600 dark:text-amber-400' },
  { grupo: 'manana', label: 'Mañana', icon: Sunrise, color: 'text-sky-600 dark:text-sky-400' },
  { grupo: 'proximas', label: 'Próximos seguimientos', icon: CalendarDays, color: 'text-emerald-600 dark:text-emerald-400' },
];

const ICONO_TIPO: Record<TipoTarea, LucideIcon> = {
  llamada: Phone,
  visita: MapPin,
  reunion: Handshake,
  contactar: UserRound,
  busqueda: SearchCheck,
};

const POR_PAGINA = 50;

const formatoFecha = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', day: 'numeric', month: 'short' });
const formatoHora = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit' });

function textoVencimiento(t: Tarea, ahora: Date): string {
  const dias = Math.round((Date.parse(diaLocal(t.vence)) - Date.parse(diaLocal(ahora))) / 86_400_000);
  const hora = t.conHora ? ` · ${formatoHora.format(new Date(t.vence))} hs` : '';
  if (dias === 0) return `Hoy${hora}`;
  if (dias === 1) return `Mañana${hora}`;
  if (dias === -1) return 'Venció ayer';
  if (dias < 0) return `Venció hace ${-dias} días`;
  return `${formatoFecha.format(new Date(t.vence))}${hora}`;
}

function TareaFila({ t, ahora, vencida }: { t: Tarea; ahora: Date; vencida: boolean }) {
  const Icono = ICONO_TIPO[t.tipo];
  const telefono = t.telefono.replace(/\D/g, '');
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted">
        <Icono className="h-4 w-4 text-muted-foreground" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{t.nombre}</p>
        <p className="truncate text-xs text-muted-foreground">
          {t.origen === 'calendario' ? (
            <span className="inline-flex items-center gap-1"><CalendarClock className="h-3 w-3" />{t.titulo}</span>
          ) : (
            <>Columna: {t.columna}</>
          )}
        </p>
      </div>
      <div className="hidden shrink-0 text-right sm:block">
        <p className={cn('text-xs font-medium', vencida ? 'text-red-600 dark:text-red-400' : 'text-foreground')}>{textoVencimiento(t, ahora)}</p>
        {!t.conHora && <p className="text-[10px] text-muted-foreground">estimado</p>}
      </div>
      {telefono && (
        <Button asChild size="sm" variant="outline" className="shrink-0">
          <Link href={`/chat?phoneNumber=${encodeURIComponent(telefono)}`} title="Abrir chat">
            <MessageSquare className="h-4 w-4" />
            <span className="hidden md:inline">Chat</span>
          </Link>
        </Button>
      )}
    </li>
  );
}

function SeccionGrupo({ grupo, tareas, ahora }: { grupo: (typeof GRUPOS)[number]; tareas: Tarea[]; ahora: Date }) {
  const [limite, setLimite] = useState(POR_PAGINA);
  if (tareas.length === 0) return null;
  const Icono = grupo.icon;
  return (
    <section className="rounded-lg border bg-card">
      <header className="flex items-center gap-2 border-b px-4 py-2.5">
        <Icono className={cn('h-4 w-4', grupo.color)} />
        <h2 className="text-sm font-semibold">{grupo.label}</h2>
        <span className="ml-auto text-xs text-muted-foreground">{tareas.length}</span>
      </header>
      <ul className="divide-y">
        {tareas.slice(0, limite).map((t) => (
          <TareaFila key={t.key} t={t} ahora={ahora} vencida={grupo.grupo === 'vencidas'} />
        ))}
      </ul>
      {tareas.length > limite && (
        <div className="border-t p-2 text-center">
          <Button size="sm" variant="ghost" onClick={() => setLimite((l) => l + POR_PAGINA)}>
            Ver {Math.min(POR_PAGINA, tareas.length - limite)} más
          </Button>
        </div>
      )}
    </section>
  );
}

export default function TareasPage() {
  const [tareas, setTareas] = useState<Tarea[]>([]);
  const [cargando, setCargando] = useState(true);
  const [avisoCalendario, setAvisoCalendario] = useState(false);
  const [ahora, setAhora] = useState(() => new Date());
  const [tipo, setTipo] = useState<TipoTarea | 'todas'>('todas');
  const [grupo, setGrupo] = useState<Grupo | 'todos'>('todos');
  const [busqueda, setBusqueda] = useState('');

  const cargar = useCallback(async () => {
    setCargando(true);
    const [leads, eventos] = await Promise.all([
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
    ]);
    const now = new Date();
    setAhora(now);
    setTareas(
      construirTareas(
        leads.map((l) => ({
          id: l.id,
          nombre: l.nombreCompleto || l.nombre || '',
          telefono: l.telefono,
          estado: l.estado,
          ultima_interaccion: l.ultima_interaccion,
          created_at: l.created_at,
        })),
        eventos,
        now,
      ),
    );
    setCargando(false);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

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

  return (
    <AppLayout>
      <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4 md:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">Tareas</h1>
            <p className="text-sm text-muted-foreground">
              Salen de los leads en columnas que implican una acción y de los eventos del calendario. Las fechas sin hora se estiman desde la última interacción.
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

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {GRUPOS.map((g) => {
            const Icono = g.icon;
            const activo = grupo === g.grupo;
            return (
              <button
                key={g.grupo}
                type="button"
                onClick={() => setGrupo(activo ? 'todos' : g.grupo)}
                className={cn('rounded-lg border bg-card p-3 text-left transition-colors hover:bg-muted/50', activo && 'ring-2 ring-primary')}
              >
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Icono className={cn('h-4 w-4', g.color)} />
                  {g.label}
                </div>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{cargando ? '–' : agrupadas[g.grupo].length}</p>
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
        ) : filtradas.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">No hay tareas pendientes con estos filtros.</p>
        ) : (
          GRUPOS.filter((g) => grupo === 'todos' || g.grupo === grupo).map((g) => (
            <SeccionGrupo key={`${g.grupo}-${tipo}-${busqueda}`} grupo={g} tareas={agrupadas[g.grupo]} ahora={ahora} />
          ))
        )}
      </div>
    </AppLayout>
  );
}
