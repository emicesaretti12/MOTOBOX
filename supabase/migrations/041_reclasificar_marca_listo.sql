-- MOTOBOX — Cuando un mensaje del cliente cambia la forma de pago, también se evalúa "listo para comprar".
-- leads_marcar_caliente solo corre en UPDATE OF forma_pago/bcra_resultado/notas; el toque de 040 solo nombraba
-- prioridad, así que el lead quedaba en alta pero sin marcar ni asignar. Ahora nombra también forma_pago.
create or replace function public.eventos_reclasificar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'mensaje_entrante' and new.lead_id is not null and auth.uid() is null then
    update public.leads set prioridad = prioridad, forma_pago = forma_pago where id = new.lead_id;
  end if;
  return null;
end;
$$;
