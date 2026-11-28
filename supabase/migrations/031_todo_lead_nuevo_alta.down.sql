-- Vuelve a la regla de 025 (no restaura la prioridad anterior de los leads ya actualizados).
create or replace function public.leads_prioridad_alta()
returns trigger
language plpgsql
as $$
begin
  if new.estado not in ('venta_cerrada', 'perdido')
     and (new.caliente_at is not null or new.estado_dni = 'aprobado' or new.bcra_resultado = 'apto') then
    new.prioridad := 'alta';
  end if;
  return new;
end;
$$;
