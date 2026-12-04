-- Registrar el último toque especial (plantilla genérica) ENVIADO por fila de cola_seguimientos.
-- Después de mandar un genérico, el workflow n8n pisa seguimientos_count (vuelve al ciclo) y no
-- queda rastro de que salió. Lo capturamos con un trigger para no depender del workflow:
-- si la fila estaba 'procesando' (la reclamó el workflow) con un código de plantillas_seguimiento
-- y el contador cambia, ese genérico se envió.
-- Un cambio hecho desde el CRM (reasignar el toque) ocurre con la fila 'pendiente', así que no cuenta.

alter table public.cola_seguimientos
  add column if not exists ultimo_especial integer,
  add column if not exists ultimo_especial_at timestamptz;

comment on column public.cola_seguimientos.ultimo_especial is
  'Código (plantillas_seguimiento.codigo) del último toque genérico enviado. Lo escribe el trigger trg_cola_seguimientos_ultimo_especial.';
comment on column public.cola_seguimientos.ultimo_especial_at is
  'Cuándo se envió ultimo_especial.';

create or replace function public.registrar_ultimo_especial()
returns trigger
language plpgsql
as $$
begin
  if old.estado = 'procesando'
     and new.seguimientos_count is distinct from old.seguimientos_count
     and exists (select 1 from public.plantillas_seguimiento p where p.codigo = old.seguimientos_count)
  then
    new.ultimo_especial := old.seguimientos_count;
    new.ultimo_especial_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_cola_seguimientos_ultimo_especial on public.cola_seguimientos;
create trigger trg_cola_seguimientos_ultimo_especial
  before update of seguimientos_count on public.cola_seguimientos
  for each row execute function public.registrar_ultimo_especial();
