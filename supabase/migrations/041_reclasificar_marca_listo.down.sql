create or replace function public.eventos_reclasificar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'mensaje_entrante' and new.lead_id is not null and auth.uid() is null then
    update public.leads set prioridad = prioridad where id = new.lead_id;
  end if;
  return null;
end;
$$;
