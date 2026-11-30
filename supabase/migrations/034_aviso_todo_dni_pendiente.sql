-- 034: el aviso al vendedor sale con todo DNI que entra a la cola de verificación (estado_dni = 'pendiente'),
-- no solo con los que pasaron el BCRA (los que pagan con tarjeta no pasan por el BCRA). Los no aptos no avisan.
create or replace function public.leads_aviso_dni()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_url text;
  v_token text;
begin
  if new.dni is null or new.bcra_resultado = 'no_apto' then return null; end if;
  if new.estado_dni is distinct from 'pendiente' and new.bcra_resultado is distinct from 'apto' then return null; end if;
  if tg_op = 'UPDATE' then
    if old.dni is not distinct from new.dni
       and old.estado_dni is not distinct from new.estado_dni
       and old.bcra_resultado is not distinct from new.bcra_resultado then return null; end if;
    -- Ya avisado por este mismo DNI.
    if exists (select 1 from public.avisos_dni a where a.lead_id = new.id and a.dni = new.dni) then return null; end if;
  end if;
  select valor #>> '{}' into v_url from public.crm_config where clave = 'aviso_dni_url';
  select valor into v_token from public.secretos_internos where clave = 'push_token';
  if coalesce(v_url, '') = '' or v_token is null then return null; end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_token),
    body := jsonb_build_object('lead_id', new.id),
    timeout_milliseconds := 15000);
  return null;
exception when others then
  return null;
end;
$$;

drop trigger if exists trg_leads_aviso_dni on public.leads;
create trigger trg_leads_aviso_dni
  after insert or update of bcra_resultado, dni, estado_dni on public.leads
  for each row execute function public.leads_aviso_dni();
