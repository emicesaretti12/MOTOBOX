-- Reversa de 040: vuelve a las reglas anteriores (039 y el disparador viejo de prioridad alta).
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'reclasificar-leads';
  end if;
end $$;
drop trigger if exists reclasificar_lead on public.agente_eventos;
drop function if exists public.eventos_reclasificar();
drop trigger if exists a0_clasificar on public.leads;
drop function if exists public.leads_clasificar();
drop function if exists public.reclasificar_leads();
drop function if exists public.clasificar_lead(public.leads, text);
drop function if exists public.forma_pago_de_texto(text);
drop function if exists public.texto_cliente(uuid);
drop function if exists public.texto_plano(text);
drop index if exists public.agente_eventos_lead_entrante_idx;
alter table public.leads drop column if exists clasificacion_motivo;
alter table public.leads drop column if exists clasificacion_manual;

create or replace function public.leads_marcar_caliente()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
DECLARE
  v_vendedor UUID;
  v_nombre TEXT;
  v_asesor BOOLEAN;
  v_pago BOOLEAN;
BEGIN
  IF NEW.estado IN ('venta_cerrada', 'perdido') THEN RETURN NEW; END IF;
  v_pago := (NEW.forma_pago IN ('contado', 'tarjeta', 'anticipo_cuotas') OR NEW.bcra_resultado = 'apto')
    AND (TG_OP = 'INSERT' OR OLD.forma_pago IS DISTINCT FROM NEW.forma_pago OR OLD.bcra_resultado IS DISTINCT FROM NEW.bcra_resultado);
  v_asesor := coalesce(NEW.notas, '') ~* 'pidió hablar con un asesor'
    AND (TG_OP = 'INSERT' OR coalesce(OLD.notas, '') !~* 'pidió hablar con un asesor');

  IF NEW.caliente_at IS NULL AND v_pago THEN
    NEW.caliente_at := now();
    NEW.caliente_motivo := 'pago';
  ELSIF v_asesor THEN
    NEW.caliente_at := now();
    NEW.caliente_atendido_at := NULL;
    NEW.caliente_motivo := 'asesor';
  ELSE
    RETURN NEW;
  END IF;

  IF NEW.vendedor_asignado IS NULL AND public.crm_flag('asignacion_automatica_activa', NEW.cuenta_id) THEN
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('kyrios_asignacion:' || NEW.cuenta_id::text));
      v_vendedor := public.asignacion_siguiente_vendedor(NEW.cuenta_id);
      IF v_vendedor IS NOT NULL THEN
        NEW.vendedor_asignado := v_vendedor;
        IF TG_OP = 'UPDATE' THEN
          INSERT INTO public.asignaciones_lead (lead_id, vendedor_id, motivo, cuenta_id) VALUES (NEW.id, v_vendedor, 'lead_caliente', NEW.cuenta_id);
          SELECT full_name INTO v_nombre FROM public.profiles WHERE id = v_vendedor;
          INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo, cuenta_id)
          VALUES (NEW.id, NULL, 'Asignación automática', NULL, format('%s (por turno, %s)', v_nombre,
            CASE WHEN NEW.caliente_motivo = 'asesor' THEN 'pidió asesor' ELSE 'lead caliente' END), NEW.cuenta_id);
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NEW.vendedor_asignado := NULL;
      RAISE WARNING 'asignacion lead caliente no aplicada (%)', SQLSTATE;
    END;
  END IF;
  RETURN NEW;
END $function$;

create trigger trg_leads_prioridad_alta before insert or update on public.leads for each row execute function public.leads_prioridad_alta();

-- 039
-- MOTOBOX — El bot ya no pone "prioridad alta" a cualquiera.
-- El bot (funciones con service_role, sin usuario) ponía prioridad alta a todo lead que escribía y a los DNI mal
-- escritos. Ahora, cuando lo hace el bot, la prioridad alta solo queda si hay un motivo real: paga de contado o con
-- tarjeta, DNI aprobado o BCRA apto, pidió hablar con un asesor o tiene visita agendada. Si no, queda en media.
-- Lo que carga o cambia un vendedor (con usuario) no se toca.
-- Reversa: 039_prioridad_real_bot.down.sql

create or replace function public.prioridad_real_bot()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is null and new.prioridad = 'alta' and not (
    coalesce(new.forma_pago, '') in ('contado', 'tarjeta')
    or coalesce(new.estado_dni, '') = 'aprobado'
    or coalesce(new.bcra_resultado, '') = 'apto'
    or coalesce(new.caliente_motivo, '') = 'asesor'
    or new.fecha_agenda is not null
    or coalesce(new.notas, '') ~* '(pidió hablar con un asesor|visita agendada)'
  ) then
    new.prioridad := 'media';
  end if;
  return new;
end;
$$;

drop trigger if exists z_prioridad_real_bot on public.leads;
create trigger z_prioridad_real_bot
  before insert or update of prioridad on public.leads
  for each row execute function public.prioridad_real_bot();

