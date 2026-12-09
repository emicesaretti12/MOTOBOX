-- Vuelta atrás de 038_kyrios_multicuenta.
-- ATENCIÓN: borra todas las cuentas que no sean Motobox con sus datos (leads, usuarios, ventas...),
-- porque el esquema viejo no puede tener dos concesionarias. Las funciones vuelven a su versión anterior.

DELETE FROM public.cuentas WHERE id <> '4d6f746f-626f-4000-8000-000000000001';

-- Los trabajos de cron vuelven a leer crm_config sin cuenta (antes de que desaparezcan cuenta_legado y cuenta_id).
DO $$
DECLARE j RECORD;
BEGIN
  IF to_regprocedure('cron.alter_job(bigint,text,text,text,text,boolean)') IS NULL THEN RETURN; END IF;
  FOR j IN SELECT jobid, command FROM cron.job WHERE jobname IN ('resumen-vendedor', 'seguimiento-auto') LOOP
    PERFORM cron.alter_job(j.jobid, command := replace(j.command, ' and cuenta_id = public.cuenta_legado()', ''));
  END LOOP;
END $$;

DROP FUNCTION IF EXISTS public.crear_cuenta(text, text, text, text, text);
DROP FUNCTION IF EXISTS public.kyrios_clave_entrada();
DROP FUNCTION IF EXISTS public.kyrios_terminar_alta();
DROP FUNCTION IF EXISTS public.kyrios_cuenta_por_clave(text);
DROP FUNCTION IF EXISTS public.kyrios_cuenta_por_bot(text);
DROP FUNCTION IF EXISTS public.kyrios_buscar_lead(uuid, text, text, text);

DROP FUNCTION public.crm_flag(text, uuid);
DROP FUNCTION public.crm_numero(text, numeric, uuid);
DROP FUNCTION public.asignacion_siguiente_vendedor(uuid);

CREATE FUNCTION public.crm_flag(p_clave text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT COALESCE((SELECT valor = 'true'::jsonb FROM public.crm_config WHERE clave = p_clave), false);
$function$;

CREATE FUNCTION public.crm_numero(p_clave text, p_defecto numeric) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT COALESCE(
    (SELECT CASE WHEN jsonb_typeof(valor) = 'number' THEN (valor #>> '{}')::numeric END
       FROM public.crm_config WHERE clave = p_clave),
    p_defecto);
$function$;

CREATE FUNCTION public.asignacion_siguiente_vendedor() RETURNS uuid LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT p.id
    FROM public.profiles p
    LEFT JOIN LATERAL (
      SELECT max(a.created_at) AS ultima FROM public.asignaciones_lead a WHERE a.vendedor_id = p.id
    ) u ON true
   WHERE p.role IN ('empleado', 'admin') AND p.recibe_leads
   ORDER BY u.ultima ASC NULLS FIRST, p.created_at ASC, p.id
   LIMIT 1;
$function$;

REVOKE EXECUTE ON FUNCTION public.crm_flag(text), public.crm_numero(text, numeric), public.asignacion_siguiente_vendedor()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.crm_flag(text), public.crm_numero(text, numeric), public.asignacion_siguiente_vendedor() TO service_role;

CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $function$
BEGIN
  INSERT INTO public.profiles (id, dni, full_name, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'dni', split_part(NEW.email, '@', 1)),
    COALESCE(NEW.raw_user_meta_data->>'full_name', 'Sin nombre'),
    COALESCE(NULLIF(NEW.raw_user_meta_data->>'role', '')::user_role, 'empleado')
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = COALESCE(EXCLUDED.full_name, profiles.full_name),
    role = COALESCE(EXCLUDED.role, profiles.role);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.puede_verificar_dni() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT public.is_admin()
      OR COALESCE((SELECT verifica_dni FROM public.profiles WHERE id = auth.uid()), false);
$function$;

CREATE OR REPLACE FUNCTION public.leads_asignar_al_aprobar() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_vendedor UUID;
  v_nombre TEXT;
BEGIN
  IF NOT public.crm_flag('asignacion_automatica_activa') THEN
    RETURN NEW;
  END IF;
  BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('motobox_asignacion_round_robin'));
    v_vendedor := public.asignacion_siguiente_vendedor();
    IF v_vendedor IS NULL THEN
      RETURN NEW;
    END IF;
    NEW.vendedor_asignado := v_vendedor;
    INSERT INTO public.asignaciones_lead (lead_id, vendedor_id, motivo) VALUES (NEW.id, v_vendedor, 'dni_aprobado');
    SELECT full_name INTO v_nombre FROM public.profiles WHERE id = v_vendedor;
    INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
    VALUES (NEW.id, NULL, 'Asignación automática', NULL, format('%s (por turno, DNI aprobado)', v_nombre));
  EXCEPTION WHEN OTHERS THEN
    NEW.vendedor_asignado := OLD.vendedor_asignado;
    RAISE WARNING 'asignacion automatica no aplicada (%)', SQLSTATE;
  END;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.leads_marcar_caliente() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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
  IF NEW.vendedor_asignado IS NULL AND public.crm_flag('asignacion_automatica_activa') THEN
    BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('motobox_asignacion_round_robin'));
      v_vendedor := public.asignacion_siguiente_vendedor();
      IF v_vendedor IS NOT NULL THEN
        NEW.vendedor_asignado := v_vendedor;
        IF TG_OP = 'UPDATE' THEN
          INSERT INTO public.asignaciones_lead (lead_id, vendedor_id, motivo) VALUES (NEW.id, v_vendedor, 'lead_caliente');
          SELECT full_name INTO v_nombre FROM public.profiles WHERE id = v_vendedor;
          INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
          VALUES (NEW.id, NULL, 'Asignación automática', NULL, format('%s (por turno, %s)', v_nombre,
            CASE WHEN NEW.caliente_motivo = 'asesor' THEN 'pidió asesor' ELSE 'lead caliente' END));
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NEW.vendedor_asignado := NULL;
      RAISE WARNING 'asignacion lead caliente no aplicada (%)', SQLSTATE;
    END;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.leads_aviso_dni() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare
  v_url text;
  v_token text;
begin
  if new.dni is null or new.bcra_resultado = 'no_apto' then return null; end if;
  if new.estado_dni is distinct from 'pendiente' and new.bcra_resultado is distinct from 'apto' then return null; end if;
  if tg_op = 'UPDATE' then
    if old.dni is not distinct from new.dni
       and old.estado_dni is not distinct from new.estado_dni
       and old.bcra_resultado is not distinct from new.bcra_resultado then return null; end if;
    if exists (select 1 from public.avisos_dni a where a.lead_id = new.id and a.dni = new.dni) then return null; end if;
  end if;
  select valor #>> '{}' into v_url from public.crm_config where clave = 'aviso_dni_url';
  select valor into v_token from public.secretos_internos where clave = 'push_token';
  if coalesce(v_url, '') = '' or v_token is null then return null; end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_token),
    body := jsonb_build_object('lead_id', new.id),
    timeout_milliseconds := 15000);
  return null;
exception when others then
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.leads_aviso_push() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare
  v_url text;
  v_token text;
begin
  if new.caliente_atendido_at is not null or new.duplicado_de is not null
     or new.estado in ('venta_cerrada', 'perdido') then
    return null;
  end if;
  if tg_op = 'UPDATE' and (new.caliente_at is null and old.vendedor_asignado is not distinct from new.vendedor_asignado) then
    return null;
  end if;
  if tg_op = 'UPDATE' and old.caliente_at is not distinct from new.caliente_at
     and old.vendedor_asignado is not distinct from new.vendedor_asignado then
    return null;
  end if;
  select valor #>> '{}' into v_url from public.crm_config where clave = 'push_url';
  select valor into v_token from public.secretos_internos where clave = 'push_token';
  if coalesce(v_url, '') = '' or v_token is null then return null; end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_token),
    body := jsonb_build_object('lead_id', new.id),
    timeout_milliseconds := 10000);
  return null;
exception when others then
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.leads_vincular_eventos() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
begin
  if new.sendpulse_contact_id is not null and new.duplicado_de is null then
    update public.agente_eventos set lead_id = new.id
     where contact_id = new.sendpulse_contact_id and lead_id is null;
  end if;
  return null;
exception when others then
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.ventas_completar_cliente() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare
  l record;
  cid uuid;
begin
  if new.cliente_id is not null then return new; end if;
  if new.lead_id is not null then
    select nombre, telefono, email, dni into l from public.leads where id = new.lead_id;
    if found then
      select c.id into cid from public.clientes c
       where (l.telefono is not null and regexp_replace(c.telefono, '\D', '', 'g') <> ''
              and right(regexp_replace(c.telefono, '\D', '', 'g'), 10) = right(regexp_replace(l.telefono, '\D', '', 'g'), 10))
          or (l.email is not null and lower(c.email) = lower(l.email))
          or (l.dni is not null and c.dni = l.dni)
       order by c.created_at limit 1;
      if cid is null then
        insert into public.clientes (full_name, telefono, email, dni)
        values (coalesce(nullif(trim(l.nombre), ''), 'Cliente'), l.telefono, l.email, l.dni)
        returning id into cid;
      end if;
    end if;
  end if;
  if cid is null then
    insert into public.clientes (full_name) values ('Cliente sin datos') returning id into cid;
  end if;
  new.cliente_id := cid;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_global_stats() RETURNS json LANGUAGE sql STABLE SECURITY DEFINER AS $function$
  SELECT json_build_object(
    'total_leads', COUNT(*),
    'ventas', COUNT(*) FILTER (WHERE estado = 'venta_cerrada'),
    'en_negociacion', COUNT(*) FILTER (WHERE estado = 'en_negociacion'),
    'nuevos', COUNT(*) FILTER (WHERE estado = 'nuevo'),
    'revenue', COALESCE(SUM(presupuesto_estimado) FILTER (WHERE estado = 'venta_cerrada'), 0),
    'pipeline_value', COALESCE(SUM(presupuesto_estimado) FILTER (WHERE estado = 'en_negociacion'), 0),
    'conversion_rate', CASE
      WHEN COUNT(*) > 0 THEN ROUND((COUNT(*) FILTER (WHERE estado = 'venta_cerrada')::NUMERIC / COUNT(*)) * 100, 1)
      ELSE 0
    END,
    'leads_esta_semana', COUNT(*) FILTER (WHERE created_at >= date_trunc('week', now())),
    'leads_este_mes', COUNT(*) FILTER (WHERE created_at >= date_trunc('month', now())),
    'agendados_hoy', COUNT(*) FILTER (WHERE fecha_agenda::date = CURRENT_DATE),
    'sin_agendar', COUNT(*) FILTER (WHERE fecha_agenda IS NULL AND estado NOT IN ('venta_cerrada', 'perdido'))
  )
  FROM leads;
$function$;

CREATE OR REPLACE FUNCTION public.get_vendor_activity(vendor_id uuid, desde timestamp with time zone DEFAULT (now() - '30 days'::interval)) RETURNS json LANGUAGE sql STABLE SECURITY DEFINER AS $function$
  SELECT json_build_object(
    'total', COUNT(*),
    'llamadas', COUNT(*) FILTER (WHERE tipo = 'llamada'),
    'whatsapp', COUNT(*) FILTER (WHERE tipo = 'whatsapp'),
    'emails', COUNT(*) FILTER (WHERE tipo = 'email'),
    'visitas', COUNT(*) FILTER (WHERE tipo = 'visita'),
    'otros', COUNT(*) FILTER (WHERE tipo = 'otro')
  )
  FROM interacciones
  WHERE usuario_id = vendor_id AND fecha >= desde;
$function$;

CREATE OR REPLACE FUNCTION public.get_vendor_stats(vendor_id uuid) RETURNS json LANGUAGE sql STABLE SECURITY DEFINER AS $function$
  SELECT json_build_object(
    'total_leads', COUNT(*),
    'ventas', COUNT(*) FILTER (WHERE estado = 'venta_cerrada'),
    'en_negociacion', COUNT(*) FILTER (WHERE estado = 'en_negociacion'),
    'contactados', COUNT(*) FILTER (WHERE estado = 'contactado'),
    'nuevos', COUNT(*) FILTER (WHERE estado = 'nuevo'),
    'perdidos', COUNT(*) FILTER (WHERE estado = 'perdido'),
    'revenue', COALESCE(SUM(presupuesto_estimado) FILTER (WHERE estado = 'venta_cerrada'), 0),
    'pipeline_value', COALESCE(SUM(presupuesto_estimado) FILTER (WHERE estado = 'en_negociacion'), 0),
    'conversion_rate', CASE
      WHEN COUNT(*) > 0 THEN ROUND((COUNT(*) FILTER (WHERE estado = 'venta_cerrada')::NUMERIC / COUNT(*)) * 100, 1)
      ELSE 0
    END
  )
  FROM leads WHERE vendedor_asignado = vendor_id;
$function$;

CREATE OR REPLACE FUNCTION public.get_user_role(user_id uuid) RETURNS user_role LANGUAGE sql STABLE SECURITY DEFINER AS $function$
  SELECT role FROM profiles WHERE id = user_id;
$function$;

CREATE OR REPLACE FUNCTION public.crm_embudo(p_desde timestamp with time zone, p_hasta timestamp with time zone)
 RETURNS TABLE(dimension text, clave text, leads integer, contactados integer, dni_enviados integer, dni_aprobados integer, negociacion integer, ventas integer, horas_primer_contacto numeric)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
#variable_conflict use_column
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'SIN_PERMISO';
  END IF;
  RETURN QUERY
  WITH base AS (
    SELECT l.*,
           (l.estado = 'venta_cerrada' OR EXISTS (SELECT 1 FROM public.ventas v WHERE v.lead_id = l.id)) AS vendido
      FROM public.leads l
     WHERE l.created_at >= p_desde AND l.created_at < p_hasta
  ),
  dims AS (
    SELECT 'origen'::text AS dimension, COALESCE(b.origen::text, 'otro') AS clave, b.* FROM base b
    UNION ALL
    SELECT 'vendedor'::text, COALESCE(p.full_name, 'Sin asignar'), b.*
      FROM base b LEFT JOIN public.profiles p ON p.id = b.vendedor_asignado
    UNION ALL
    SELECT 'total'::text, 'Total', b.* FROM base b
  )
  SELECT d.dimension, d.clave, count(*)::int,
         count(*) FILTER (WHERE d.estado <> 'nuevo' OR d.primer_contacto_at IS NOT NULL)::int,
         count(*) FILTER (WHERE d.dni IS NOT NULL OR d.estado_dni IS NOT NULL)::int,
         count(*) FILTER (WHERE d.estado_dni = 'aprobado')::int,
         count(*) FILTER (WHERE d.estado IN ('en_negociacion', 'venta_cerrada') OR d.vendido)::int,
         count(*) FILTER (WHERE d.vendido)::int,
         round((percentile_cont(0.5) WITHIN GROUP (
           ORDER BY extract(epoch FROM (d.primer_contacto_at - d.created_at)) / 3600.0
         ) FILTER (WHERE d.primer_contacto_at IS NOT NULL))::numeric, 1)
    FROM dims d
   GROUP BY d.dimension, d.clave
   ORDER BY d.dimension, count(*) DESC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.registrar_venta(p_lead_id uuid, p_precio numeric, p_metodo_pago text DEFAULT NULL::text, p_moto_id uuid DEFAULT NULL::uuid, p_modelo text DEFAULT NULL::text, p_fecha timestamp with time zone DEFAULT now(), p_notas text DEFAULT NULL::text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare
  yo uuid := auth.uid();
  l record;
  vendedor uuid;
  vid uuid;
begin
  if yo is null then raise exception 'Sin sesión'; end if;
  if p_precio is null or p_precio <= 0 then raise exception 'Falta el precio de la venta'; end if;
  select id, vendedor_asignado, notas into l from public.leads where id = p_lead_id;
  if not found then raise exception 'Lead no encontrado'; end if;
  if not public.is_admin() and l.vendedor_asignado is distinct from yo and l.vendedor_asignado is not null then
    raise exception 'Este lead lo atiende otro vendedor';
  end if;
  if exists (select 1 from public.ventas where lead_id = p_lead_id) then
    raise exception 'Este lead ya tiene una venta registrada';
  end if;
  vendedor := coalesce(l.vendedor_asignado, yo);
  insert into public.ventas (lead_id, moto_id, modelo, vendedor_id, precio_venta, metodo_pago, fecha_venta, notas)
  values (p_lead_id, p_moto_id, nullif(trim(p_modelo), ''), vendedor, p_precio, nullif(p_metodo_pago, ''), coalesce(p_fecha, now()), nullif(trim(p_notas), ''))
  returning id into vid;
  update public.leads
     set estado = 'venta_cerrada',
         vendedor_asignado = vendedor,
         notas = concat_ws(E'\n', nullif(l.notas, ''),
                 '[' || to_char(now() at time zone 'America/Argentina/Cordoba', 'DD/MM HH24:MI') || '] CRM: venta registrada por $'
                 || to_char(p_precio, 'FM999G999G999') || coalesce(' (' || nullif(trim(p_modelo), '') || ')', ''))
   where id = p_lead_id;
  return vid;
end;
$function$;

CREATE OR REPLACE FUNCTION public.dni_buscar_lead(p_contact_id text, p_telefono text) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_id UUID;
  v_clave TEXT := public.crm_clave_telefono(p_telefono);
BEGIN
  IF COALESCE(p_contact_id, '') <> '' THEN
    SELECT id INTO v_id FROM public.leads
     WHERE sendpulse_contact_id = p_contact_id
     ORDER BY created_at DESC LIMIT 1;
    IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  END IF;
  IF length(v_clave) >= 8 THEN
    SELECT id INTO v_id FROM public.leads
     WHERE telefono IS NOT NULL AND public.crm_clave_telefono(telefono) = v_clave
     ORDER BY created_at DESC LIMIT 1;
  END IF;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dni_cola_listar()
 RETURNS TABLE(lead_id uuid, nombre text, telefono text, dni text, relacion text, intento integer, esperando_desde timestamp with time zone, origen text, tiene_contacto boolean, tomado_por_nombre text, tomado_at timestamp with time zone, tomado_por_mi boolean)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
#variable_conflict use_column
DECLARE
  v_expira INTERVAL := make_interval(mins => public.crm_numero('toma_expira_minutos', 5)::int);
BEGIN
  IF NOT public.puede_verificar_dni() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  IF NOT public.crm_flag('cola_dni_activa') THEN RAISE EXCEPTION 'COLA_DESACTIVADA'; END IF;
  RETURN QUERY
    SELECT l.id, l.nombre, l.telefono, l.dni, l.dni_titular_relacion, l.dni_intentos,
           COALESCE(l.dni_actualizado_at, l.created_at), l.origen::text, (l.sendpulse_contact_id IS NOT NULL),
           p.full_name, t.tomado_at, COALESCE(t.tomado_por = auth.uid(), false)
      FROM public.leads l
      LEFT JOIN public.dni_tomas t
        ON t.lead_id = l.id AND t.intento = l.dni_intentos AND t.tomado_at > now() - v_expira
      LEFT JOIN public.profiles p ON p.id = t.tomado_por
     WHERE l.estado_dni = 'pendiente'
     ORDER BY COALESCE(l.dni_actualizado_at, l.created_at) ASC, l.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dni_avisos_pendientes()
 RETURNS TABLE(resolucion_id uuid, lead_id uuid, nombre text, telefono text, resultado text, monto_aprobado numeric, aviso_estado text, aviso_error text, aviso_intentos integer, resuelto_at timestamp with time zone, operador_nombre text, tiene_contacto boolean)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
#variable_conflict use_column
BEGIN
  IF NOT public.puede_verificar_dni() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  IF NOT public.crm_flag('cola_dni_activa') THEN RAISE EXCEPTION 'COLA_DESACTIVADA'; END IF;
  RETURN QUERY
    SELECT d.id, l.id, l.nombre, l.telefono, d.resultado, d.monto_aprobado, d.aviso_estado, d.aviso_error,
           d.aviso_intentos, d.created_at, p.full_name, (l.sendpulse_contact_id IS NOT NULL)
      FROM public.dni_resoluciones d
      JOIN public.leads l ON l.id = d.lead_id
      LEFT JOIN public.profiles p ON p.id = d.operador_id
     WHERE d.created_at > now() - INTERVAL '7 days'
       AND d.intento = l.dni_intentos
       AND l.estado_dni = d.resultado
       AND (d.aviso_estado IN ('fallido', 'sin_contacto', 'desactivado')
            OR (d.aviso_estado = 'pendiente' AND d.created_at < now() - INTERVAL '2 minutes'))
     ORDER BY d.created_at ASC;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dni_resueltos_hoy()
 RETURNS TABLE(resolucion_id uuid, lead_id uuid, nombre text, origen text, intento integer, resultado text, monto_aprobado numeric, aviso_estado text, operador_nombre text, resuelto_at timestamp with time zone)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NOT public.puede_verificar_dni() THEN
    RAISE EXCEPTION 'SIN_PERMISO';
  END IF;
  RETURN QUERY
    SELECT d.id, d.lead_id, l.nombre::text, l.origen::text, d.intento, d.resultado::text, d.monto_aprobado,
           d.aviso_estado::text, p.full_name::text, d.created_at
      FROM public.dni_resoluciones d
      JOIN public.leads l ON l.id = d.lead_id
      LEFT JOIN public.profiles p ON p.id = d.operador_id
     WHERE d.created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Argentina/Cordoba') AT TIME ZONE 'America/Argentina/Cordoba')
     ORDER BY d.created_at DESC
     LIMIT 100;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dni_marcar_avisado_manual(p_resolucion_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_lead UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT public.puede_verificar_dni() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  UPDATE public.dni_resoluciones
     SET aviso_estado = 'manual', aviso_error = NULL, aviso_actualizado_at = now()
   WHERE id = p_resolucion_id AND aviso_estado IN ('pendiente', 'fallido', 'sin_contacto', 'desactivado')
  RETURNING lead_id INTO v_lead;
  IF v_lead IS NULL THEN RETURN false; END IF;
  INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
  VALUES (v_lead, auth.uid(), 'Aviso al cliente', NULL, 'Avisado a mano por el operador');
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.dni_preparar_reintento(p_resolucion_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  d public.dni_resoluciones;
  l public.leads;
BEGIN
  IF auth.uid() IS NULL OR NOT public.puede_verificar_dni() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  IF NOT public.crm_flag('cola_dni_activa') THEN RAISE EXCEPTION 'COLA_DESACTIVADA'; END IF;
  IF NOT public.crm_flag('aviso_sendpulse_activo') THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'AVISO_DESACTIVADO');
  END IF;
  SELECT * INTO d FROM public.dni_resoluciones WHERE id = p_resolucion_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'RESOLUCION_NO_ENCONTRADA'; END IF;
  IF d.aviso_estado NOT IN ('pendiente', 'fallido', 'desactivado') THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'NO_REINTENTABLE', 'aviso_estado', d.aviso_estado);
  END IF;
  SELECT * INTO l FROM public.leads WHERE id = d.lead_id;
  IF l.sendpulse_contact_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'SIN_CONTACTO');
  END IF;
  IF l.dni_intentos IS DISTINCT FROM d.intento OR l.estado_dni IS DISTINCT FROM d.resultado THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'DESACTUALIZADO');
  END IF;
  RETURN jsonb_build_object('ok', true, 'resolucion_id', d.id, 'resultado', d.resultado,
                            'sendpulse_contact_id', l.sendpulse_contact_id);
END;
$function$;

CREATE OR REPLACE FUNCTION public.dni_tomar(p_lead_id uuid, p_intento integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_expira INTERVAL := make_interval(mins => public.crm_numero('toma_expira_minutos', 5)::int);
  l public.leads;
  r RECORD;
BEGIN
  IF v_uid IS NULL OR NOT public.puede_verificar_dni() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  IF NOT public.crm_flag('cola_dni_activa') THEN RAISE EXCEPTION 'COLA_DESACTIVADA'; END IF;
  SELECT * INTO l FROM public.leads WHERE id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LEAD_NO_ENCONTRADO'; END IF;
  IF l.estado_dni IS DISTINCT FROM 'pendiente' THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'YA_RESUELTO', 'resultado', l.estado_dni);
  END IF;
  IF l.dni_intentos IS DISTINCT FROM p_intento THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'INTENTO_CAMBIO', 'intento_actual', l.dni_intentos);
  END IF;
  SELECT p.full_name AS por, t.tomado_at INTO r
    FROM public.dni_tomas t JOIN public.profiles p ON p.id = t.tomado_por
   WHERE t.lead_id = p_lead_id AND t.intento = p_intento
     AND t.tomado_por <> v_uid AND t.tomado_at > now() - v_expira;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'TOMADO_POR_OTRO', 'por', r.por, 'at', r.tomado_at);
  END IF;
  INSERT INTO public.dni_tomas (lead_id, intento, tomado_por, tomado_at)
  VALUES (p_lead_id, p_intento, v_uid, now())
  ON CONFLICT (lead_id) DO UPDATE
    SET intento = EXCLUDED.intento, tomado_por = EXCLUDED.tomado_por, tomado_at = EXCLUDED.tomado_at;
  RETURN jsonb_build_object('ok', true);
END;
$function$;

CREATE OR REPLACE FUNCTION public.dni_resolver(p_lead_id uuid, p_intento integer, p_resultado text, p_monto numeric DEFAULT NULL::numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_res TEXT := lower(btrim(COALESCE(p_resultado, '')));
  v_expira INTERVAL := make_interval(mins => public.crm_numero('toma_expira_minutos', 5)::int);
  v_monto NUMERIC;
  v_operador TEXT;
  v_aviso TEXT;
  v_id UUID;
  v_nota TEXT;
  l public.leads;
  r RECORD;
BEGIN
  IF v_uid IS NULL OR NOT public.puede_verificar_dni() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  IF NOT public.crm_flag('cola_dni_activa') THEN RAISE EXCEPTION 'COLA_DESACTIVADA'; END IF;
  IF v_res NOT IN ('aprobado', 'rechazado') THEN RAISE EXCEPTION 'RESULTADO_INVALIDO'; END IF;
  IF p_monto IS NOT NULL AND (p_monto < 0 OR p_monto > 999999999) THEN RAISE EXCEPTION 'MONTO_INVALIDO'; END IF;
  SELECT * INTO l FROM public.leads WHERE id = p_lead_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LEAD_NO_ENCONTRADO'; END IF;
  IF l.estado_dni IS DISTINCT FROM 'pendiente' THEN
    SELECT d.resultado, d.origen, d.created_at, p.full_name AS por INTO r
      FROM public.dni_resoluciones d LEFT JOIN public.profiles p ON p.id = d.operador_id
     WHERE d.lead_id = p_lead_id AND d.intento = p_intento;
    RETURN jsonb_build_object('ok', false, 'motivo', 'YA_RESUELTO',
      'resultado', COALESCE(r.resultado, l.estado_dni), 'por', r.por, 'origen', r.origen, 'at', r.created_at);
  END IF;
  IF l.dni_intentos IS DISTINCT FROM p_intento THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'INTENTO_CAMBIO', 'intento_actual', l.dni_intentos);
  END IF;
  SELECT p.full_name AS por, t.tomado_at INTO r
    FROM public.dni_tomas t JOIN public.profiles p ON p.id = t.tomado_por
   WHERE t.lead_id = p_lead_id AND t.intento = p_intento
     AND t.tomado_por <> v_uid AND t.tomado_at > now() - v_expira;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'TOMADO_POR_OTRO', 'por', r.por, 'at', r.tomado_at);
  END IF;
  v_monto := CASE WHEN v_res = 'aprobado' THEN p_monto END;
  SELECT full_name INTO v_operador FROM public.profiles WHERE id = v_uid;
  v_nota := format('[%s] CRM: DNI %s por %s%s (intento %s, %s %s)',
    public.crm_ahora_texto(), v_res, COALESCE(v_operador, 'operador'),
    CASE WHEN v_monto IS NOT NULL THEN ', monto ' || public.crm_formato_monto(v_monto) ELSE '' END,
    l.dni_intentos, COALESCE(l.dni_titular_relacion, 'titular'), COALESCE(public.dni_enmascarar(l.dni), 'sin DNI'));
  UPDATE public.leads
     SET estado_dni = v_res, monto_aprobado = v_monto, dni_actualizado_at = now(),
         notas = concat_ws(E'\n', NULLIF(notas, ''), v_nota)
   WHERE id = p_lead_id;
  v_aviso := CASE
    WHEN l.sendpulse_contact_id IS NULL THEN 'sin_contacto'
    WHEN NOT public.crm_flag('aviso_sendpulse_activo') THEN 'desactivado'
    ELSE 'pendiente'
  END;
  INSERT INTO public.dni_resoluciones (lead_id, intento, dni, relacion, resultado, monto_aprobado, operador_id, origen, aviso_estado)
  VALUES (p_lead_id, l.dni_intentos, l.dni, l.dni_titular_relacion, v_res, v_monto, v_uid, 'crm', v_aviso)
  ON CONFLICT (lead_id, intento) DO UPDATE
    SET dni = EXCLUDED.dni, relacion = EXCLUDED.relacion, resultado = EXCLUDED.resultado,
        monto_aprobado = EXCLUDED.monto_aprobado, operador_id = EXCLUDED.operador_id, origen = EXCLUDED.origen,
        aviso_estado = EXCLUDED.aviso_estado, aviso_intentos = 0, aviso_error = NULL,
        aviso_actualizado_at = NULL, created_at = now()
  RETURNING id INTO v_id;
  INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
  VALUES (p_lead_id, v_uid, 'Verificación DNI', 'pendiente',
          v_res || COALESCE(' (' || public.crm_formato_monto(v_monto) || ')', ''));
  DELETE FROM public.dni_tomas WHERE lead_id = p_lead_id;
  RETURN jsonb_build_object('ok', true, 'resolucion_id', v_id, 'lead_id', p_lead_id, 'resultado', v_res,
    'monto_aprobado', v_monto, 'aviso_estado', v_aviso,
    'sendpulse_contact_id', CASE WHEN v_aviso = 'pendiente' THEN l.sendpulse_contact_id END);
END;
$function$;

CREATE OR REPLACE FUNCTION public.metricas_dni(p_desde date, p_hasta date)
 RETURNS TABLE(dia date, origen text, leads_nuevos integer, dnis_enviados integer, aprobados integer, rechazados integer, aprobados_primer_intento integer, aprobados_con_familiar integer, verificacion_segundos numeric, verificaciones_medidas integer, asignados integer, ventas_cerradas integer)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
#variable_conflict use_column
DECLARE
  v_tz CONSTANT TEXT := 'America/Argentina/Cordoba';
  v_desde TIMESTAMPTZ;
  v_hasta TIMESTAMPTZ;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  IF p_desde IS NULL OR p_hasta IS NULL OR p_hasta < p_desde OR p_hasta - p_desde > 366 THEN
    RAISE EXCEPTION 'RANGO_INVALIDO';
  END IF;
  v_desde := p_desde::timestamp AT TIME ZONE v_tz;
  v_hasta := (p_hasta + 1)::timestamp AT TIME ZONE v_tz;
  RETURN QUERY
  WITH
  nuevos AS (
    SELECT (l.created_at AT TIME ZONE v_tz)::date AS dia, COALESCE(l.origen::text, 'otro') AS origen, count(*) AS n
      FROM public.leads l
     WHERE l.created_at >= v_desde AND l.created_at < v_hasta
     GROUP BY 1, 2
  ),
  ev AS (
    SELECT e.lead_id, e.tipo, e.intento, e.relacion, e.created_at,
           (e.created_at AT TIME ZONE v_tz)::date AS dia, COALESCE(l.origen::text, 'otro') AS origen
      FROM public.dni_eventos e JOIN public.leads l ON l.id = e.lead_id
     WHERE e.created_at >= v_desde AND e.created_at < v_hasta
  ),
  resueltos AS (
    SELECT ev.*,
           (SELECT extract(epoch FROM ev.created_at - max(s.created_at))
              FROM public.dni_eventos s
             WHERE s.lead_id = ev.lead_id AND s.tipo = 'enviado'
               AND s.intento IS NOT DISTINCT FROM ev.intento AND s.created_at <= ev.created_at) AS segundos
      FROM ev WHERE ev.tipo IN ('aprobado', 'rechazado')
  ),
  enviados AS (
    SELECT dia, origen, count(*) AS n FROM ev WHERE tipo = 'enviado' GROUP BY 1, 2
  ),
  resultados AS (
    SELECT dia, origen,
           count(*) FILTER (WHERE tipo = 'aprobado') AS aprobados,
           count(*) FILTER (WHERE tipo = 'rechazado') AS rechazados,
           count(*) FILTER (WHERE tipo = 'aprobado' AND COALESCE(intento, 1) <= 1) AS primer_intento,
           count(*) FILTER (WHERE tipo = 'aprobado' AND relacion = 'familiar') AS con_familiar,
           COALESCE(sum(segundos), 0) AS segundos,
           count(segundos) AS medidas
      FROM resueltos GROUP BY 1, 2
  ),
  asig AS (
    SELECT (a.created_at AT TIME ZONE v_tz)::date AS dia, COALESCE(l.origen::text, 'otro') AS origen, count(*) AS n
      FROM public.asignaciones_lead a JOIN public.leads l ON l.id = a.lead_id
     WHERE a.created_at >= v_desde AND a.created_at < v_hasta
     GROUP BY 1, 2
  ),
  ventas AS (
    SELECT (h.created_at AT TIME ZONE v_tz)::date AS dia, COALESCE(l.origen::text, 'otro') AS origen, count(DISTINCT h.lead_id) AS n
      FROM public.historial_cambios h JOIN public.leads l ON l.id = h.lead_id
     WHERE h.campo = 'Estado' AND h.valor_nuevo = 'venta_cerrada'
       AND h.created_at >= v_desde AND h.created_at < v_hasta
     GROUP BY 1, 2
  ),
  claves AS (
    SELECT dia, origen FROM nuevos UNION SELECT dia, origen FROM enviados UNION SELECT dia, origen FROM resultados
    UNION SELECT dia, origen FROM asig UNION SELECT dia, origen FROM ventas
  )
  SELECT k.dia, k.origen,
         COALESCE(n.n, 0)::int, COALESCE(e.n, 0)::int,
         COALESCE(r.aprobados, 0)::int, COALESCE(r.rechazados, 0)::int,
         COALESCE(r.primer_intento, 0)::int, COALESCE(r.con_familiar, 0)::int,
         COALESCE(r.segundos, 0)::numeric, COALESCE(r.medidas, 0)::int,
         COALESCE(a.n, 0)::int, COALESCE(v.n, 0)::int
    FROM claves k
    LEFT JOIN nuevos n ON n.dia = k.dia AND n.origen = k.origen
    LEFT JOIN enviados e ON e.dia = k.dia AND e.origen = k.origen
    LEFT JOIN resultados r ON r.dia = k.dia AND r.origen = k.origen
    LEFT JOIN asig a ON a.dia = k.dia AND a.origen = k.origen
    LEFT JOIN ventas v ON v.dia = k.dia AND v.origen = k.origen
   ORDER BY k.dia DESC, k.origen;
END;
$function$;


DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['interacciones', 'historial_cambios', 'asignaciones_lead', 'agente_eventos', 'avisos_dni',
                           'dni_eventos', 'dni_resoluciones', 'dni_tomas', 'seguimientos', 'ventas'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS a_kyrios_cuenta ON public.%I', t);
  END LOOP;
END $$;
DROP TRIGGER IF EXISTS zz_kyrios_validar ON public.leads;
DROP TRIGGER IF EXISTS zz_kyrios_validar ON public.ventas;
DROP FUNCTION IF EXISTS public.kyrios_cuenta_del_lead();
DROP FUNCTION IF EXISTS public.kyrios_validar_lead();
DROP FUNCTION IF EXISTS public.kyrios_validar_venta();

DROP TABLE IF EXISTS public.cuenta_plantillas;
DROP TABLE IF EXISTS public.plantillas;
DROP TABLE IF EXISTS public.cuenta_secretos;
DROP TABLE IF EXISTS public.cuenta_conexiones;

DROP POLICY IF EXISTS kyrios_web_motobox ON public.inventario_motos;
DROP POLICY IF EXISTS kyrios_web_motobox ON public.usados_exclusivos;
DROP POLICY IF EXISTS kyrios_web_motobox ON public.configuracion_web;

ALTER TABLE public.crm_config DROP CONSTRAINT crm_config_pkey, ADD PRIMARY KEY (clave);
ALTER TABLE public.clientes DROP CONSTRAINT clientes_cuenta_dni_key, ADD CONSTRAINT clientes_dni_key UNIQUE (dni);
DROP INDEX public.leads_manychat_subscriber_id_idx;
CREATE UNIQUE INDEX leads_manychat_subscriber_id_idx ON public.leads (manychat_subscriber_id) WHERE manychat_subscriber_id IS NOT NULL;
ALTER TABLE public.configuracion_web DROP CONSTRAINT configuracion_web_cuenta_key;
ALTER TABLE public.configuracion_web ALTER COLUMN id SET DEFAULT 1;
DROP SEQUENCE public.configuracion_web_id_seq;
ALTER TABLE public.configuracion_web ADD CONSTRAINT configuracion_web_id_check CHECK (id = 1);

DROP INDEX IF EXISTS public.leads_cuenta_creado_idx;
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads', 'clientes', 'inventario_motos', 'ventas', 'interacciones', 'historial_cambios',
                           'asignaciones_lead', 'agente_eventos', 'anuncios_meta', 'avisos_dni', 'configuracion_web',
                           'crm_config', 'dni_eventos', 'dni_resoluciones', 'dni_tomas', 'push_suscripciones',
                           'seguimientos', 'sorteo_participantes', 'usados_exclusivos', 'profiles'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS kyrios_misma_cuenta ON public.%I', t);
    EXECUTE format('ALTER TABLE public.%I DROP COLUMN cuenta_id', t);
  END LOOP;
END $$;
ALTER TABLE public.profiles ALTER COLUMN dni SET NOT NULL;

DROP TABLE public.cuentas;
DROP FUNCTION public.cuenta_actual();
DROP FUNCTION public.mi_cuenta();
DROP FUNCTION public.cuenta_legado();
