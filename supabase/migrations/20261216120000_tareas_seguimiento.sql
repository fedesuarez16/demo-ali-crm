-- Estado de las tareas del CRM (/tareas). Las tareas se derivan de la columna del lead y de los
-- eventos del calendario; esta tabla guarda solo lo que la persona decide sobre cada una:
-- realizada/pendiente, plazo en días (7 por defecto) y vencimiento fijado a mano.
-- tarea_key = 'lead-<id>' o 'ev-<id>'. `columna` es la del lead al guardar: si el lead cambia de
-- columna, el CRM ignora la fila y la tarea arranca de cero.

create table if not exists public.tareas_seguimiento (
  tarea_key text primary key,
  columna text,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'realizada')),
  plazo_dias integer not null default 7 check (plazo_dias between 1 and 365),
  vence_at timestamptz,
  vence_con_hora boolean not null default false,
  realizada_at timestamptz,
  updated_at timestamptz not null default now()
);

comment on table public.tareas_seguimiento is
  'Estado de las tareas de /tareas (realizada, plazo, vencimiento). La escribe /api/tareas/seguimientos.';

alter table public.tareas_seguimiento enable row level security;

drop policy if exists "tareas_seguimiento_all" on public.tareas_seguimiento;
create policy "tareas_seguimiento_all" on public.tareas_seguimiento
  for all using (true) with check (true);
