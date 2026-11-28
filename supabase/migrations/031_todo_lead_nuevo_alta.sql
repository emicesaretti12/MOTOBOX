-- 031: todo lead que entra queda en prioridad alta (pedido del dueño: "que les hable a todos").
-- Antes solo eran alta los listos para comprar (025). Ahora también cualquier lead nuevo al cargarse.
-- La prioridad nunca se baja sola; el vendedor puede cambiarla a mano.
create or replace function public.leads_prioridad_alta()
returns trigger
language plpgsql
as $$
begin
  if new.estado not in ('venta_cerrada', 'perdido')
     and (tg_op = 'INSERT' or new.caliente_at is not null or new.estado_dni = 'aprobado' or new.bcra_resultado = 'apto') then
    new.prioridad := 'alta';
  end if;
  return new;
end;
$$;

-- Los nuevos de las últimas 2 semanas que nadie contactó también pasan a alta.
update public.leads set prioridad = 'alta'
 where prioridad is distinct from 'alta'
   and estado = 'nuevo'
   and duplicado_de is null
   and ultimo_contacto_at is null
   and created_at > now() - interval '14 days';
