-- MOTOBOX — Una sola regla para calificar cada lead, a partir de lo que escribió el cliente.
-- Por qué fallaba: el disparador viejo trg_leads_prioridad_alta ponía prioridad alta a TODO lead nuevo y a todo lead
-- que alguna vez quedó "caliente" (incluido "anticipo + cuotas"), cada vez que se tocaba la fila. 039 solo lo corregía
-- cuando se escribía la columna prioridad, así que casi nunca actuaba. Además el bot forzaba "contado" cuando no
-- entendía la forma de pago, "anticipo más cuotas" quedaba como tarjeta y "no tengo tarjeta" contaba como tarjeta.
-- Ahora:
--   forma de pago: sale de los mensajes del cliente (agente_eventos). Si no hay mensajes, queda la que cargó el bot.
--   prioridad alta:  crédito aprobado / BCRA apto, visita agendada, pidió asesor, dijo que la quiere o cuándo pasa,
--                    o paga contado/tarjeta, sabe qué moto quiere y escribió en los últimos 14 días.
--   prioridad baja:  dijo que no le interesa / ya compró / caro, sin teléfono, DNI rechazado sin otra forma de pago,
--                    o más de 30 días sin actividad.
--   el resto, media.
-- "Listo para comprar" (caliente por pago) solo cuando además queda en prioridad alta, y ya no por anticipo + cuotas.
-- Lo que un vendedor cambia a mano (prioridad o forma de pago) queda fijo: el bot ya no lo pisa.
-- Se recalcula con cada mensaje del cliente y todos los días a la mañana (la actividad vence).
-- Reemplaza a 039. Reversa: 040_clasificacion_leads.down.sql

drop trigger if exists z_prioridad_real_bot on public.leads;
drop function if exists public.prioridad_real_bot();
drop trigger if exists trg_leads_prioridad_alta on public.leads;

alter table public.leads add column if not exists clasificacion_motivo text;
alter table public.leads add column if not exists clasificacion_manual boolean not null default false;

-- Texto en minúsculas y sin acentos.
create or replace function public.texto_plano(t text)
returns text language sql immutable as $$
  select lower(translate(coalesce(t, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'))
$$;

-- Lo que escribió el cliente (sin los mensajes automáticos de los anuncios).
create or replace function public.texto_cliente(p_lead uuid)
returns text language sql stable set search_path = public as $$
  select nullif(string_agg(texto, ' | ' order by created_at), '')
  from public.agente_eventos
  where lead_id = p_lead and tipo = 'mensaje_entrante' and texto is not null
    and texto !~* '^(¡?hola!? ?quiero m[aá]s informaci[oó]n\.?|this message is unavailable\.?)$'
$$;

-- Forma de pago según lo que dijo el cliente: tarjeta | contado | anticipo_cuotas | cuotas | null (no lo dijo).
create or replace function public.forma_pago_de_texto(t text)
returns text language plpgsql immutable as $$
declare
  x text := public.texto_plano(t);
  tarjeta boolean; contado boolean; anticipo boolean; cuotas boolean;
begin
  if x = '' then return null; end if;
  tarjeta := x ~ '(tarjeta|targeta|tarjeta de credito|\mvisa\M|mastercard|\mmaster\M|cordobesa|\mamex\M|\mcabal\M|(?<!color )\mnaranja\M)'
    and x !~ '(no|sin|ni) (tengo |tenemos |uso |hay )?(una |la )?(tarjeta|targeta)';
  contado := x ~ '\m(contado|efectivo|cash|transferencia)\M'
    and x !~ '(no|sin) (tengo |tenemos )?(el |plata en )?(efectivo|contado)';
  anticipo := x ~ '(\m(anticipo|adelanto|sena|la mitad|una parte|entrego|entregar|entregando)\M|entrega (de |del |el |la |\$|\d)|(con|de|una|hago|hacer) (una )?entrega|poner (un |el )?(\$|\d))'
    and x !~ '(sin|no tengo|no) (anticipo|entrega|adelanto)';
  cuotas := x ~ '(\mdni\M|cuota|financ|credito|prestamo)';
  if tarjeta then return 'tarjeta'; end if;            -- anticipo + tarjeta también se guarda como tarjeta
  if anticipo and (cuotas or not contado) then return 'anticipo_cuotas'; end if;
  if contado and not cuotas then return 'contado'; end if;
  if cuotas then return 'cuotas'; end if;
  if contado then return 'contado'; end if;
  return null;
end;
$$;

-- Califica un lead. txt: lo que escribió el cliente (null si no hay mensajes guardados).
create or replace function public.clasificar_lead(l public.leads, txt text)
returns table (prioridad text, forma_pago text, motivo text)
language plpgsql stable as $$
declare
  x text := public.texto_plano(txt);
  notas text := public.texto_plano(l.notas);
  forma text;
  -- Sabe qué moto quiere: el modelo que guardó el bot o una marca / modelo / cilindrada que nombró en el chat.
  modelo boolean := (coalesce(l.modelo_interes, '') ~* '[a-z]{3,}' and public.texto_plano(l.modelo_interes) !~ '(consultar|no sabe|ningun|cualquier)')
    or x ~ '\m(honda|wave|biz|navi|twister|tornado|xr ?\d{3}|glh|keller|crono|stratus|motomel|blitz|skua|sirius|gilera|smash|sahel|corven|energy|hunter|triax|zanella|yamaha|crypton|xtz|fz|bajaj|rouser|dominar|boxer|tvs|benelli|kawasaki|cfmoto|kymco|kove|royal enfield|\d{3} ?cc|110|125|150|190|200|250|300)\M';
  aprobado boolean := l.estado_dni = 'aprobado' or coalesce(l.monto_aprobado, 0) > 0 or l.bcra_resultado = 'apto';
  rechazado boolean := l.estado_dni = 'rechazado' or l.bcra_resultado = 'no_apto';
  visita boolean := l.fecha_agenda is not null and l.fecha_agenda >= now() - interval '2 days';
  asesor boolean := l.caliente_motivo = 'asesor' or notas ~ 'pidio hablar con un asesor';
  -- Quiere cerrar: lo dice con todas las letras.
  quiere boolean := x ~ '(la quiero|me la llevo|la compro|quiero reservar|\mreservar|\msenar\M|\msenarla|cuando (puedo )?pasar|puedo (pasar|ir)|paso (hoy|manana|el |a verla)|voy (hoy|manana|a pasar|a verla)|puedo ir el)';
  -- Pregunta dónde están o cómo comprar: cuenta solo si además ya sabe qué moto o cómo paga.
  pregunta boolean := x ~ '(quiero comprar|direccion|ubicad|donde (estan|quedan|queda)|que horario|horarios)';
  negativo boolean := (x || ' ' || notas) ~ '(no me interesa|no le interesa|ya (la )?compre|ya compro|ya (la )?consegui|muy caro|esta caro|re caro|no gracias|numero equivocado|numero mal|no soy yo|no consulte)';
  tel boolean := length(regexp_replace(coalesce(l.telefono, ''), '\D', '', 'g')) >= 8 or l.sendpulse_contact_id is not null;
  dias numeric := extract(epoch from (now() - greatest(l.created_at, coalesce(l.bot_ultimo_evento_at, l.created_at), coalesce(l.ultimo_contacto_at, l.created_at)))) / 86400;
begin
  -- Forma de pago: la que dijo el cliente; si no hay mensajes, la del bot. Si mandó DNI y no habló de tarjeta, financia.
  forma := public.forma_pago_de_texto(txt);
  if forma is null then
    if txt is null then forma := l.forma_pago;
    elsif l.forma_pago in ('cuotas', 'anticipo_cuotas') or l.dni is not null then forma := coalesce(l.forma_pago, 'cuotas');
    else forma := null;  -- el bot puso contado/tarjeta pero el cliente nunca lo dijo
    end if;
  end if;
  forma_pago := forma;

  if negativo then prioridad := 'baja'; motivo := 'dijo que no le interesa o ya compró';
  elsif not tel then prioridad := 'baja'; motivo := 'sin forma de contactarlo';
  elsif aprobado and dias <= 30 then prioridad := 'alta'; motivo := 'crédito aprobado / BCRA apto';
  elsif visita then prioridad := 'alta'; motivo := 'visita agendada';
  elsif asesor and dias <= 14 then prioridad := 'alta'; motivo := 'pidió hablar con un asesor';
  elsif (quiere or (pregunta and (modelo or forma is not null))) and dias <= 14 then prioridad := 'alta'; motivo := 'dijo que la quiere o cómo pasar';
  elsif forma in ('contado', 'tarjeta') and modelo and dias <= 14 then prioridad := 'alta'; motivo := 'paga ' || forma || ' y sabe qué moto quiere';
  elsif rechazado and coalesce(forma, 'cuotas') in ('cuotas') and l.anticipo is null then prioridad := 'baja'; motivo := 'DNI no aprobado y sin otra forma de pago';
  elsif dias > 30 then prioridad := 'baja'; motivo := 'más de 30 días sin actividad';
  else
    prioridad := 'media';
    motivo := case
      when forma in ('contado', 'tarjeta') and not modelo then 'paga ' || forma || ', falta saber qué moto'
      when forma in ('contado', 'tarjeta') then 'paga ' || forma || ', sin novedades hace más de 14 días'
      when forma in ('cuotas', 'anticipo_cuotas') then 'financia: esperando el DNI o la aprobación'
      else 'todavía no dijo cómo paga' end;
  end if;
  return next;
end;
$$;

-- Disparador. Corre primero (a0_), así el puntaje y "listo para comprar" ya ven la forma de pago corregida.
create or replace function public.leads_clasificar()
returns trigger language plpgsql set search_path = public as $$
declare r record;
begin
  if new.estado in ('venta_cerrada', 'perdido') then return new; end if;
  if auth.uid() is not null then
    -- Un vendedor: si eligió prioridad o forma de pago, queda fija.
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

drop trigger if exists a0_clasificar on public.leads;
create trigger a0_clasificar
  before insert or update on public.leads
  for each row execute function public.leads_clasificar();

-- "Listo para comprar" por pago: solo contado / tarjeta / BCRA apto y con prioridad alta. Lo demás queda igual.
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
  v_pago := (NEW.forma_pago IN ('contado', 'tarjeta') OR NEW.bcra_resultado = 'apto') AND NEW.prioridad = 'alta'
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

-- Cada mensaje del cliente vuelve a calificar su lead.
create or replace function public.eventos_reclasificar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tipo = 'mensaje_entrante' and new.lead_id is not null and auth.uid() is null then
    update public.leads set prioridad = prioridad where id = new.lead_id;
  end if;
  return null;
end;
$$;

drop trigger if exists reclasificar_lead on public.agente_eventos;
create trigger reclasificar_lead
  after insert on public.agente_eventos
  for each row execute function public.eventos_reclasificar();

-- Recalifica los leads abiertos (lo corre el cron todos los días: la actividad vence).
create or replace function public.reclasificar_leads()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  update public.leads l set prioridad = r.prioridad, forma_pago = r.forma_pago, clasificacion_motivo = r.motivo
  from public.leads x cross join lateral public.clasificar_lead(x, public.texto_cliente(x.id)) r
  where l.id = x.id and x.estado in ('nuevo', 'contactado', 'en_negociacion') and x.duplicado_de is null and not x.clasificacion_manual
    and (l.prioridad is distinct from r.prioridad or l.forma_pago is distinct from r.forma_pago or l.clasificacion_motivo is distinct from r.motivo);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.reclasificar_leads() from public, anon, authenticated;
revoke execute on function public.clasificar_lead(public.leads, text) from public, anon;
revoke execute on function public.texto_cliente(uuid) from public, anon;

create index if not exists agente_eventos_lead_entrante_idx on public.agente_eventos (lead_id, created_at) where tipo = 'mensaje_entrante';

-- Todos los días 08:30 (Córdoba): la actividad vence, así que se recalcula.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'reclasificar-leads';
    perform cron.schedule('reclasificar-leads', '30 11 * * *', 'select public.reclasificar_leads()');
  end if;
end $$;
