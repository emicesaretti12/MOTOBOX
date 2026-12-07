-- Esquema COMPLETO de producción (proyecto szgencxcwhhjwonubika), tomado del catálogo real el 07/12/2026:
-- tipos, tablas, restricciones, índices, funciones, triggers, políticas RLS, vistas y permisos de ejecución.
-- Quedan afuera las funciones del sorteo (módulo aparte). Solo para tests locales (PGlite), va después de supabase_stub.sql.

SET check_function_bodies = off;

-- ---------- Lo que Supabase trae y el stub básico no tiene ----------
ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS raw_user_meta_data JSONB, ADD COLUMN IF NOT EXISTS raw_app_meta_data JSONB;
CREATE SCHEMA IF NOT EXISTS net;
CREATE TABLE net._llamadas (id SERIAL PRIMARY KEY, url TEXT, body JSONB, headers JSONB);
CREATE FUNCTION net.http_post(url TEXT, body JSONB DEFAULT '{}', params JSONB DEFAULT '{}', headers JSONB DEFAULT '{}', timeout_milliseconds INT DEFAULT 5000)
RETURNS BIGINT LANGUAGE sql AS $$ INSERT INTO net._llamadas (url, body, headers) VALUES (url, body, headers) RETURNING id::bigint $$;
GRANT USAGE ON SCHEMA net TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA net TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA net TO anon, authenticated, service_role;

-- ---------- Tipos ----------
CREATE TYPE public.interaccion_tipo AS ENUM ('llamada', 'whatsapp', 'email', 'visita', 'otro');
CREATE TYPE public.inventario_estado AS ENUM ('disponible', 'vendido', 'reservado', 'en_reparacion');
CREATE TYPE public.lead_estado AS ENUM ('nuevo', 'contactado', 'en_negociacion', 'venta_cerrada', 'perdido');
CREATE TYPE public.lead_origen AS ENUM ('whatsapp', 'facebook', 'instagram', 'presencial', 'referido', 'otro');
CREATE TYPE public.user_role AS ENUM ('admin', 'empleado');

-- ---------- Tablas ----------
CREATE SEQUENCE public.dni_eventos_id_seq;
CREATE SEQUENCE public.seguimientos_id_seq;
CREATE TABLE public.agente_eventos (id bigint NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now(), canal text, tipo text NOT NULL, autor text, contact_id text, telefono text, nombre text, lead_id uuid, texto text, raw jsonb, anuncio_id text, anuncio_titulo text, ctwa_clid text);
CREATE TABLE public.anuncios_meta (id text NOT NULL, nombre text NOT NULL, campania text, updated_at timestamp with time zone NOT NULL DEFAULT now());
CREATE TABLE public.asignaciones_lead (id uuid NOT NULL DEFAULT gen_random_uuid(), lead_id uuid NOT NULL, vendedor_id uuid NOT NULL, motivo text NOT NULL DEFAULT 'dni_aprobado'::text, created_at timestamp with time zone NOT NULL DEFAULT now());
CREATE TABLE public.avisos_dni (id uuid NOT NULL DEFAULT gen_random_uuid(), lead_id uuid NOT NULL, telefono text NOT NULL, dni text, enviado_at timestamp with time zone NOT NULL DEFAULT now(), resultado text, resuelto_at timestamp with time zone, entregado_at timestamp with time zone);
CREATE TABLE public.clientes (id uuid NOT NULL DEFAULT gen_random_uuid(), full_name text NOT NULL, telefono text, email text, dni text, direccion text, created_at timestamp with time zone DEFAULT now(), updated_at timestamp with time zone DEFAULT now());
CREATE TABLE public.configuracion_web (id integer NOT NULL DEFAULT 1, poster_imagen_url text, poster_badge text DEFAULT 'Oportunidad Exclusiva 0KM'::text, poster_titulo text, poster_subtitulo text, poster_boton_texto text DEFAULT 'Aprovechar Promo por WhatsApp'::text, poster_whatsapp_msg text, poster_activo boolean DEFAULT true, updated_at timestamp with time zone DEFAULT now());
CREATE TABLE public.crm_config (clave text NOT NULL, valor jsonb NOT NULL, descripcion text, updated_at timestamp with time zone NOT NULL DEFAULT now());
CREATE TABLE public.dni_eventos (id bigint NOT NULL DEFAULT nextval('dni_eventos_id_seq'::regclass), lead_id uuid NOT NULL, tipo text NOT NULL, intento integer, relacion text, created_at timestamp with time zone NOT NULL DEFAULT now());
CREATE TABLE public.dni_resoluciones (id uuid NOT NULL DEFAULT gen_random_uuid(), lead_id uuid NOT NULL, intento integer NOT NULL, dni text, relacion text, resultado text NOT NULL, monto_aprobado numeric, operador_id uuid, origen text NOT NULL DEFAULT 'crm'::text, aviso_estado text NOT NULL DEFAULT 'pendiente'::text, aviso_intentos integer NOT NULL DEFAULT 0, aviso_error text, aviso_actualizado_at timestamp with time zone, created_at timestamp with time zone NOT NULL DEFAULT now());
CREATE TABLE public.dni_tomas (lead_id uuid NOT NULL, intento integer NOT NULL, tomado_por uuid NOT NULL, tomado_at timestamp with time zone NOT NULL DEFAULT now());
CREATE TABLE public.historial_cambios (id uuid NOT NULL DEFAULT gen_random_uuid(), lead_id uuid NOT NULL, usuario_id uuid, campo text NOT NULL, valor_anterior text, valor_nuevo text, created_at timestamp with time zone DEFAULT now());
CREATE TABLE public.interacciones (id uuid NOT NULL DEFAULT gen_random_uuid(), lead_id uuid NOT NULL, usuario_id uuid NOT NULL, tipo interaccion_tipo DEFAULT 'llamada'::interaccion_tipo, detalle text, fecha timestamp with time zone DEFAULT now());
CREATE TABLE public.inventario_motos (id uuid NOT NULL DEFAULT gen_random_uuid(), marca text NOT NULL, modelo text NOT NULL, anio integer, precio numeric, estado inventario_estado DEFAULT 'disponible'::inventario_estado, notas text, imagen_url text, created_at timestamp with time zone DEFAULT now(), updated_at timestamp with time zone DEFAULT now(), color text, cilindrada text, km integer, consumo text, potencia text, frenos text, tanque text, arranque text, tagline text, categoria text DEFAULT 'economica'::text, destacada boolean DEFAULT false, visible_web boolean DEFAULT true, imagenes text[] DEFAULT '{}'::text[]);
CREATE TABLE public.leads (id uuid NOT NULL DEFAULT gen_random_uuid(), nombre text NOT NULL, telefono text, email text, modelo_interes text, origen lead_origen DEFAULT 'presencial'::lead_origen, estado lead_estado DEFAULT 'nuevo'::lead_estado, vendedor_asignado uuid, notas text, presupuesto_estimado numeric, created_at timestamp with time zone DEFAULT now(), updated_at timestamp with time zone DEFAULT now(), fecha_agenda timestamp with time zone, manychat_subscriber_id text, dni text, estado_dni text, dni_titular_relacion text, dni_intentos integer NOT NULL DEFAULT 0, monto_aprobado numeric, sendpulse_contact_id text, dni_actualizado_at timestamp with time zone, forma_pago text, anticipo text, usada_detalle text, prioridad text, primer_contacto_at timestamp with time zone, bcra_resultado text, bcra_situacion smallint, bcra_consultado_at timestamp with time zone, bot_ultimo_evento_at timestamp with time zone, puntaje_compra smallint, puntaje_motivo text, duplicado_de uuid, caliente_at timestamp with time zone, caliente_atendido_at timestamp with time zone, caliente_motivo text, proximo_contacto_at timestamp with time zone, ultimo_contacto_at timestamp with time zone, contacto_intentos integer NOT NULL DEFAULT 0);
CREATE TABLE public.profiles (id uuid NOT NULL, dni text NOT NULL, full_name text NOT NULL, role user_role NOT NULL DEFAULT 'empleado'::user_role, created_at timestamp with time zone DEFAULT now(), verifica_dni boolean NOT NULL DEFAULT false, recibe_leads boolean NOT NULL DEFAULT false);
CREATE TABLE public.push_suscripciones (endpoint text NOT NULL, user_id uuid NOT NULL, p256dh text NOT NULL, auth text NOT NULL, dispositivo text, created_at timestamp with time zone NOT NULL DEFAULT now(), ultimo_envio_at timestamp with time zone);
CREATE TABLE public.secretos_internos (clave text NOT NULL, valor text NOT NULL, created_at timestamp with time zone NOT NULL DEFAULT now());
CREATE TABLE public.seguimientos (id bigint NOT NULL DEFAULT nextval('seguimientos_id_seq'::regclass), lead_id uuid NOT NULL, paso text NOT NULL, canal text NOT NULL, estado text NOT NULL DEFAULT 'enviando'::text, texto text, error text, created_at timestamp with time zone NOT NULL DEFAULT now());
CREATE TABLE public.sorteo_participantes (id uuid NOT NULL DEFAULT gen_random_uuid(), sorteo_id text NOT NULL DEFAULT '01'::text, numero integer NOT NULL, dni text NOT NULL, nombre_completo text NOT NULL, fecha_nacimiento date NOT NULL, telefono text NOT NULL, telefono_verificado boolean NOT NULL DEFAULT false, codigo_verificacion text NOT NULL, email text NOT NULL, localidad text NOT NULL, direccion text NOT NULL, provincia text NOT NULL, codigo_postal text NOT NULL, compra_manual boolean NOT NULL DEFAULT false, monto integer, estado_pago text NOT NULL DEFAULT 'gratis'::text, comprobante_path text, upload_token uuid NOT NULL DEFAULT gen_random_uuid(), verificado_at timestamp with time zone, verificado_por uuid, whatsapp_enviado_at timestamp with time zone, notas text, created_at timestamp with time zone NOT NULL DEFAULT now(), clave_hash text, chances_extra integer NOT NULL DEFAULT 0, monto_chances numeric, numero_hasta integer, chances integer NOT NULL DEFAULT 1, cantidad_numeros integer NOT NULL DEFAULT 1, cantidad_chances integer NOT NULL DEFAULT 1, numeros_texto text);
CREATE TABLE public.usados_exclusivos (id uuid NOT NULL DEFAULT gen_random_uuid(), marca text NOT NULL, modelo text NOT NULL, anio integer, km integer, precio numeric, cilindrada text, color text, duenos smallint, frase text, descripcion text, papeles_al_dia boolean NOT NULL DEFAULT true, service_al_dia boolean NOT NULL DEFAULT false, acepta_permuta boolean NOT NULL DEFAULT false, financiacion boolean NOT NULL DEFAULT false, imagen_url text, imagenes text[] NOT NULL DEFAULT '{}'::text[], estado text NOT NULL DEFAULT 'disponible'::text, visible_web boolean NOT NULL DEFAULT true, destacada boolean NOT NULL DEFAULT false, notas text, created_at timestamp with time zone NOT NULL DEFAULT now(), updated_at timestamp with time zone NOT NULL DEFAULT now());
CREATE TABLE public.ventas (id uuid NOT NULL DEFAULT gen_random_uuid(), lead_id uuid, cliente_id uuid NOT NULL, moto_id uuid, vendedor_id uuid, precio_venta numeric NOT NULL, fecha_venta timestamp with time zone DEFAULT now(), notas text, created_at timestamp with time zone DEFAULT now(), updated_at timestamp with time zone DEFAULT now(), metodo_pago text, modelo text);

ALTER TABLE public.agente_eventos ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY;

-- ---------- Restricciones ----------
ALTER TABLE public.agente_eventos ADD CONSTRAINT agente_eventos_pkey PRIMARY KEY (id);
ALTER TABLE public.anuncios_meta ADD CONSTRAINT anuncios_meta_pkey PRIMARY KEY (id);
ALTER TABLE public.asignaciones_lead ADD CONSTRAINT asignaciones_lead_pkey PRIMARY KEY (id);
ALTER TABLE public.avisos_dni ADD CONSTRAINT avisos_dni_pkey PRIMARY KEY (id);
ALTER TABLE public.clientes ADD CONSTRAINT clientes_pkey PRIMARY KEY (id);
ALTER TABLE public.configuracion_web ADD CONSTRAINT configuracion_web_pkey PRIMARY KEY (id);
ALTER TABLE public.crm_config ADD CONSTRAINT crm_config_pkey PRIMARY KEY (clave);
ALTER TABLE public.dni_eventos ADD CONSTRAINT dni_eventos_pkey PRIMARY KEY (id);
ALTER TABLE public.dni_resoluciones ADD CONSTRAINT dni_resoluciones_pkey PRIMARY KEY (id);
ALTER TABLE public.dni_tomas ADD CONSTRAINT dni_tomas_pkey PRIMARY KEY (lead_id);
ALTER TABLE public.historial_cambios ADD CONSTRAINT historial_cambios_pkey PRIMARY KEY (id);
ALTER TABLE public.interacciones ADD CONSTRAINT interacciones_pkey PRIMARY KEY (id);
ALTER TABLE public.inventario_motos ADD CONSTRAINT inventario_motos_pkey PRIMARY KEY (id);
ALTER TABLE public.leads ADD CONSTRAINT leads_pkey PRIMARY KEY (id);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);
ALTER TABLE public.push_suscripciones ADD CONSTRAINT push_suscripciones_pkey PRIMARY KEY (endpoint);
ALTER TABLE public.secretos_internos ADD CONSTRAINT secretos_internos_pkey PRIMARY KEY (clave);
ALTER TABLE public.seguimientos ADD CONSTRAINT seguimientos_pkey PRIMARY KEY (id);
ALTER TABLE public.sorteo_participantes ADD CONSTRAINT sorteo_participantes_pkey PRIMARY KEY (id);
ALTER TABLE public.usados_exclusivos ADD CONSTRAINT usados_exclusivos_pkey PRIMARY KEY (id);
ALTER TABLE public.ventas ADD CONSTRAINT ventas_pkey PRIMARY KEY (id);
ALTER TABLE public.clientes ADD CONSTRAINT clientes_dni_key UNIQUE (dni);
ALTER TABLE public.dni_resoluciones ADD CONSTRAINT dni_resoluciones_lead_id_intento_key UNIQUE (lead_id, intento);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_dni_key UNIQUE (dni);
ALTER TABLE public.seguimientos ADD CONSTRAINT seguimientos_lead_id_paso_key UNIQUE (lead_id, paso);
ALTER TABLE public.sorteo_participantes ADD CONSTRAINT sorteo_participantes_sorteo_id_dni_key UNIQUE (sorteo_id, dni);
ALTER TABLE public.sorteo_participantes ADD CONSTRAINT sorteo_participantes_sorteo_id_numero_key UNIQUE (sorteo_id, numero);
ALTER TABLE public.sorteo_participantes ADD CONSTRAINT sorteo_participantes_upload_token_key UNIQUE (upload_token);
ALTER TABLE public.avisos_dni ADD CONSTRAINT avisos_dni_resultado_check CHECK ((resultado = ANY (ARRAY['aprobado'::text, 'rechazado'::text])));
ALTER TABLE public.configuracion_web ADD CONSTRAINT configuracion_web_id_check CHECK ((id = 1));
ALTER TABLE public.dni_eventos ADD CONSTRAINT dni_eventos_tipo_check CHECK ((tipo = ANY (ARRAY['enviado'::text, 'aprobado'::text, 'rechazado'::text])));
ALTER TABLE public.dni_resoluciones ADD CONSTRAINT dni_resoluciones_aviso_estado_check CHECK ((aviso_estado = ANY (ARRAY['pendiente'::text, 'enviado'::text, 'fallido'::text, 'sin_contacto'::text, 'desactivado'::text, 'externo'::text, 'manual'::text])));
ALTER TABLE public.dni_resoluciones ADD CONSTRAINT dni_resoluciones_monto_aprobado_check CHECK (((monto_aprobado IS NULL) OR (monto_aprobado >= (0)::numeric)));
ALTER TABLE public.dni_resoluciones ADD CONSTRAINT dni_resoluciones_origen_check CHECK ((origen = ANY (ARRAY['crm'::text, 'sendpulse'::text])));
ALTER TABLE public.dni_resoluciones ADD CONSTRAINT dni_resoluciones_resultado_check CHECK ((resultado = ANY (ARRAY['aprobado'::text, 'rechazado'::text])));
ALTER TABLE public.leads ADD CONSTRAINT chk_leads_presupuesto_positivo CHECK (((presupuesto_estimado IS NULL) OR (presupuesto_estimado >= (0)::numeric)));
ALTER TABLE public.leads ADD CONSTRAINT chk_leads_telefono_format CHECK (((telefono IS NULL) OR (length(regexp_replace(telefono, '\D'::text, ''::text, 'g'::text)) >= 7)));
ALTER TABLE public.leads ADD CONSTRAINT leads_bcra_resultado_check CHECK (((bcra_resultado IS NULL) OR (bcra_resultado = ANY (ARRAY['apto'::text, 'no_apto'::text, 'sin_verificar'::text]))));
ALTER TABLE public.leads ADD CONSTRAINT leads_bcra_situacion_check CHECK (((bcra_situacion IS NULL) OR ((bcra_situacion >= 1) AND (bcra_situacion <= 6))));
ALTER TABLE public.leads ADD CONSTRAINT leads_estado_dni_check CHECK (((estado_dni IS NULL) OR (estado_dni = ANY (ARRAY['pendiente'::text, 'aprobado'::text, 'rechazado'::text]))));
ALTER TABLE public.leads ADD CONSTRAINT leads_forma_pago_check CHECK (((forma_pago IS NULL) OR (forma_pago = ANY (ARRAY['cuotas'::text, 'anticipo_cuotas'::text, 'contado'::text, 'tarjeta'::text]))));
ALTER TABLE public.leads ADD CONSTRAINT leads_prioridad_check CHECK (((prioridad IS NULL) OR (prioridad = ANY (ARRAY['alta'::text, 'media'::text, 'baja'::text]))));
ALTER TABLE public.seguimientos ADD CONSTRAINT seguimientos_canal_check CHECK ((canal = ANY (ARRAY['instagram'::text, 'whatsapp'::text])));
ALTER TABLE public.seguimientos ADD CONSTRAINT seguimientos_estado_check CHECK ((estado = ANY (ARRAY['enviando'::text, 'enviado'::text, 'fallido'::text])));
ALTER TABLE public.agente_eventos ADD CONSTRAINT agente_eventos_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE SET NULL;
ALTER TABLE public.asignaciones_lead ADD CONSTRAINT asignaciones_lead_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
ALTER TABLE public.asignaciones_lead ADD CONSTRAINT asignaciones_lead_vendedor_id_fkey FOREIGN KEY (vendedor_id) REFERENCES profiles(id);
ALTER TABLE public.avisos_dni ADD CONSTRAINT avisos_dni_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
ALTER TABLE public.dni_eventos ADD CONSTRAINT dni_eventos_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
ALTER TABLE public.dni_resoluciones ADD CONSTRAINT dni_resoluciones_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
ALTER TABLE public.dni_resoluciones ADD CONSTRAINT dni_resoluciones_operador_id_fkey FOREIGN KEY (operador_id) REFERENCES profiles(id);
ALTER TABLE public.dni_tomas ADD CONSTRAINT dni_tomas_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
ALTER TABLE public.dni_tomas ADD CONSTRAINT dni_tomas_tomado_por_fkey FOREIGN KEY (tomado_por) REFERENCES profiles(id);
ALTER TABLE public.historial_cambios ADD CONSTRAINT historial_cambios_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
ALTER TABLE public.historial_cambios ADD CONSTRAINT historial_cambios_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES profiles(id);
ALTER TABLE public.interacciones ADD CONSTRAINT interacciones_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
ALTER TABLE public.interacciones ADD CONSTRAINT interacciones_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES profiles(id);
ALTER TABLE public.leads ADD CONSTRAINT leads_duplicado_de_fkey FOREIGN KEY (duplicado_de) REFERENCES leads(id) ON DELETE SET NULL;
ALTER TABLE public.leads ADD CONSTRAINT leads_vendedor_asignado_fkey FOREIGN KEY (vendedor_asignado) REFERENCES profiles(id);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.push_suscripciones ADD CONSTRAINT push_suscripciones_user_id_fkey FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE;
ALTER TABLE public.seguimientos ADD CONSTRAINT seguimientos_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
ALTER TABLE public.ventas ADD CONSTRAINT ventas_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE;
ALTER TABLE public.ventas ADD CONSTRAINT ventas_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE CASCADE;
ALTER TABLE public.ventas ADD CONSTRAINT ventas_moto_id_fkey FOREIGN KEY (moto_id) REFERENCES inventario_motos(id) ON DELETE SET NULL;
ALTER TABLE public.ventas ADD CONSTRAINT ventas_vendedor_id_fkey FOREIGN KEY (vendedor_id) REFERENCES profiles(id) ON DELETE SET NULL;

-- ---------- Índices ----------
CREATE INDEX agente_eventos_contacto_idx ON public.agente_eventos USING btree (contact_id, created_at DESC);
CREATE INDEX agente_eventos_lead_idx ON public.agente_eventos USING btree (lead_id, created_at DESC);
CREATE INDEX asignaciones_lead_vendedor_idx ON public.asignaciones_lead USING btree (vendedor_id, created_at DESC);
CREATE INDEX idx_clientes_dni ON public.clientes USING btree (dni);
CREATE INDEX idx_leads_created ON public.leads USING btree (created_at DESC);
CREATE INDEX idx_leads_nombre ON public.leads USING gin (to_tsvector('spanish'::regconfig, nombre));
CREATE INDEX idx_leads_vendedor ON public.leads USING btree (vendedor_asignado);
CREATE UNIQUE INDEX leads_manychat_subscriber_id_idx ON public.leads USING btree (manychat_subscriber_id) WHERE (manychat_subscriber_id IS NOT NULL);
CREATE INDEX leads_sendpulse_contact_idx ON public.leads USING btree (sendpulse_contact_id) WHERE (sendpulse_contact_id IS NOT NULL);
CREATE INDEX trgm_idx_leads_telefono ON public.leads USING gin (telefono gin_trgm_ops);
CREATE INDEX trgm_idx_inventario_marca ON public.inventario_motos USING gin (marca gin_trgm_ops);

-- ---------- Funciones ----------
CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $function$
  SELECT COALESCE((SELECT role = 'admin' FROM profiles WHERE id = auth.uid()), false);
$function$;

CREATE FUNCTION public.is_owner_or_admin(lead_vendedor uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $function$
  SELECT public.is_admin() OR lead_vendedor = auth.uid();
$function$;

CREATE FUNCTION public.get_user_role(user_id uuid) RETURNS user_role LANGUAGE sql STABLE SECURITY DEFINER AS $function$
  SELECT role FROM profiles WHERE id = user_id;
$function$;

CREATE FUNCTION public.puede_verificar_dni() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT public.is_admin()
      OR COALESCE((SELECT verifica_dni FROM public.profiles WHERE id = auth.uid()), false);
$function$;

CREATE FUNCTION public.crm_ahora_texto() RETURNS text LANGUAGE sql STABLE SET search_path TO 'public' AS $function$
  SELECT to_char(now() AT TIME ZONE 'America/Argentina/Cordoba', 'DD/MM/YYYY, HH24:MI:SS');
$function$;

CREATE FUNCTION public.crm_clave_telefono(p text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT right(regexp_replace(COALESCE(p, ''), '\D', '', 'g'), 10);
$function$;

CREATE FUNCTION public.crm_formato_monto(p numeric) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT CASE WHEN p IS NULL THEN NULL
              ELSE '$' || replace(to_char(round(p), 'FM999,999,999,990'), ',', '.') END;
$function$;

CREATE FUNCTION public.dni_enmascarar(p_dni text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $function$
  SELECT CASE WHEN COALESCE(p_dni, '') = '' THEN NULL ELSE '***' || right(p_dni, 3) END;
$function$;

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

CREATE FUNCTION public.audit_leads_changes() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $function$
DECLARE
  old_value TEXT;
  new_value TEXT;
  current_user_id UUID;
BEGIN
  SELECT auth.uid() INTO current_user_id;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.nombre IS DISTINCT FROM NEW.nombre THEN
      INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
      VALUES (NEW.id, current_user_id, 'Nombre', OLD.nombre::TEXT, NEW.nombre::TEXT);
    END IF;
    IF OLD.telefono IS DISTINCT FROM NEW.telefono THEN
      INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
      VALUES (NEW.id, current_user_id, 'Teléfono', OLD.telefono::TEXT, NEW.telefono::TEXT);
    END IF;
    IF OLD.email IS DISTINCT FROM NEW.email THEN
      INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
      VALUES (NEW.id, current_user_id, 'Email', OLD.email::TEXT, NEW.email::TEXT);
    END IF;
    IF OLD.modelo_interes IS DISTINCT FROM NEW.modelo_interes THEN
      INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
      VALUES (NEW.id, current_user_id, 'Modelo de Interés', OLD.modelo_interes::TEXT, NEW.modelo_interes::TEXT);
    END IF;
    IF OLD.origen IS DISTINCT FROM NEW.origen THEN
      INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
      VALUES (NEW.id, current_user_id, 'Origen', OLD.origen::TEXT, NEW.origen::TEXT);
    END IF;
    IF OLD.estado IS DISTINCT FROM NEW.estado THEN
      INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
      VALUES (NEW.id, current_user_id, 'Estado', OLD.estado::TEXT, NEW.estado::TEXT);
    END IF;
    IF OLD.vendedor_asignado IS DISTINCT FROM NEW.vendedor_asignado THEN
      SELECT full_name INTO old_value FROM public.profiles WHERE id = OLD.vendedor_asignado;
      SELECT full_name INTO new_value FROM public.profiles WHERE id = NEW.vendedor_asignado;
      INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
      VALUES (NEW.id, current_user_id, 'Vendedor Asignado', COALESCE(old_value, OLD.vendedor_asignado::TEXT), COALESCE(new_value, NEW.vendedor_asignado::TEXT));
    END IF;
    IF OLD.notas IS DISTINCT FROM NEW.notas THEN
      INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
      VALUES (NEW.id, current_user_id, 'Notas', OLD.notas::TEXT, NEW.notas::TEXT);
    END IF;
    IF OLD.presupuesto_estimado IS DISTINCT FROM NEW.presupuesto_estimado THEN
      INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
      VALUES (NEW.id, current_user_id, 'Presupuesto Estimado', OLD.presupuesto_estimado::TEXT, NEW.presupuesto_estimado::TEXT);
    END IF;
    IF OLD.fecha_agenda IS DISTINCT FROM NEW.fecha_agenda THEN
      INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
      VALUES (NEW.id, current_user_id, 'Fecha de Agenda', OLD.fecha_agenda::TEXT, NEW.fecha_agenda::TEXT);
    END IF;
  ELSIF TG_OP = 'INSERT' THEN
    INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_nuevo)
    VALUES (NEW.id, current_user_id, 'Creación de Lead', 'Lead Creado');
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION public.calcular_puntaje_lead(l leads) RETURNS TABLE(puntaje smallint, motivo text) LANGUAGE plpgsql STABLE AS $function$
declare
  humano text := regexp_replace(coalesce(l.notas, ''),
    '(\[[^\]\n]*\]\s*(Bot|Seguimiento automático|CRM:|WhatsApp:|RESCATE|VISITA AGENDADA)[^\n]*|Nuevo contacto vía[^\n]*|Campaña Instagram[^\n]*)', '', 'g');
  txt text := lower(humano || ' ' || coalesce(l.nombre, '') || ' ' || coalesce(l.modelo_interes, '') || ' ' || coalesce(l.anticipo, ''));
  dig int := length(regexp_replace(coalesce(l.telefono, ''), '\D', '', 'g'));
  pago_fuerte boolean := l.forma_pago in ('contado', 'tarjeta') or txt ~ '(contado|efectivo|tarjeta|naranja|visa|master|cordobesa|transferencia)';
  ant boolean := l.forma_pago = 'anticipo_cuotas' or l.anticipo is not null or txt ~ '(anticipo|mitad|entrega de)';
  aprob boolean := l.estado_dni = 'aprobado' or coalesce(l.monto_aprobado, 0) > 0 or txt ~ '(aprobad|aprovad)';
  rech boolean := l.estado_dni = 'rechazado' or l.bcra_resultado = 'no_apto' or txt ~ '(rechaz|no aprueba|no califica|menor de 21|dni menor)';
  neg boolean := lower(coalesce(l.notas, '') || ' ' || coalesce(l.nombre, '')) ~ '(no le interesa|no interesa|no responde|no contesta|\mcaro\M|ya compr|duplicad|numero mal|número mal|telefono mal|teléfono mal|falta (el )?n)';
  ultima timestamptz := greatest(l.created_at, coalesce(l.bot_ultimo_evento_at, l.created_at), coalesce(l.primer_contacto_at, l.created_at));
  dias numeric := extract(epoch from (now() - ultima)) / 86400;
  p int := 30;
  m text[] := '{}';
begin
  if pago_fuerte then p := p + 25; m := array_append(m, 'contado/tarjeta'); end if;
  if ant then p := p + 15; m := array_append(m, 'anticipo'); end if;
  if aprob then p := p + 30; m := array_append(m, 'crédito aprobado'); end if;
  if l.bcra_resultado = 'apto' and not rech then p := p + 5; m := array_append(m, 'BCRA apto'); end if;
  if rech then
    if pago_fuerte or ant or aprob then p := p - 5; m := array_append(m, 'DNI rechazado (tiene alternativa)');
    else p := p - 20; m := array_append(m, 'DNI rechazado'); end if;
  end if;
  if l.modelo_interes ~* '[a-z]{3,}' then p := p + 10; m := array_append(m, 'modelo definido'); end if;
  if l.origen in ('presencial', 'referido', 'whatsapp') then p := p + 10; m := array_append(m, l.origen::text); end if;
  if l.fecha_agenda is not null then p := p + 10; m := array_append(m, 'visita agendada'); end if;
  if l.estado = 'en_negociacion' then p := p + 15; m := array_append(m, 'en negociación'); end if;
  if dig >= 10 then p := p + 10; else p := p - 40; m := array_append(m, 'SIN TELÉFONO VÁLIDO'); end if;
  if neg then p := p - 20; m := array_append(m, 'nota negativa'); end if;
  if dias <= 3 then p := p + 15; m := array_append(m, 'activo hace ≤3 días');
  elsif dias <= 10 then p := p + 8; m := array_append(m, 'activo hace ≤10 días');
  elsif dias > 60 then p := p - 15; m := array_append(m, 'sin actividad +60 días');
  elsif dias > 30 then p := p - 8; m := array_append(m, 'sin actividad +30 días');
  end if;
  puntaje := greatest(0, least(100, p))::smallint;
  motivo := array_to_string(m, ' · ');
  return next;
end;
$function$;

CREATE FUNCTION public.crm_embudo(p_desde timestamp with time zone, p_hasta timestamp with time zone)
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

CREATE FUNCTION public.dni_avisos_pendientes()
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

CREATE FUNCTION public.dni_buscar_lead(p_contact_id text, p_telefono text) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.dni_cola_listar()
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

CREATE FUNCTION public.dni_marcar_avisado_manual(p_resolucion_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.dni_preparar_reintento(p_resolucion_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.dni_registrar_aviso(p_resolucion_id uuid, p_enviado boolean, p_intentos integer, p_error text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_lead UUID;
BEGIN
  UPDATE public.dni_resoluciones
     SET aviso_estado = CASE WHEN p_enviado THEN 'enviado' ELSE 'fallido' END,
         aviso_intentos = aviso_intentos + GREATEST(COALESCE(p_intentos, 1), 0),
         aviso_error = CASE WHEN p_enviado THEN NULL
                            ELSE left(regexp_replace(COALESCE(p_error, 'Error desconocido'), '\d{7,}', '***', 'g'), 300) END,
         aviso_actualizado_at = now()
   WHERE id = p_resolucion_id AND aviso_estado IN ('pendiente', 'fallido', 'desactivado')
  RETURNING lead_id INTO v_lead;
  IF v_lead IS NULL THEN RETURN false; END IF;
  INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
  VALUES (v_lead, NULL, 'Aviso al cliente', NULL,
          CASE WHEN p_enviado THEN 'Enviado por WhatsApp (SendPulse)' ELSE 'No se pudo avisar por WhatsApp' END);
  RETURN true;
END;
$function$;

CREATE FUNCTION public.dni_resolver(p_lead_id uuid, p_intento integer, p_resultado text, p_monto numeric DEFAULT NULL::numeric) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.dni_resueltos_hoy()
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

CREATE FUNCTION public.dni_soltar(p_lead_id uuid) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF auth.uid() IS NULL OR NOT public.puede_verificar_dni() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.dni_tomas WHERE lead_id = p_lead_id AND tomado_por = auth.uid();
  RETURN FOUND;
END;
$function$;

CREATE FUNCTION public.dni_tomar(p_lead_id uuid, p_intento integer) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.dni_webhook_recibido(p_contact_id text, p_telefono text, p_nombre text, p_dni text, p_relacion text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE
  v_dni TEXT := regexp_replace(COALESCE(p_dni, ''), '\D', '', 'g');
  v_rel TEXT := left(COALESCE(NULLIF(btrim(p_relacion), ''), 'titular'), 40);
  v_contact TEXT := NULLIF(btrim(COALESCE(p_contact_id, '')), '');
  v_tel TEXT := NULLIF(btrim(COALESCE(p_telefono, '')), '');
  v_id UUID;
  v_nota TEXT;
  l public.leads;
BEGIN
  IF v_dni !~ '^\d{7,8}$' THEN RAISE EXCEPTION 'DNI_INVALIDO'; END IF;
  IF v_contact IS NULL AND v_tel IS NULL THEN RAISE EXCEPTION 'FALTA_CONTACTO'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('dni_webhook:' || COALESCE(v_contact, public.crm_clave_telefono(v_tel))));
  v_id := public.dni_buscar_lead(v_contact, v_tel);
  v_nota := format('[%s] WhatsApp: DNI %s (%s) enviado para verificar',
                   public.crm_ahora_texto(), public.dni_enmascarar(v_dni), v_rel);
  IF v_id IS NULL THEN
    INSERT INTO public.leads (nombre, telefono, origen, estado, dni, estado_dni, dni_titular_relacion, dni_intentos,
                              sendpulse_contact_id, dni_actualizado_at, notas)
    VALUES (COALESCE(NULLIF(btrim(p_nombre), ''), 'Sin nombre (WhatsApp)'), v_tel, 'whatsapp', 'nuevo', v_dni, 'pendiente',
            v_rel, 1, v_contact, now(), 'Nuevo contacto vía WhatsApp (bot SendPulse)' || E'\n' || v_nota)
    RETURNING id INTO v_id;
    INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
    VALUES (v_id, NULL, 'DNI recibido', NULL, format('Intento 1 (%s)', v_rel));
    RETURN jsonb_build_object('lead_id', v_id, 'is_new', true, 'estado', 'creado');
  END IF;
  SELECT * INTO l FROM public.leads WHERE id = v_id FOR UPDATE;
  IF l.estado_dni = 'pendiente' AND l.dni = v_dni THEN
    IF v_contact IS NOT NULL AND l.sendpulse_contact_id IS DISTINCT FROM v_contact THEN
      UPDATE public.leads SET sendpulse_contact_id = v_contact WHERE id = v_id;
    END IF;
    RETURN jsonb_build_object('lead_id', v_id, 'is_new', false, 'estado', 'ya_pendiente');
  END IF;
  IF l.estado_dni = 'aprobado' THEN
    UPDATE public.leads
       SET notas = concat_ws(E'\n', NULLIF(notas, ''),
                     format('[%s] WhatsApp: llegó otro DNI (%s, %s) pero el lead ya tiene un DNI aprobado. No se cambió el estado.',
                            public.crm_ahora_texto(), public.dni_enmascarar(v_dni), v_rel)),
           sendpulse_contact_id = COALESCE(v_contact, sendpulse_contact_id)
     WHERE id = v_id;
    RETURN jsonb_build_object('lead_id', v_id, 'is_new', false, 'estado', 'ya_aprobado');
  END IF;
  UPDATE public.leads
     SET dni = v_dni, estado_dni = 'pendiente', dni_titular_relacion = v_rel,
         dni_intentos = COALESCE(dni_intentos, 0) + 1,
         sendpulse_contact_id = COALESCE(v_contact, sendpulse_contact_id),
         dni_actualizado_at = now(),
         notas = concat_ws(E'\n', NULLIF(notas, ''), v_nota)
   WHERE id = v_id;
  INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
  VALUES (v_id, NULL, 'DNI recibido', l.estado_dni, format('Intento %s (%s)', COALESCE(l.dni_intentos, 0) + 1, v_rel));
  RETURN jsonb_build_object('lead_id', v_id, 'is_new', false, 'estado', 'actualizado');
END;
$function$;

CREATE FUNCTION public.get_global_stats() RETURNS json LANGUAGE sql STABLE SECURITY DEFINER AS $function$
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

CREATE FUNCTION public.get_vendor_activity(vendor_id uuid, desde timestamp with time zone DEFAULT (now() - '30 days'::interval)) RETURNS json LANGUAGE sql STABLE SECURITY DEFINER AS $function$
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

CREATE FUNCTION public.get_vendor_stats(vendor_id uuid) RETURNS json LANGUAGE sql STABLE SECURITY DEFINER AS $function$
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

CREATE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $function$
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

CREATE FUNCTION public.interacciones_marcar_primer_contacto() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  UPDATE public.leads
     SET primer_contacto_at = COALESCE(NEW.fecha, now())
   WHERE id = NEW.lead_id AND primer_contacto_at IS NULL;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION public.leads_asignar_al_aprobar() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.leads_aviso_dni() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.leads_aviso_push() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.leads_caliente_atendido_por_estado() RETURNS trigger LANGUAGE plpgsql AS $function$
begin
  if new.caliente_at is not null and new.caliente_atendido_at is null
     and old.estado = 'nuevo' and new.estado is distinct from 'nuevo' then
    new.caliente_atendido_at := now();
  end if;
  return new;
end;
$function$;

CREATE FUNCTION public.leads_marcar_caliente() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.leads_marcar_primer_contacto() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF NEW.primer_contacto_at IS NULL AND OLD.estado = 'nuevo' AND NEW.estado <> 'nuevo' THEN
    NEW.primer_contacto_at := now();
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION public.leads_prioridad_alta() RETURNS trigger LANGUAGE plpgsql AS $function$
begin
  if new.estado not in ('venta_cerrada', 'perdido')
     and (tg_op = 'INSERT' or new.caliente_at is not null or new.estado_dni = 'aprobado' or new.bcra_resultado = 'apto') then
    new.prioridad := 'alta';
  end if;
  return new;
end;
$function$;

CREATE FUNCTION public.leads_proximo_paso() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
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
$function$;

CREATE FUNCTION public.leads_puntaje_trigger() RETURNS trigger LANGUAGE plpgsql AS $function$
declare r record;
begin
  select * into r from public.calcular_puntaje_lead(new);
  new.puntaje_compra := r.puntaje;
  new.puntaje_motivo := r.motivo;
  return new;
end;
$function$;

CREATE FUNCTION public.leads_registrar_asignacion_caliente() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  INSERT INTO public.asignaciones_lead (lead_id, vendedor_id, motivo) VALUES (NEW.id, NEW.vendedor_asignado, 'lead_caliente');
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.leads_registrar_evento_agente() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare
  partes text[] := '{}';
  canal text := case when new.origen::text in ('whatsapp', 'instagram') then new.origen::text end;
begin
  if tg_op = 'INSERT' then
    partes := array_append(partes, 'Nuevo lead');
  end if;
  if new.forma_pago is distinct from (case when tg_op = 'UPDATE' then old.forma_pago end) and new.forma_pago is not null then
    partes := array_append(partes, 'Forma de pago: ' || new.forma_pago::text);
  end if;
  if coalesce(new.modelo_interes, '') <> '' and new.modelo_interes is distinct from (case when tg_op = 'UPDATE' then old.modelo_interes end) then
    partes := array_append(partes, 'Moto: ' || new.modelo_interes);
  end if;
  if new.dni is distinct from (case when tg_op = 'UPDATE' then old.dni end) and new.dni is not null then
    partes := array_append(partes, 'Mandó DNI');
  end if;
  if new.bcra_resultado is distinct from (case when tg_op = 'UPDATE' then old.bcra_resultado end) and new.bcra_resultado is not null then
    partes := array_append(partes, 'Precalificación: ' || new.bcra_resultado);
  end if;
  if new.caliente_at is not null and (tg_op = 'INSERT' or old.caliente_at is null or new.caliente_at is distinct from old.caliente_at) then
    partes := array_append(partes, case when new.caliente_motivo = 'asesor' then 'Pidió hablar con un asesor' else 'Listo para comprar' end);
  end if;
  if tg_op = 'UPDATE' and coalesce(new.notas, '') ~* 'dejó la conversación sin terminar' and coalesce(old.notas, '') !~* 'dejó la conversación sin terminar' then
    partes := array_append(partes, 'Dejó la conversación sin terminar');
  end if;
  if array_length(partes, 1) > 0 then
    insert into public.agente_eventos (canal, tipo, autor, contact_id, telefono, nombre, lead_id, texto)
    values (canal, 'dato', case when auth.uid() is null then 'agente' else 'humano' end, new.sendpulse_contact_id, new.telefono, new.nombre, new.id, array_to_string(partes, ' · '));
  end if;
  return null;
exception when others then
  return null;
end;
$function$;

CREATE FUNCTION public.leads_registrar_evento_dni() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  BEGIN
    IF TG_OP = 'INSERT' THEN
      IF NEW.estado_dni = 'pendiente' THEN
        INSERT INTO public.dni_eventos (lead_id, tipo, intento, relacion)
        VALUES (NEW.id, 'enviado', NEW.dni_intentos, NEW.dni_titular_relacion);
      END IF;
    ELSIF NEW.estado_dni = 'pendiente'
          AND (OLD.estado_dni IS DISTINCT FROM 'pendiente' OR NEW.dni_intentos IS DISTINCT FROM OLD.dni_intentos) THEN
      INSERT INTO public.dni_eventos (lead_id, tipo, intento, relacion)
      VALUES (NEW.id, 'enviado', NEW.dni_intentos, NEW.dni_titular_relacion);
    ELSIF NEW.estado_dni IN ('aprobado', 'rechazado') AND OLD.estado_dni IS DISTINCT FROM NEW.estado_dni THEN
      INSERT INTO public.dni_eventos (lead_id, tipo, intento, relacion)
      VALUES (NEW.id, NEW.estado_dni, NEW.dni_intentos, NEW.dni_titular_relacion);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'evento de DNI no registrado (%)', SQLSTATE;
  END;
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.leads_reloj_abandono() RETURNS trigger LANGUAGE plpgsql AS $function$
begin
  if new.bot_ultimo_evento_at is null and coalesce(new.notas, '') like '%sin terminar la calificación%' then
    new.bot_ultimo_evento_at := coalesce(new.created_at, now()) - interval '4 hours';
  end if;
  return new;
end;
$function$;

CREATE FUNCTION public.leads_vincular_eventos() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.metricas_dni(p_desde date, p_hasta date)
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

CREATE FUNCTION public.recalcular_puntajes() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
declare n integer;
begin
  update public.leads l
  set puntaje_compra = r.puntaje, puntaje_motivo = r.motivo
  from public.leads x
  cross join lateral public.calcular_puntaje_lead(x) r
  where l.id = x.id
    and (l.puntaje_compra is distinct from r.puntaje or l.puntaje_motivo is distinct from r.motivo);
  get diagnostics n = row_count;
  return n;
end;
$function$;

CREATE FUNCTION public.registrar_venta(p_lead_id uuid, p_precio numeric, p_metodo_pago text DEFAULT NULL::text, p_moto_id uuid DEFAULT NULL::uuid, p_modelo text DEFAULT NULL::text, p_fecha timestamp with time zone DEFAULT now(), p_notas text DEFAULT NULL::text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.ventas_completar_cliente() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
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

CREATE FUNCTION public.tocar_updated_at() RETURNS trigger LANGUAGE plpgsql AS $function$
BEGIN NEW.updated_at := now(); RETURN NEW; END;
$function$;

-- ---------- Permisos de ejecución (como en producción) ----------
REVOKE EXECUTE ON FUNCTION public.asignacion_siguiente_vendedor(), public.crm_ahora_texto(), public.crm_clave_telefono(text),
  public.crm_flag(text), public.crm_formato_monto(numeric), public.crm_numero(text, numeric), public.dni_buscar_lead(text, text),
  public.dni_enmascarar(text), public.dni_registrar_aviso(uuid, boolean, integer, text),
  public.dni_webhook_recibido(text, text, text, text, text), public.leads_asignar_al_aprobar(), public.leads_marcar_caliente(),
  public.leads_registrar_asignacion_caliente(), public.leads_registrar_evento_dni(), public.recalcular_puntajes()
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.crm_embudo(timestamptz, timestamptz), public.dni_avisos_pendientes(), public.dni_cola_listar(),
  public.dni_marcar_avisado_manual(uuid), public.dni_preparar_reintento(uuid), public.dni_resolver(uuid, integer, text, numeric),
  public.dni_resueltos_hoy(), public.dni_soltar(uuid), public.dni_tomar(uuid, integer), public.metricas_dni(date, date),
  public.puede_verificar_dni(), public.registrar_venta(uuid, numeric, text, uuid, text, timestamptz, text)
  FROM PUBLIC, anon;

-- ---------- RLS y políticas ----------
ALTER TABLE public.agente_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.anuncios_meta ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asignaciones_lead ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.avisos_dni ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuracion_web ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dni_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dni_resoluciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dni_tomas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.historial_cambios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.interacciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventario_motos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_suscripciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.secretos_internos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seguimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sorteo_participantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usados_exclusivos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ventas ENABLE ROW LEVEL SECURITY;
CREATE POLICY agente_eventos_admin_select ON public.agente_eventos AS PERMISSIVE FOR SELECT TO public USING (is_admin());
CREATE POLICY agente_eventos_vendedor_select ON public.agente_eventos AS PERMISSIVE FOR SELECT TO public USING ((EXISTS ( SELECT 1 FROM leads l WHERE ((l.id = agente_eventos.lead_id) AND (l.vendedor_asignado = auth.uid())))));
CREATE POLICY anuncios_meta_select ON public.anuncios_meta AS PERMISSIVE FOR SELECT TO public USING (is_admin());
CREATE POLICY asignaciones_lead_leer ON public.asignaciones_lead AS PERMISSIVE FOR SELECT TO authenticated USING ((is_admin() OR (vendedor_id = auth.uid())));
CREATE POLICY clientes_admin_all ON public.clientes AS PERMISSIVE FOR ALL TO public USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY clientes_empleado_insert ON public.clientes AS PERMISSIVE FOR INSERT TO public WITH CHECK (true);
CREATE POLICY clientes_empleado_select ON public.clientes AS PERMISSIVE FOR SELECT TO public USING (((EXISTS ( SELECT 1 FROM ventas WHERE ((ventas.cliente_id = clientes.id) AND (ventas.vendedor_id = auth.uid())))) OR (EXISTS ( SELECT 1 FROM leads WHERE ((leads.email = clientes.email) AND (leads.vendedor_asignado = auth.uid())))) OR (EXISTS ( SELECT 1 FROM leads WHERE ((leads.telefono = clientes.telefono) AND (leads.vendedor_asignado = auth.uid()))))));
CREATE POLICY config_web_admin_all ON public.configuracion_web AS PERMISSIVE FOR ALL TO public USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY config_web_public_select ON public.configuracion_web AS PERMISSIVE FOR SELECT TO public USING (true);
CREATE POLICY crm_config_admin_cambiar ON public.crm_config AS PERMISSIVE FOR UPDATE TO authenticated USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY crm_config_admin_insertar ON public.crm_config AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (is_admin());
CREATE POLICY crm_config_leer ON public.crm_config AS PERMISSIVE FOR SELECT TO authenticated USING (true);
CREATE POLICY dni_eventos_admin_leer ON public.dni_eventos AS PERMISSIVE FOR SELECT TO authenticated USING (is_admin());
CREATE POLICY dni_resoluciones_leer ON public.dni_resoluciones AS PERMISSIVE FOR SELECT TO authenticated USING ((is_admin() OR (operador_id = auth.uid()) OR (EXISTS ( SELECT 1 FROM leads l WHERE ((l.id = dni_resoluciones.lead_id) AND (l.vendedor_asignado = auth.uid()))))));
CREATE POLICY historial_admin_all ON public.historial_cambios AS PERMISSIVE FOR ALL TO public USING (is_admin());
CREATE POLICY historial_vendor_insert ON public.historial_cambios AS PERMISSIVE FOR INSERT TO public WITH CHECK ((usuario_id = auth.uid()));
CREATE POLICY historial_vendor_select ON public.historial_cambios AS PERMISSIVE FOR SELECT TO public USING ((usuario_id = auth.uid()));
CREATE POLICY interacciones_admin_all ON public.interacciones AS PERMISSIVE FOR ALL TO public USING (is_admin());
CREATE POLICY interacciones_vendor_insert ON public.interacciones AS PERMISSIVE FOR INSERT TO public WITH CHECK (((usuario_id = auth.uid()) AND (EXISTS ( SELECT 1 FROM leads WHERE ((leads.id = interacciones.lead_id) AND (leads.vendedor_asignado = auth.uid()))))));
CREATE POLICY interacciones_vendor_select ON public.interacciones AS PERMISSIVE FOR SELECT TO public USING ((EXISTS ( SELECT 1 FROM leads WHERE ((leads.id = interacciones.lead_id) AND (leads.vendedor_asignado = auth.uid())))));
CREATE POLICY inventario_admin_all ON public.inventario_motos AS PERMISSIVE FOR ALL TO public USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY inventario_empleado_select ON public.inventario_motos AS PERMISSIVE FOR SELECT TO authenticated USING (true);
CREATE POLICY inventario_public_select ON public.inventario_motos AS PERMISSIVE FOR SELECT TO anon USING (((visible_web IS NOT FALSE) AND (estado = 'disponible'::inventario_estado)));
CREATE POLICY inventario_select ON public.inventario_motos AS PERMISSIVE FOR SELECT TO public USING ((auth.uid() IS NOT NULL));
CREATE POLICY leads_admin_all ON public.leads AS PERMISSIVE FOR ALL TO public USING (is_admin());
CREATE POLICY leads_vendor_insert ON public.leads AS PERMISSIVE FOR INSERT TO public WITH CHECK ((vendedor_asignado = auth.uid()));
CREATE POLICY leads_vendor_select ON public.leads AS PERMISSIVE FOR SELECT TO public USING ((vendedor_asignado = auth.uid()));
CREATE POLICY leads_vendor_update ON public.leads AS PERMISSIVE FOR UPDATE TO public USING ((vendedor_asignado = auth.uid()));
CREATE POLICY profiles_admin_delete ON public.profiles AS PERMISSIVE FOR DELETE TO public USING (is_admin());
CREATE POLICY profiles_admin_insert ON public.profiles AS PERMISSIVE FOR INSERT TO public WITH CHECK (is_admin());
CREATE POLICY profiles_admin_select ON public.profiles AS PERMISSIVE FOR SELECT TO public USING (is_admin());
CREATE POLICY profiles_admin_update ON public.profiles AS PERMISSIVE FOR UPDATE TO public USING (is_admin());
CREATE POLICY profiles_all_select_basic ON public.profiles AS PERMISSIVE FOR SELECT TO public USING ((auth.uid() IS NOT NULL));
CREATE POLICY profiles_self_select ON public.profiles AS PERMISSIVE FOR SELECT TO public USING ((id = auth.uid()));
CREATE POLICY push_propias_alta ON public.push_suscripciones AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((user_id = auth.uid()));
CREATE POLICY push_propias_baja ON public.push_suscripciones AS PERMISSIVE FOR DELETE TO authenticated USING ((user_id = auth.uid()));
CREATE POLICY push_propias_cambio ON public.push_suscripciones AS PERMISSIVE FOR UPDATE TO authenticated USING ((user_id = auth.uid())) WITH CHECK ((user_id = auth.uid()));
CREATE POLICY push_propias_ver ON public.push_suscripciones AS PERMISSIVE FOR SELECT TO authenticated USING ((user_id = auth.uid()));
CREATE POLICY seguimientos_leer ON public.seguimientos AS PERMISSIVE FOR SELECT TO authenticated USING ((is_admin() OR (EXISTS ( SELECT 1 FROM leads l WHERE ((l.id = seguimientos.lead_id) AND (l.vendedor_asignado = auth.uid()))))));
CREATE POLICY sorteo_admin_all ON public.sorteo_participantes AS PERMISSIVE FOR ALL TO authenticated USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY usados_admin_all ON public.usados_exclusivos AS PERMISSIVE FOR ALL TO authenticated USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY usados_crm_select ON public.usados_exclusivos AS PERMISSIVE FOR SELECT TO authenticated USING (true);
CREATE POLICY usados_web_select ON public.usados_exclusivos AS PERMISSIVE FOR SELECT TO anon USING ((visible_web AND (estado = ANY (ARRAY['disponible'::text, 'reservado'::text]))));
CREATE POLICY ventas_admin_all ON public.ventas AS PERMISSIVE FOR ALL TO public USING (is_admin()) WITH CHECK (is_admin());
CREATE POLICY ventas_empleado_all ON public.ventas AS PERMISSIVE FOR ALL TO public USING ((vendedor_id = auth.uid())) WITH CHECK ((vendedor_id = auth.uid()));
CREATE POLICY ventas_vendor_insert ON public.ventas AS PERMISSIVE FOR INSERT TO public WITH CHECK ((vendedor_id = auth.uid()));
CREATE POLICY ventas_vendor_select ON public.ventas AS PERMISSIVE FOR SELECT TO public USING ((vendedor_id = auth.uid()));

-- ---------- Triggers ----------
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION handle_new_user();
CREATE TRIGGER trigger_clientes_updated_at BEFORE UPDATE ON public.clientes FOR EACH ROW EXECUTE FUNCTION tocar_updated_at();
CREATE TRIGGER trg_interacciones_primer_contacto AFTER INSERT ON public.interacciones FOR EACH ROW EXECUTE FUNCTION interacciones_marcar_primer_contacto();
CREATE TRIGGER trigger_inventario_motos_updated_at BEFORE UPDATE ON public.inventario_motos FOR EACH ROW EXECUTE FUNCTION tocar_updated_at();
CREATE TRIGGER leads_puntaje BEFORE INSERT OR UPDATE OF nombre, telefono, notas, modelo_interes, origen, estado, forma_pago, anticipo, estado_dni, monto_aprobado, bcra_resultado, fecha_agenda, bot_ultimo_evento_at ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_puntaje_trigger();
CREATE TRIGGER leads_reloj_abandono BEFORE INSERT ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_reloj_abandono();
CREATE TRIGGER trg_audit_leads_changes AFTER INSERT OR UPDATE ON public.leads FOR EACH ROW EXECUTE FUNCTION audit_leads_changes();
CREATE TRIGGER trg_leads_asignar_al_aprobar BEFORE UPDATE OF estado_dni ON public.leads FOR EACH ROW WHEN (((new.estado_dni = 'aprobado'::text) AND (old.estado_dni IS DISTINCT FROM 'aprobado'::text) AND (new.vendedor_asignado IS NULL))) EXECUTE FUNCTION leads_asignar_al_aprobar();
CREATE TRIGGER trg_leads_aviso_dni AFTER INSERT OR UPDATE OF bcra_resultado, dni, estado_dni ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_aviso_dni();
CREATE TRIGGER trg_leads_aviso_push AFTER INSERT OR UPDATE OF caliente_at, vendedor_asignado ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_aviso_push();
CREATE TRIGGER trg_leads_caliente_atendido_por_estado BEFORE UPDATE OF estado ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_caliente_atendido_por_estado();
CREATE TRIGGER trg_leads_evento_agente AFTER INSERT OR UPDATE OF forma_pago, modelo_interes, dni, bcra_resultado, caliente_at, notas ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_registrar_evento_agente();
CREATE TRIGGER trg_leads_eventos_dni AFTER INSERT OR UPDATE OF estado_dni, dni_intentos ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_registrar_evento_dni();
CREATE TRIGGER trg_leads_marcar_caliente BEFORE INSERT OR UPDATE OF forma_pago, bcra_resultado, notas ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_marcar_caliente();
CREATE TRIGGER trg_leads_primer_contacto BEFORE UPDATE OF estado ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_marcar_primer_contacto();
CREATE TRIGGER trg_leads_prioridad_alta BEFORE INSERT OR UPDATE ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_prioridad_alta();
CREATE TRIGGER trg_leads_proximo_paso BEFORE UPDATE OF estado, caliente_atendido_at ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_proximo_paso();
CREATE TRIGGER trg_leads_registrar_asignacion_caliente AFTER INSERT ON public.leads FOR EACH ROW WHEN (((new.caliente_at IS NOT NULL) AND (new.vendedor_asignado IS NOT NULL))) EXECUTE FUNCTION leads_registrar_asignacion_caliente();
CREATE TRIGGER trg_leads_vincular_eventos AFTER INSERT OR UPDATE OF sendpulse_contact_id ON public.leads FOR EACH ROW EXECUTE FUNCTION leads_vincular_eventos();
CREATE TRIGGER trigger_leads_updated_at BEFORE UPDATE ON public.leads FOR EACH ROW EXECUTE FUNCTION tocar_updated_at();
CREATE TRIGGER usados_exclusivos_touch BEFORE UPDATE ON public.usados_exclusivos FOR EACH ROW EXECUTE FUNCTION tocar_updated_at();
CREATE TRIGGER trg_ventas_completar_cliente BEFORE INSERT ON public.ventas FOR EACH ROW EXECUTE FUNCTION ventas_completar_cliente();
CREATE TRIGGER trigger_ventas_updated_at BEFORE UPDATE ON public.ventas FOR EACH ROW EXECUTE FUNCTION tocar_updated_at();

-- ---------- Vistas ----------
CREATE VIEW public.calidad_anuncios_detalle WITH (security_invoker=true) AS
  WITH origen AS (
    SELECT DISTINCT ON (e.contact_id) e.contact_id, e.canal, e.anuncio_id, e.anuncio_titulo, e.ctwa_clid, e.created_at
      FROM agente_eventos e
     WHERE e.anuncio_id IS NOT NULL AND e.contact_id IS NOT NULL
     ORDER BY e.contact_id, e.created_at
  )
  SELECT o.contact_id, o.canal, o.anuncio_id, COALESCE(a.nombre, o.anuncio_titulo, o.anuncio_id) AS anuncio, o.ctwa_clid,
         o.created_at AS llego_at, l.id AS lead_id, l.estado, l.prioridad, l.forma_pago, l.estado_dni, l.bcra_resultado,
         l.fecha_agenda, l.caliente_at
    FROM origen o
    LEFT JOIN anuncios_meta a ON a.id = o.anuncio_id
    LEFT JOIN LATERAL (SELECT l_1.* FROM leads l_1 WHERE l_1.sendpulse_contact_id = o.contact_id AND l_1.duplicado_de IS NULL
                        ORDER BY l_1.created_at DESC LIMIT 1) l ON true;

-- Valores de crm_config que existen en producción y usan las funciones.
INSERT INTO public.crm_config (clave, valor) VALUES
  ('cola_dni_activa', 'true'), ('aviso_sendpulse_activo', 'true'), ('asignacion_automatica_activa', 'true'),
  ('toma_expira_minutos', '5'), ('push_url', '"https://ejemplo.supabase.co/functions/v1/enviar-push"');

SET check_function_bodies = on;
