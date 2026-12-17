-- Recontactos detectados por el bot ("tareas Miranda"): cuando el cliente dice en el chat que lo
-- contacten más adelante o que pausa la búsqueda hasta una fecha ("vuelvo de vacaciones el 15",
-- "freno hasta octubre"), la rama "Recontacto" del workflow "Team ali - calificador" guarda acá la
-- fecha. El CRM la muestra en /tareas con key 'mi-<id>'; lo que la persona hace sobre ella
-- (realizada, posponer, cambiar fecha) va a tareas_seguimiento como cualquier otra tarea.
-- Una detección nueva del mismo lead desactiva las anteriores (activa = false).

create table if not exists public.tareas_recontacto (
  id bigserial primary key,
  lead_id integer not null references public.leads(id) on delete cascade,
  fecha date not null,
  motivo text not null,
  cita text,
  fecha_aproximada boolean not null default false,
  activa boolean not null default true,
  mensaje_id bigint unique, -- id del mensaje de Chatwoot que la originó: evita duplicar la detección
  conversation_id text,
  modelo text,
  created_at timestamptz not null default now()
);

create index if not exists tareas_recontacto_lead_activa on public.tareas_recontacto (lead_id) where activa;

comment on table public.tareas_recontacto is
  'Fechas de recontacto que el bot detecta en la conversación (tareas Miranda). La escribe n8n (Team ali - calificador).';

alter table public.tareas_recontacto enable row level security;

drop policy if exists "tareas_recontacto_all" on public.tareas_recontacto;
create policy "tareas_recontacto_all" on public.tareas_recontacto
  for all using (true) with check (true);
