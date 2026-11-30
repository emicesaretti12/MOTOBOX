drop trigger if exists trg_leads_aviso_dni on public.leads;
drop function if exists public.leads_aviso_dni();
delete from public.crm_config where clave in ('aviso_dni_activo', 'aviso_dni_telefono', 'aviso_dni_url', 'whatsapp_bot_id');
