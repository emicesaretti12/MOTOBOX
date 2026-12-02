select cron.unschedule('resumen-vendedor') where exists (select 1 from cron.job where jobname = 'resumen-vendedor');
delete from public.crm_config where clave in ('aviso_plantilla', 'aviso_plantilla_idioma', 'aviso_plantilla_ultima', 'resumen_diario_activo');
alter table public.avisos_dni drop column if exists entregado_at;
