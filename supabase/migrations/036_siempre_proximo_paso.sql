-- 036: ningún lead abierto queda sin próximo paso. Si un vendedor lo pasa de "nuevo" a contactado / en negociación
-- (por ejemplo desde la ficha o el chat, sin cargar el resultado), o lo marca como atendido, se anota el contacto y
-- vuelve a la lista al día siguiente a las 10 (si cae domingo, el lunes).
create or replace function public.leads_proximo_paso()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_manana timestamptz;
begin
  if new.estado not in ('contactado', 'en_negociacion') then return new; end if;
  v_manana := (date_trunc('day', now() at time zone 'America/Argentina/Cordoba') + interval '1 day 10 hours') at time zone 'America/Argentina/Cordoba';
  if extract(dow from v_manana at time zone 'America/Argentina/Cordoba') = 0 then v_manana := v_manana + interval '1 day'; end if;

  if old.estado = 'nuevo' then
    new.ultimo_contacto_at := coalesce(new.ultimo_contacto_at, now());
    if new.caliente_at is not null then new.caliente_atendido_at := coalesce(new.caliente_atendido_at, now()); end if;
  end if;

  if (old.estado = 'nuevo' or (old.caliente_atendido_at is null and new.caliente_atendido_at is not null))
     and new.proximo_contacto_at is null
     and (new.fecha_agenda is null or new.fecha_agenda < now()) then
    new.proximo_contacto_at := v_manana;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_leads_proximo_paso on public.leads;
create trigger trg_leads_proximo_paso
  before update of estado, caliente_atendido_at on public.leads
  for each row execute function public.leads_proximo_paso();
