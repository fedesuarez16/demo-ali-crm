-- Mensajes para clientes que alguien del equipo le pide al copiloto de WhatsApp ("mandale a Laura que ...").
-- El copiloto no los envía (fuera de las 24 h la API de WhatsApp solo acepta plantillas): quedan acá y el
-- CRM los muestra en /tareas como "Mensajes a enviar" con key 'msg-<id>' y el link wa.me con el texto.
-- Lo que la persona hace sobre la tarea (realizada, posponer, cambiar fecha) va a tareas_seguimiento.

create table if not exists public.tareas_mensaje (
  id bigserial primary key,
  lead_id integer not null references public.leads(id) on delete cascade,
  mensaje text not null check (length(btrim(mensaje)) > 0),
  vence_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists tareas_mensaje_lead on public.tareas_mensaje (lead_id);

comment on table public.tareas_mensaje is
  'Mensajes que el copiloto dejó agendados para mandar a un cliente. La escribe la herramienta agendar_mensaje.';

alter table public.tareas_mensaje enable row level security;

drop policy if exists "tareas_mensaje_all" on public.tareas_mensaje;
create policy "tareas_mensaje_all" on public.tareas_mensaje
  for all using (true) with check (true);
