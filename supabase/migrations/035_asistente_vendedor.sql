-- 035: asistente del vendedor por WhatsApp.
-- 1) Los avisos de DNI que no llegaron (regla de las 24 h de WhatsApp) quedan en espera y se mandan apenas el
--    vendedor le escribe al número de Motobox (entregado_at null = todavía no le llegó).
-- 2) Resumen del día a las 9:00 (lunes a sábado): a quién hablarle hoy. Si el vendedor no escribió en 24 h y hay
--    una plantilla aprobada en crm_config.aviso_plantilla, se le manda la plantilla para que abra el chat.
alter table public.avisos_dni add column if not exists entregado_at timestamptz;

-- Los que ya le llegaron no se vuelven a mandar.
update public.avisos_dni a set entregado_at = a.enviado_at
from public.leads l
where l.id = a.lead_id and a.entregado_at is null and l.notas like '%consultar el DNI: enviado%';

insert into public.crm_config (clave, valor, descripcion) values
  ('aviso_plantilla', '""'::jsonb, 'Plantilla de WhatsApp aprobada para avisarle al vendedor fuera de las 24 h (vacío = no se usa)'),
  ('aviso_plantilla_idioma', '"es_AR"'::jsonb, 'Idioma de la plantilla del vendedor'),
  ('aviso_plantilla_ultima', '""'::jsonb, 'Última vez que se le mandó la plantilla al vendedor (la completa aviso-vendedor)'),
  ('resumen_diario_activo', 'true'::jsonb, 'Mandarle al vendedor a las 9:00 la lista de a quién hablarle hoy')
on conflict (clave) do nothing;

select cron.unschedule('resumen-vendedor') where exists (select 1 from cron.job where jobname = 'resumen-vendedor');
-- 12:00 UTC = 9:00 en Córdoba.
select cron.schedule('resumen-vendedor', '0 12 * * 1-6', $cron$
  select net.http_post(
    url := (select valor #>> '{}' from public.crm_config where clave = 'aviso_dni_url'),
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-push-secret', (select valor from public.secretos_internos where clave = 'push_token')),
    body := '{"accion":"resumen_diario"}'::jsonb,
    timeout_milliseconds := 30000)
  where exists (select 1 from public.crm_config where clave = 'resumen_diario_activo' and valor = 'true'::jsonb);
$cron$);
