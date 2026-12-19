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
