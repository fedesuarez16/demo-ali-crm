-- Seguimientos inteligentes, paso 1: registrar actividad de chat por lead (sin IA).
-- Lo alimenta el workflow n8n "Team ali - actividad" (webhook Chatwoot message_created).
-- Columnas nuevas, nullable, sin default: no afectan a código existente.

alter table public.leads
  add column if not exists ultimo_entrante_at timestamptz,
  add column if not exists ultimo_saliente_at timestamptz,
  add column if not exists ultimo_emisor text
    check (ultimo_emisor in ('cliente', 'bot', 'asesor'));

-- Lookup por últimos 10 dígitos (convención del repo para teléfonos).
create index if not exists leads_tel10_idx
  on public.leads (right(regexp_replace(whatsapp_id, '\D', '', 'g'), 10));

-- Registra un mensaje. Ignora eventos que llegan fuera de orden (más viejos que lo guardado).
-- Devuelve la cantidad de leads actualizados (0 si el teléfono no matchea ningún lead).
create or replace function public.registrar_actividad_lead(
  p_telefono text,
  p_emisor   text,          -- 'cliente' | 'bot' | 'asesor'
  p_at       timestamptz default now()
) returns integer
language plpgsql
as $$
declare
  v_tel10 text := right(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'), 10);
  v_count integer;
begin
  if length(v_tel10) < 10 or p_emisor not in ('cliente', 'bot', 'asesor') then
    return 0;
  end if;

  if p_emisor = 'cliente' then
    update public.leads
       set ultimo_entrante_at = p_at,
           ultimo_emisor = case
             when ultimo_saliente_at is null or p_at >= ultimo_saliente_at then 'cliente'
             else ultimo_emisor end
     where right(regexp_replace(whatsapp_id, '\D', '', 'g'), 10) = v_tel10
       and (ultimo_entrante_at is null or p_at > ultimo_entrante_at);
  else
    update public.leads
       set ultimo_saliente_at = p_at,
           ultimo_emisor = case
             when ultimo_entrante_at is null or p_at >= ultimo_entrante_at then p_emisor
             else ultimo_emisor end
     where right(regexp_replace(whatsapp_id, '\D', '', 'g'), 10) = v_tel10
       and (ultimo_saliente_at is null or p_at > ultimo_saliente_at);
  end if;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
