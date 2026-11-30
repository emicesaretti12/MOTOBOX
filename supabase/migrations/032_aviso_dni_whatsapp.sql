-- 032: cuando un DNI pasa la precalificación del BCRA (bcra_resultado = 'apto'), la base llama a la función
-- aviso-vendedor, que le manda un WhatsApp al vendedor que consulta los DNI (y el aviso push del CRM).
-- Se prende/apaga con crm_config.aviso_dni_activo; el número va en crm_config.aviso_dni_telefono.

insert into public.crm_config (clave, valor, descripcion) values
  ('aviso_dni_activo', 'true'::jsonb, 'Avisar por WhatsApp al vendedor cuando un DNI pasa el BCRA'),
  ('aviso_dni_telefono', '""'::jsonb, 'WhatsApp del vendedor que consulta los DNI (con característica)'),
  ('aviso_dni_url', '"https://szgencxcwhhjwonubika.supabase.co/functions/v1/aviso-vendedor"'::jsonb, 'URL de la función aviso-vendedor'),
  ('whatsapp_bot_id', '"6ab543a33bc225cc2d09f3b7"'::jsonb, 'Bot de WhatsApp de SendPulse (Motobox 351 631-2930)')
on conflict (clave) do nothing;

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
  if new.bcra_resultado is distinct from 'apto' or new.dni is null then return null; end if;
  if tg_op = 'UPDATE' then
    if old.bcra_resultado = 'apto' and old.dni is not distinct from new.dni then return null; end if;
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
  return null; -- un aviso que falla nunca frena el guardado del lead
end;
$$;

drop trigger if exists trg_leads_aviso_dni on public.leads;
create trigger trg_leads_aviso_dni
  after insert or update of bcra_resultado, dni on public.leads
  for each row execute function public.leads_aviso_dni();
