-- Alertas operativas que el CRM muestra como banner (p. ej. saldo de YCloud agotado).
-- Las escribe n8n: un chequeo periódico del saldo y el sub-workflow de envío de plantillas
-- cuando YCloud responde BALANCE_INSUFFICIENT. Una fila por alerta (clave), se activa y se
-- apaga con `activa`; el CRM solo lee las activas.

create table if not exists public.alertas_sistema (
  clave text primary key,
  activa boolean not null default false,
  nivel text not null default 'error' check (nivel in ('info', 'warning', 'error')),
  titulo text not null,
  mensaje text,
  datos jsonb,
  updated_at timestamptz not null default now()
);

comment on table public.alertas_sistema is
  'Alertas operativas para el banner del CRM. Las escribe n8n (clave ycloud_saldo, etc.).';

alter table public.alertas_sistema enable row level security;

drop policy if exists "alertas_sistema_all" on public.alertas_sistema;
create policy "alertas_sistema_all" on public.alertas_sistema
  for all using (true) with check (true);

insert into public.alertas_sistema (clave, activa, nivel, titulo)
values ('ycloud_saldo', false, 'error', 'Saldo de YCloud')
on conflict (clave) do nothing;
