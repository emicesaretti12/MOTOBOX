-- Vuelve al disparador de 040 (sin completar el modelo). Los modelos ya completados quedan.
create or replace function public.leads_clasificar()
returns trigger language plpgsql set search_path = public as $$
declare r record;
begin
  if new.estado in ('venta_cerrada', 'perdido') then return new; end if;
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.prioridad is not null then
        new.clasificacion_manual := true;
        new.clasificacion_motivo := 'puesta a mano por un vendedor';
        return new;
      end if;
    elsif new.prioridad is distinct from old.prioridad or new.forma_pago is distinct from old.forma_pago then
      new.clasificacion_manual := true;
      new.clasificacion_motivo := 'puesta a mano por un vendedor';
      return new;
    elsif new.clasificacion_manual then
      return new;
    end if;
  elsif new.clasificacion_manual then
    return new;
  end if;
  select * into r from public.clasificar_lead(new, public.texto_cliente(new.id));
  new.prioridad := r.prioridad;
  new.forma_pago := r.forma_pago;
  new.clasificacion_motivo := r.motivo;
  return new;
end;
$$;
drop function if exists public.modelo_valido(text);
drop function if exists public.modelo_de_texto(text);
