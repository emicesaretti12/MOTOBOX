-- =====================================================================================================
-- 038 · Kyrios multicuenta: un sistema, muchas concesionarias.
--
-- * Motobox pasa a ser la primera cuenta (id fijo) y todo lo que ya existe queda en ella.
-- * Cada tabla de negocio suma cuenta_id. Una política RESTRICTIVA por tabla hace que un usuario
--   logueado solo vea y toque filas de su cuenta, sin reescribir las políticas que ya había
--   (las restrictivas se suman con AND a las permisivas de siempre).
-- * Las funciones SECURITY DEFINER saltean RLS: las que leen datos filtran por cuenta a mano.
-- * Sin usuario logueado (edge functions con clave de servicio, cron, web pública) la cuenta por
--   defecto es Motobox: lo que hoy anda sigue igual. Las conexiones nuevas mandan cuenta_id explícito.
-- * Registro abierto: handle_new_user ya no confía en datos que manda el usuario. Quien se registra
--   solo, crea su concesionaria con crear_cuenta() y queda como admin de ESA cuenta.
-- =====================================================================================================

-- ---------- 1. Cuentas ----------
CREATE TABLE public.cuentas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre TEXT NOT NULL CHECK (length(btrim(nombre)) BETWEEN 2 AND 80),
  slug TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) BETWEEN 3 AND 40),
  rubro TEXT NOT NULL DEFAULT 'motos' CHECK (rubro IN ('motos', 'autos', 'motos_y_autos')),
  ciudad TEXT CHECK (length(ciudad) <= 80),
  telefono TEXT CHECK (length(telefono) <= 30),
  sitio_web TEXT CHECK (length(sitio_web) <= 200),
  logo_url TEXT CHECK (length(logo_url) <= 500),
  color TEXT NOT NULL DEFAULT '#1F5BFF' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  plan TEXT NOT NULL DEFAULT 'prueba' CHECK (plan IN ('prueba', 'inicial', 'pro', 'legado')),
  estado TEXT NOT NULL DEFAULT 'configurando' CHECK (estado IN ('configurando', 'activa', 'suspendida')),
  -- Asistente de alta: paso -> fecha en que quedó listo ({"datos": "...", "meta": "...", ...}).
  pasos JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Secciones del CRM habilitadas (claves de src/lib/modulos.js).
  modulos TEXT[] NOT NULL DEFAULT ARRAY['hoy', 'chats', 'leads', 'agenda', 'ventas', 'stock', 'clientes', 'reportes'],
  prueba_hasta TIMESTAMPTZ DEFAULT (now() + INTERVAL '14 days'),
  creada_por UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.cuentas (id, nombre, slug, rubro, ciudad, plan, estado, prueba_hasta, modulos, pasos)
VALUES ('4d6f746f-626f-4000-8000-000000000001', 'Motobox', 'motobox', 'motos', 'Córdoba', 'legado', 'activa', NULL,
        ARRAY['hoy', 'chats', 'leads', 'agenda', 'ventas', 'stock', 'clientes', 'reportes', 'calculadora',
              'dni', 'metricas', 'usados', 'web', 'sorteo'],
        jsonb_build_object('datos', now(), 'meta', now(), 'sendpulse', now(), 'plantilla', now()));

CREATE FUNCTION public.cuenta_legado() RETURNS UUID LANGUAGE sql IMMUTABLE AS
$$ SELECT '4d6f746f-626f-4000-8000-000000000001'::uuid $$;

-- ---------- 2. Usuarios: cada perfil pertenece a una cuenta ----------
ALTER TABLE public.profiles
  ADD COLUMN cuenta_id UUID NOT NULL DEFAULT '4d6f746f-626f-4000-8000-000000000001' REFERENCES public.cuentas(id) ON DELETE CASCADE;
-- El dueño que se registra con email no tiene por qué cargar DNI (el DNI sigue siendo el usuario de los vendedores).
ALTER TABLE public.profiles ALTER COLUMN dni DROP NOT NULL;
CREATE INDEX profiles_cuenta_idx ON public.profiles (cuenta_id);

CREATE FUNCTION public.mi_cuenta() RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT cuenta_id FROM public.profiles WHERE id = auth.uid() $$;

-- La cuenta con la que trabaja la operación: con usuario logueado, la suya (o NULL si todavía no tiene);
-- sin usuario (clave de servicio, cron, visitante de la web), Motobox.
CREATE FUNCTION public.cuenta_actual() RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT CASE WHEN auth.uid() IS NULL THEN public.cuenta_legado() ELSE public.mi_cuenta() END $$;

ALTER TABLE public.profiles ALTER COLUMN cuenta_id SET DEFAULT public.cuenta_actual();

-- ---------- 3. cuenta_id en todas las tablas de negocio + aislamiento ----------
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads', 'clientes', 'inventario_motos', 'ventas', 'interacciones', 'historial_cambios',
                           'asignaciones_lead', 'agente_eventos', 'anuncios_meta', 'avisos_dni', 'configuracion_web',
                           'crm_config', 'dni_eventos', 'dni_resoluciones', 'dni_tomas', 'push_suscripciones',
                           'seguimientos', 'sorteo_participantes', 'usados_exclusivos'] LOOP
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN cuenta_id UUID NOT NULL DEFAULT %L REFERENCES public.cuentas(id) ON DELETE CASCADE',
                   t, '4d6f746f-626f-4000-8000-000000000001');
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN cuenta_id SET DEFAULT public.cuenta_actual()', t);
    EXECUTE format('CREATE INDEX %I ON public.%I (cuenta_id)', t || '_cuenta_idx', t);
    EXECUTE format('CREATE POLICY kyrios_misma_cuenta ON public.%I AS RESTRICTIVE FOR ALL TO authenticated '
                   'USING (cuenta_id = (SELECT public.mi_cuenta())) WITH CHECK (cuenta_id = (SELECT public.mi_cuenta()))', t);
  END LOOP;
END $$;

CREATE POLICY kyrios_misma_cuenta ON public.profiles AS RESTRICTIVE FOR ALL TO authenticated
  USING (cuenta_id = (SELECT public.mi_cuenta())) WITH CHECK (cuenta_id = (SELECT public.mi_cuenta()));

CREATE INDEX leads_cuenta_creado_idx ON public.leads (cuenta_id, created_at DESC);

-- La web pública (motoboxcordoba.com) lee el stock sin usuario: sigue viendo solo lo de Motobox,
-- aunque otras cuentas carguen el suyo. Cuando otras cuentas tengan catálogo público, esto pasa a filtrarse por pedido.
CREATE POLICY kyrios_web_motobox ON public.inventario_motos AS RESTRICTIVE FOR SELECT TO anon USING (cuenta_id = public.cuenta_legado());
CREATE POLICY kyrios_web_motobox ON public.usados_exclusivos AS RESTRICTIVE FOR SELECT TO anon USING (cuenta_id = public.cuenta_legado());
CREATE POLICY kyrios_web_motobox ON public.configuracion_web AS RESTRICTIVE FOR SELECT TO anon USING (cuenta_id = public.cuenta_legado());

-- Claves que eran únicas en todo el sistema pasan a ser únicas por cuenta.
ALTER TABLE public.crm_config DROP CONSTRAINT crm_config_pkey, ADD PRIMARY KEY (cuenta_id, clave);
ALTER TABLE public.clientes DROP CONSTRAINT clientes_dni_key, ADD CONSTRAINT clientes_cuenta_dni_key UNIQUE (cuenta_id, dni);
DROP INDEX public.leads_manychat_subscriber_id_idx;
CREATE UNIQUE INDEX leads_manychat_subscriber_id_idx ON public.leads (cuenta_id, manychat_subscriber_id) WHERE manychat_subscriber_id IS NOT NULL;
-- configuracion_web era una sola fila (id = 1, la de Motobox). Ahora una por cuenta.
ALTER TABLE public.configuracion_web DROP CONSTRAINT configuracion_web_id_check;
CREATE SEQUENCE public.configuracion_web_id_seq START 100 OWNED BY public.configuracion_web.id;
ALTER TABLE public.configuracion_web ALTER COLUMN id SET DEFAULT nextval('public.configuracion_web_id_seq');
ALTER TABLE public.configuracion_web ADD CONSTRAINT configuracion_web_cuenta_key UNIQUE (cuenta_id);

-- Las filas que cuelgan de un lead siempre quedan en la cuenta del lead (aunque las escriba una función o un webhook).
CREATE FUNCTION public.kyrios_cuenta_del_lead() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v UUID;
BEGIN
  IF NEW.lead_id IS NOT NULL THEN
    SELECT cuenta_id INTO v FROM public.leads WHERE id = NEW.lead_id;
    IF v IS NOT NULL THEN NEW.cuenta_id := v; END IF;
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['interacciones', 'historial_cambios', 'asignaciones_lead', 'agente_eventos', 'avisos_dni',
                           'dni_eventos', 'dni_resoluciones', 'dni_tomas', 'seguimientos', 'ventas'] LOOP
    -- "a_" para que corra antes que los demás triggers BEFORE de la tabla (van en orden alfabético).
    EXECUTE format('CREATE TRIGGER a_kyrios_cuenta BEFORE INSERT OR UPDATE OF lead_id ON public.%I '
                   'FOR EACH ROW EXECUTE FUNCTION public.kyrios_cuenta_del_lead()', t);
  END LOOP;
END $$;

-- Un lead solo puede quedar asignado a alguien de su misma cuenta. "zz_" para revisar después de la asignación automática.
CREATE FUNCTION public.kyrios_validar_lead() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.vendedor_asignado IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.vendedor_asignado AND cuenta_id = NEW.cuenta_id) THEN
    RAISE EXCEPTION 'VENDEDOR_DE_OTRA_CUENTA' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER zz_kyrios_validar BEFORE INSERT OR UPDATE OF vendedor_asignado, cuenta_id ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.kyrios_validar_lead();

CREATE FUNCTION public.kyrios_validar_venta() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.vendedor_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.vendedor_id AND cuenta_id = NEW.cuenta_id)
     OR NEW.moto_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.inventario_motos WHERE id = NEW.moto_id AND cuenta_id = NEW.cuenta_id)
     OR NEW.cliente_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.clientes WHERE id = NEW.cliente_id AND cuenta_id = NEW.cuenta_id) THEN
    RAISE EXCEPTION 'DATOS_DE_OTRA_CUENTA' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER zz_kyrios_validar BEFORE INSERT OR UPDATE ON public.ventas
  FOR EACH ROW EXECUTE FUNCTION public.kyrios_validar_venta();

-- ---------- 4. Conexiones (Meta, SendPulse), secretos y plantillas ----------
CREATE TABLE public.cuenta_conexiones (
  cuenta_id UUID NOT NULL DEFAULT public.cuenta_actual() REFERENCES public.cuentas(id) ON DELETE CASCADE,
  proveedor TEXT NOT NULL CHECK (proveedor IN ('meta', 'sendpulse')),
  estado TEXT NOT NULL DEFAULT 'conectada' CHECK (estado IN ('conectada', 'error', 'desconectada')),
  -- Solo datos que se pueden mostrar: nombres e ids de cuentas publicitarias, páginas, bots y la elección del cliente.
  datos JSONB NOT NULL DEFAULT '{}'::jsonb,
  error TEXT CHECK (length(error) <= 500),
  conectada_por UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  conectada_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (cuenta_id, proveedor)
);
ALTER TABLE public.cuenta_conexiones ENABLE ROW LEVEL SECURITY;
CREATE POLICY conexiones_leer ON public.cuenta_conexiones FOR SELECT TO authenticated USING (true);
CREATE POLICY kyrios_misma_cuenta ON public.cuenta_conexiones AS RESTRICTIVE FOR ALL TO authenticated
  USING (cuenta_id = (SELECT public.mi_cuenta())) WITH CHECK (cuenta_id = (SELECT public.mi_cuenta()));
-- Se escriben solo desde las edge functions de conexión (validan contra Meta / SendPulse).
REVOKE INSERT, UPDATE, DELETE ON public.cuenta_conexiones FROM anon, authenticated;
REVOKE ALL ON public.cuenta_conexiones FROM anon;

-- Tokens de Meta, credenciales de SendPulse y la clave del webhook de entrada. Nunca salen al navegador.
CREATE TABLE public.cuenta_secretos (
  cuenta_id UUID NOT NULL REFERENCES public.cuentas(id) ON DELETE CASCADE,
  proveedor TEXT NOT NULL CHECK (proveedor IN ('meta', 'sendpulse', 'entrada')),
  valor TEXT NOT NULL,
  expira_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (cuenta_id, proveedor)
);
ALTER TABLE public.cuenta_secretos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cuenta_secretos FROM anon, authenticated;
CREATE UNIQUE INDEX cuenta_secretos_entrada_idx ON public.cuenta_secretos (valor) WHERE proveedor = 'entrada';

CREATE TABLE public.plantillas (
  id TEXT PRIMARY KEY CHECK (id ~ '^[a-z0-9-]{3,60}$'),
  tipo TEXT NOT NULL CHECK (tipo IN ('sendpulse_flujo', 'meta_campana', 'mensajes')),
  nombre TEXT NOT NULL,
  descripcion TEXT,
  rubros TEXT[] NOT NULL DEFAULT ARRAY['motos', 'autos', 'motos_y_autos'],
  datos JSONB NOT NULL DEFAULT '{}'::jsonb,
  orden SMALLINT NOT NULL DEFAULT 0,
  activa BOOLEAN NOT NULL DEFAULT true
);
ALTER TABLE public.plantillas ENABLE ROW LEVEL SECURITY;
CREATE POLICY plantillas_leer ON public.plantillas FOR SELECT TO authenticated USING (activa);
REVOKE INSERT, UPDATE, DELETE ON public.plantillas FROM anon, authenticated;
REVOKE ALL ON public.plantillas FROM anon;

CREATE TABLE public.cuenta_plantillas (
  cuenta_id UUID NOT NULL DEFAULT public.cuenta_actual() REFERENCES public.cuentas(id) ON DELETE CASCADE,
  plantilla_id TEXT NOT NULL REFERENCES public.plantillas(id) ON DELETE CASCADE,
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'lista', 'error')),
  detalle JSONB NOT NULL DEFAULT '{}'::jsonb,
  aplicada_por UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (cuenta_id, plantilla_id)
);
ALTER TABLE public.cuenta_plantillas ENABLE ROW LEVEL SECURITY;
CREATE POLICY cuenta_plantillas_leer ON public.cuenta_plantillas FOR SELECT TO authenticated USING (true);
CREATE POLICY cuenta_plantillas_admin ON public.cuenta_plantillas FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY kyrios_misma_cuenta ON public.cuenta_plantillas AS RESTRICTIVE FOR ALL TO authenticated
  USING (cuenta_id = (SELECT public.mi_cuenta())) WITH CHECK (cuenta_id = (SELECT public.mi_cuenta()));
REVOKE ALL ON public.cuenta_plantillas FROM anon;

INSERT INTO public.plantillas (id, tipo, nombre, descripcion, orden, datos) VALUES
('flujo-whatsapp-concesionaria', 'sendpulse_flujo', 'Bot de WhatsApp para concesionaria',
 'Saluda, pregunta qué modelo le interesa y cómo piensa pagar, pide el DNI si quiere financiar y ofrece una visita. Cada respuesta llega al CRM como lead.',
 1, '{"canal": "whatsapp", "pasos": ["Saludo y menú", "Modelo de interés", "Forma de pago", "DNI para financiar", "Turno para visitar", "Pasa a un vendedor"], "variables": ["nombre", "telefono", "modelo_interes", "forma_pago", "dni"]}'),
('flujo-instagram-concesionaria', 'sendpulse_flujo', 'Bot de Instagram y Messenger',
 'Responde comentarios y mensajes de los anuncios, toma el teléfono y deriva a WhatsApp.',
 2, '{"canal": "instagram", "pasos": ["Respuesta al comentario", "Pide WhatsApp", "Modelo de interés", "Pasa a un vendedor"], "variables": ["nombre", "telefono", "modelo_interes"]}'),
('campana-mensajes-whatsapp', 'meta_campana', 'Campaña de mensajes a WhatsApp',
 'Anuncio en Facebook e Instagram con botón de WhatsApp. Se crea pausada para que la revises antes de gastar.',
 3, '{"objetivo": "OUTCOME_ENGAGEMENT", "destino": "WHATSAPP", "presupuesto_diario_sugerido": 10000, "edad_min": 21, "edad_max": 60, "radio_km": 40, "texto": "Tu {{rubro_singular}} 0km con anticipo y cuotas fijas. Escribinos y te pasamos el precio hoy.", "titulo": "Financiá tu {{rubro_singular}} en {{ciudad}}"}'),
('campana-formulario', 'meta_campana', 'Campaña de formulario (leads)',
 'Formulario instantáneo de Meta con nombre, teléfono y modelo. Los datos entran solos al CRM.',
 4, '{"objetivo": "OUTCOME_LEADS", "destino": "ON_AD", "presupuesto_diario_sugerido": 8000, "edad_min": 21, "edad_max": 60, "radio_km": 40, "preguntas": ["FULL_NAME", "PHONE", "¿Qué modelo te interesa?"]}');

-- ---------- 5. Columnas que el admin de la cuenta puede editar ----------
ALTER TABLE public.cuentas ENABLE ROW LEVEL SECURITY;
CREATE POLICY cuentas_ver_la_mia ON public.cuentas FOR SELECT TO authenticated USING (id = (SELECT public.mi_cuenta()));
CREATE POLICY cuentas_admin_edita ON public.cuentas FOR UPDATE TO authenticated
  USING (id = (SELECT public.mi_cuenta()) AND public.is_admin()) WITH CHECK (id = (SELECT public.mi_cuenta()));
REVOKE ALL ON public.cuentas FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.cuentas FROM authenticated;
GRANT UPDATE (nombre, rubro, ciudad, telefono, sitio_web, logo_url, color, pasos, updated_at) ON public.cuentas TO authenticated;

-- ---------- 6. Alta de usuarios ----------
-- Antes el rol salía de raw_user_meta_data, que lo escribe el propio usuario al registrarse.
-- Ahora el perfil automático solo se crea cuando el servidor (create-user) dijo a qué cuenta va, en app_metadata.
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_cuenta UUID;
BEGIN
  BEGIN
    v_cuenta := NULLIF(NEW.raw_app_meta_data ->> 'cuenta_id', '')::uuid;
  EXCEPTION WHEN OTHERS THEN
    v_cuenta := NULL;
  END;
  IF v_cuenta IS NULL OR NOT EXISTS (SELECT 1 FROM public.cuentas WHERE id = v_cuenta) THEN
    RETURN NEW;  -- registro público: la cuenta y el perfil se crean con crear_cuenta()
  END IF;
  INSERT INTO public.profiles (id, dni, full_name, role, cuenta_id)
  VALUES (NEW.id,
          NULLIF(NEW.raw_user_meta_data ->> 'dni', ''),
          COALESCE(NULLIF(NEW.raw_user_meta_data ->> 'full_name', ''), split_part(NEW.email, '@', 1)),
          CASE WHEN NEW.raw_app_meta_data ->> 'role' = 'admin' THEN 'admin'::user_role ELSE 'empleado'::user_role END,
          v_cuenta)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;

-- Quien se registró solo crea su concesionaria y queda como admin. Una cuenta por usuario.
CREATE FUNCTION public.crear_cuenta(p_nombre TEXT, p_rubro TEXT DEFAULT 'motos', p_ciudad TEXT DEFAULT NULL,
                                    p_telefono TEXT DEFAULT NULL, p_tu_nombre TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_nombre TEXT := btrim(COALESCE(p_nombre, ''));
  v_rubro TEXT := COALESCE(NULLIF(btrim(p_rubro), ''), 'motos');
  v_email TEXT;
  v_base TEXT;
  v_slug TEXT;
  v_n INT := 1;
  v_id UUID;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'SIN_SESION' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) THEN RAISE EXCEPTION 'YA_TIENE_CUENTA'; END IF;
  IF length(v_nombre) < 2 OR length(v_nombre) > 80 THEN RAISE EXCEPTION 'NOMBRE_INVALIDO'; END IF;
  IF v_rubro NOT IN ('motos', 'autos', 'motos_y_autos') THEN RAISE EXCEPTION 'RUBRO_INVALIDO'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('kyrios_crear_cuenta'));
  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;

  v_base := left(btrim(regexp_replace(translate(lower(v_nombre), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]+', '-', 'g'), '-'), 32);
  IF length(v_base) < 3 THEN v_base := 'cuenta'; END IF;
  v_slug := v_base;
  WHILE EXISTS (SELECT 1 FROM public.cuentas WHERE slug = v_slug) LOOP
    v_n := v_n + 1;
    v_slug := v_base || '-' || v_n;
  END LOOP;

  INSERT INTO public.cuentas (nombre, slug, rubro, ciudad, telefono, creada_por, pasos)
  VALUES (v_nombre, v_slug, v_rubro, NULLIF(btrim(p_ciudad), ''), NULLIF(btrim(p_telefono), ''), v_uid,
          jsonb_build_object('datos', now()))
  RETURNING id INTO v_id;

  INSERT INTO public.profiles (id, dni, full_name, role, recibe_leads, cuenta_id)
  VALUES (v_uid, NULL, COALESCE(NULLIF(btrim(p_tu_nombre), ''), split_part(v_email, '@', 1), 'Admin'), 'admin', true, v_id);

  -- Configuración inicial: lo del sistema (direcciones de los avisos) se copia de la instalación; lo demás arranca apagado.
  INSERT INTO public.crm_config (cuenta_id, clave, valor, descripcion)
  SELECT v_id, c.clave, c.valor, c.descripcion FROM public.crm_config c
   WHERE c.cuenta_id = public.cuenta_legado() AND c.clave IN ('push_vapid_publica', 'push_url', 'aviso_dni_url');
  INSERT INTO public.crm_config (cuenta_id, clave, valor, descripcion) VALUES
    (v_id, 'asignacion_automatica_activa', 'true', 'Reparte los leads calientes por turno entre los vendedores'),
    (v_id, 'cola_dni_activa', 'false', 'Cola de verificación de DNI'),
    (v_id, 'aviso_sendpulse_activo', 'false', 'Avisar el resultado del DNI por WhatsApp'),
    (v_id, 'toma_expira_minutos', '5', 'Minutos que un operador retiene un DNI');

  INSERT INTO public.cuenta_secretos (cuenta_id, proveedor, valor)
  VALUES (v_id, 'entrada', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''));

  RETURN v_id;
END $$;

-- Fin del asistente: la cuenta pasa a activa (el admin puede volver a cualquier paso desde Configuración).
CREATE FUNCTION public.kyrios_terminar_alta() RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  UPDATE public.cuentas
     SET estado = 'activa', pasos = pasos || jsonb_build_object('fin', now()), updated_at = now()
   WHERE id = public.mi_cuenta() AND estado = 'configurando';
END $$;

-- Clave del webhook de entrada de leads de la cuenta (para pegar en el flujo de SendPulse). Solo admins.
CREATE FUNCTION public.kyrios_clave_entrada() RETURNS TEXT LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT valor FROM public.cuenta_secretos WHERE cuenta_id = public.mi_cuenta() AND proveedor = 'entrada');
END $$;

-- Para el webhook de entrada (clave de servicio): de qué cuenta es un pedido.
CREATE FUNCTION public.kyrios_cuenta_por_clave(p_clave TEXT) RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT s.cuenta_id FROM public.cuenta_secretos s JOIN public.cuentas c ON c.id = s.cuenta_id
    WHERE s.proveedor = 'entrada' AND s.valor = p_clave AND length(p_clave) >= 32 AND c.estado <> 'suspendida' $$;

CREATE FUNCTION public.kyrios_cuenta_por_bot(p_bot_id TEXT) RETURNS UUID LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT x.cuenta_id FROM public.cuenta_conexiones x JOIN public.cuentas c ON c.id = x.cuenta_id
    WHERE x.proveedor = 'sendpulse' AND x.estado = 'conectada' AND c.estado <> 'suspendida'
      AND COALESCE(x.datos -> 'bots_elegidos', '[]'::jsonb) ? p_bot_id
    ORDER BY x.updated_at DESC LIMIT 1 $$;

-- Lead existente dentro de una cuenta (por contacto de SendPulse, teléfono o email). Para el webhook de entrada.
CREATE FUNCTION public.kyrios_buscar_lead(p_cuenta UUID, p_contact_id TEXT, p_telefono TEXT, p_email TEXT)
RETURNS TABLE (id UUID, notas TEXT, estado TEXT) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_clave TEXT := public.crm_clave_telefono(p_telefono);
  v_email TEXT := lower(btrim(COALESCE(p_email, '')));
BEGIN
  IF COALESCE(p_contact_id, '') <> '' THEN
    RETURN QUERY SELECT l.id, l.notas, l.estado::text FROM public.leads l
      WHERE l.cuenta_id = p_cuenta AND l.sendpulse_contact_id = p_contact_id AND l.duplicado_de IS NULL
      ORDER BY l.created_at DESC LIMIT 1;
    IF FOUND THEN RETURN; END IF;
  END IF;
  IF length(v_clave) >= 8 THEN
    RETURN QUERY SELECT l.id, l.notas, l.estado::text FROM public.leads l
      WHERE l.cuenta_id = p_cuenta AND l.telefono IS NOT NULL AND public.crm_clave_telefono(l.telefono) = v_clave
        AND l.duplicado_de IS NULL
      ORDER BY l.created_at DESC LIMIT 1;
    IF FOUND THEN RETURN; END IF;
  END IF;
  IF v_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' AND v_email !~ '^(x|xx|test|prueba|a)@' THEN
    RETURN QUERY SELECT l.id, l.notas, l.estado::text FROM public.leads l
      WHERE l.cuenta_id = p_cuenta AND lower(l.email) = v_email AND l.duplicado_de IS NULL
      ORDER BY l.created_at DESC LIMIT 1;
  END IF;
END $$;

-- ---------- 7. Configuración por cuenta ----------
DROP FUNCTION public.crm_flag(text);
CREATE FUNCTION public.crm_flag(p_clave TEXT, p_cuenta UUID DEFAULT NULL) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((SELECT valor = 'true'::jsonb FROM public.crm_config
                    WHERE clave = p_clave AND cuenta_id = COALESCE(p_cuenta, public.cuenta_actual())), false);
$$;

DROP FUNCTION public.crm_numero(text, numeric);
CREATE FUNCTION public.crm_numero(p_clave TEXT, p_defecto NUMERIC, p_cuenta UUID DEFAULT NULL) RETURNS NUMERIC
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT CASE WHEN jsonb_typeof(valor) = 'number' THEN (valor #>> '{}')::numeric END
       FROM public.crm_config WHERE clave = p_clave AND cuenta_id = COALESCE(p_cuenta, public.cuenta_actual())),
    p_defecto);
$$;

-- La verificación de DNI es un módulo: solo lo usan las cuentas que lo tienen prendido.
CREATE OR REPLACE FUNCTION public.puede_verificar_dni() RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.cuentas c WHERE c.id = public.mi_cuenta() AND 'dni' = ANY (c.modulos))
     AND (public.is_admin() OR COALESCE((SELECT verifica_dni FROM public.profiles WHERE id = auth.uid()), false));
$$;

-- ---------- 8. Reparto de leads: solo entre vendedores de la cuenta del lead ----------
DROP FUNCTION public.asignacion_siguiente_vendedor();
CREATE FUNCTION public.asignacion_siguiente_vendedor(p_cuenta UUID) RETURNS UUID LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT p.id
    FROM public.profiles p
    LEFT JOIN LATERAL (
      SELECT max(a.created_at) AS ultima FROM public.asignaciones_lead a WHERE a.vendedor_id = p.id
    ) u ON true
   WHERE p.cuenta_id = p_cuenta AND p.role IN ('empleado', 'admin') AND p.recibe_leads
   ORDER BY u.ultima ASC NULLS FIRST, p.created_at ASC, p.id
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.leads_asignar_al_aprobar() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_vendedor UUID;
  v_nombre TEXT;
BEGIN
  IF NOT public.crm_flag('asignacion_automatica_activa', NEW.cuenta_id) THEN
    RETURN NEW;
  END IF;
  BEGIN
    -- Una asignación a la vez por cuenta: dos aprobaciones simultáneas no le tocan al mismo vendedor.
    PERFORM pg_advisory_xact_lock(hashtext('kyrios_asignacion:' || NEW.cuenta_id::text));
    v_vendedor := public.asignacion_siguiente_vendedor(NEW.cuenta_id);
    IF v_vendedor IS NULL THEN
      RETURN NEW;
    END IF;
    NEW.vendedor_asignado := v_vendedor;
    INSERT INTO public.asignaciones_lead (lead_id, vendedor_id, motivo, cuenta_id) VALUES (NEW.id, v_vendedor, 'dni_aprobado', NEW.cuenta_id);
    SELECT full_name INTO v_nombre FROM public.profiles WHERE id = v_vendedor;
    INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo, cuenta_id)
    VALUES (NEW.id, NULL, 'Asignación automática', NULL, format('%s (por turno, DNI aprobado)', v_nombre), NEW.cuenta_id);
  EXCEPTION WHEN OTHERS THEN
    NEW.vendedor_asignado := OLD.vendedor_asignado;
    RAISE WARNING 'asignacion automatica no aplicada (%)', SQLSTATE;
  END;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.leads_marcar_caliente() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
END $$;

-- ---------- 9. Avisos: la configuración se lee de la cuenta del lead ----------
CREATE OR REPLACE FUNCTION public.leads_aviso_dni() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_url TEXT;
  v_token TEXT;
BEGIN
  IF new.dni IS NULL OR new.bcra_resultado = 'no_apto' THEN RETURN NULL; END IF;
  IF new.estado_dni IS DISTINCT FROM 'pendiente' AND new.bcra_resultado IS DISTINCT FROM 'apto' THEN RETURN NULL; END IF;
  IF tg_op = 'UPDATE' THEN
    IF old.dni IS NOT DISTINCT FROM new.dni
       AND old.estado_dni IS NOT DISTINCT FROM new.estado_dni
       AND old.bcra_resultado IS NOT DISTINCT FROM new.bcra_resultado THEN RETURN NULL; END IF;
    IF EXISTS (SELECT 1 FROM public.avisos_dni a WHERE a.lead_id = new.id AND a.dni = new.dni) THEN RETURN NULL; END IF;
  END IF;
  SELECT valor #>> '{}' INTO v_url FROM public.crm_config WHERE clave = 'aviso_dni_url' AND cuenta_id = new.cuenta_id;
  SELECT valor INTO v_token FROM public.secretos_internos WHERE clave = 'push_token';
  IF coalesce(v_url, '') = '' OR v_token IS NULL THEN RETURN NULL; END IF;
  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_token),
    body := jsonb_build_object('lead_id', new.id, 'cuenta_id', new.cuenta_id),
    timeout_milliseconds := 15000);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.leads_aviso_push() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_url TEXT;
  v_token TEXT;
BEGIN
  IF new.caliente_atendido_at IS NOT NULL OR new.duplicado_de IS NOT NULL
     OR new.estado IN ('venta_cerrada', 'perdido') THEN
    RETURN NULL;
  END IF;
  IF tg_op = 'UPDATE' AND (new.caliente_at IS NULL AND old.vendedor_asignado IS NOT DISTINCT FROM new.vendedor_asignado) THEN
    RETURN NULL;
  END IF;
  IF tg_op = 'UPDATE' AND old.caliente_at IS NOT DISTINCT FROM new.caliente_at
     AND old.vendedor_asignado IS NOT DISTINCT FROM new.vendedor_asignado THEN
    RETURN NULL;
  END IF;
  SELECT valor #>> '{}' INTO v_url FROM public.crm_config WHERE clave = 'push_url' AND cuenta_id = new.cuenta_id;
  SELECT valor INTO v_token FROM public.secretos_internos WHERE clave = 'push_token';
  IF coalesce(v_url, '') = '' OR v_token IS NULL THEN RETURN NULL; END IF;
  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_token),
    body := jsonb_build_object('lead_id', new.id, 'cuenta_id', new.cuenta_id),
    timeout_milliseconds := 10000);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.leads_vincular_eventos() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF new.sendpulse_contact_id IS NOT NULL AND new.duplicado_de IS NULL THEN
    UPDATE public.agente_eventos SET lead_id = new.id
     WHERE contact_id = new.sendpulse_contact_id AND lead_id IS NULL AND cuenta_id = new.cuenta_id;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.ventas_completar_cliente() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  l RECORD;
  cid UUID;
BEGIN
  IF new.cliente_id IS NOT NULL THEN RETURN new; END IF;
  IF new.lead_id IS NOT NULL THEN
    SELECT nombre, telefono, email, dni INTO l FROM public.leads WHERE id = new.lead_id;
    IF found THEN
      SELECT c.id INTO cid FROM public.clientes c
       WHERE c.cuenta_id = new.cuenta_id
         AND ((l.telefono IS NOT NULL AND regexp_replace(c.telefono, '\D', '', 'g') <> ''
               AND right(regexp_replace(c.telefono, '\D', '', 'g'), 10) = right(regexp_replace(l.telefono, '\D', '', 'g'), 10))
           OR (l.email IS NOT NULL AND lower(c.email) = lower(l.email))
           OR (l.dni IS NOT NULL AND c.dni = l.dni))
       ORDER BY c.created_at LIMIT 1;
      IF cid IS NULL THEN
        INSERT INTO public.clientes (full_name, telefono, email, dni, cuenta_id)
        VALUES (coalesce(nullif(trim(l.nombre), ''), 'Cliente'), l.telefono, l.email, l.dni, new.cuenta_id)
        RETURNING id INTO cid;
      END IF;
    END IF;
  END IF;
  IF cid IS NULL THEN
    INSERT INTO public.clientes (full_name, cuenta_id) VALUES ('Cliente sin datos', new.cuenta_id) RETURNING id INTO cid;
  END IF;
  new.cliente_id := cid;
  RETURN new;
END $$;

-- ---------- 10. Funciones que leen datos: solo los de la cuenta ----------
CREATE OR REPLACE FUNCTION public.get_global_stats() RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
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
  FROM public.leads WHERE cuenta_id = public.cuenta_actual();
$$;

CREATE OR REPLACE FUNCTION public.get_vendor_activity(vendor_id UUID, desde TIMESTAMPTZ DEFAULT (now() - '30 days'::interval))
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT json_build_object(
    'total', COUNT(*),
    'llamadas', COUNT(*) FILTER (WHERE tipo = 'llamada'),
    'whatsapp', COUNT(*) FILTER (WHERE tipo = 'whatsapp'),
    'emails', COUNT(*) FILTER (WHERE tipo = 'email'),
    'visitas', COUNT(*) FILTER (WHERE tipo = 'visita'),
    'otros', COUNT(*) FILTER (WHERE tipo = 'otro')
  )
  FROM public.interacciones
  WHERE usuario_id = vendor_id AND fecha >= desde AND cuenta_id = public.cuenta_actual();
$$;

CREATE OR REPLACE FUNCTION public.get_vendor_stats(vendor_id UUID) RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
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
  FROM public.leads WHERE vendedor_asignado = vendor_id AND cuenta_id = public.cuenta_actual();
$$;

CREATE OR REPLACE FUNCTION public.get_user_role(user_id UUID) RETURNS user_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role FROM public.profiles WHERE id = user_id AND cuenta_id = public.cuenta_actual();
$$;

CREATE OR REPLACE FUNCTION public.crm_embudo(p_desde TIMESTAMPTZ, p_hasta TIMESTAMPTZ)
RETURNS TABLE(dimension TEXT, clave TEXT, leads INTEGER, contactados INTEGER, dni_enviados INTEGER, dni_aprobados INTEGER,
              negociacion INTEGER, ventas INTEGER, horas_primer_contacto NUMERIC)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_cuenta UUID := public.mi_cuenta();
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'SIN_PERMISO';
  END IF;
  RETURN QUERY
  WITH base AS (
    SELECT l.*,
           (l.estado = 'venta_cerrada' OR EXISTS (SELECT 1 FROM public.ventas v WHERE v.lead_id = l.id)) AS vendido
      FROM public.leads l
     WHERE l.cuenta_id = v_cuenta AND l.created_at >= p_desde AND l.created_at < p_hasta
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
END $$;

CREATE OR REPLACE FUNCTION public.registrar_venta(p_lead_id UUID, p_precio NUMERIC, p_metodo_pago TEXT DEFAULT NULL, p_moto_id UUID DEFAULT NULL,
                                                  p_modelo TEXT DEFAULT NULL, p_fecha TIMESTAMPTZ DEFAULT now(), p_notas TEXT DEFAULT NULL)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  yo UUID := auth.uid();
  l RECORD;
  vendedor UUID;
  vid UUID;
BEGIN
  IF yo IS NULL THEN RAISE EXCEPTION 'Sin sesión'; END IF;
  IF p_precio IS NULL OR p_precio <= 0 THEN RAISE EXCEPTION 'Falta el precio de la venta'; END IF;
  SELECT id, vendedor_asignado, notas INTO l FROM public.leads WHERE id = p_lead_id AND cuenta_id = public.mi_cuenta();
  IF NOT found THEN RAISE EXCEPTION 'Lead no encontrado'; END IF;
  IF NOT public.is_admin() AND l.vendedor_asignado IS DISTINCT FROM yo AND l.vendedor_asignado IS NOT NULL THEN
    RAISE EXCEPTION 'Este lead lo atiende otro vendedor';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ventas WHERE lead_id = p_lead_id) THEN
    RAISE EXCEPTION 'Este lead ya tiene una venta registrada';
  END IF;
  vendedor := coalesce(l.vendedor_asignado, yo);
  INSERT INTO public.ventas (lead_id, moto_id, modelo, vendedor_id, precio_venta, metodo_pago, fecha_venta, notas)
  VALUES (p_lead_id, p_moto_id, nullif(trim(p_modelo), ''), vendedor, p_precio, nullif(p_metodo_pago, ''), coalesce(p_fecha, now()), nullif(trim(p_notas), ''))
  RETURNING id INTO vid;
  UPDATE public.leads
     SET estado = 'venta_cerrada',
         vendedor_asignado = vendedor,
         notas = concat_ws(E'\n', nullif(l.notas, ''),
                 '[' || to_char(now() AT TIME ZONE 'America/Argentina/Cordoba', 'DD/MM HH24:MI') || '] CRM: venta registrada por $'
                 || to_char(p_precio, 'FM999G999G999') || coalesce(' (' || nullif(trim(p_modelo), '') || ')', ''))
   WHERE id = p_lead_id;
  RETURN vid;
END $$;

-- DNI (módulo): búsqueda y colas siempre dentro de la cuenta.
CREATE OR REPLACE FUNCTION public.dni_buscar_lead(p_contact_id TEXT, p_telefono TEXT) RETURNS UUID
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id UUID;
  v_clave TEXT := public.crm_clave_telefono(p_telefono);
  v_cuenta UUID := public.cuenta_actual();
BEGIN
  IF COALESCE(p_contact_id, '') <> '' THEN
    SELECT id INTO v_id FROM public.leads
     WHERE cuenta_id = v_cuenta AND sendpulse_contact_id = p_contact_id
     ORDER BY created_at DESC LIMIT 1;
    IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  END IF;
  IF length(v_clave) >= 8 THEN
    SELECT id INTO v_id FROM public.leads
     WHERE cuenta_id = v_cuenta AND telefono IS NOT NULL AND public.crm_clave_telefono(telefono) = v_clave
     ORDER BY created_at DESC LIMIT 1;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.dni_cola_listar()
RETURNS TABLE(lead_id UUID, nombre TEXT, telefono TEXT, dni TEXT, relacion TEXT, intento INTEGER, esperando_desde TIMESTAMPTZ,
              origen TEXT, tiene_contacto BOOLEAN, tomado_por_nombre TEXT, tomado_at TIMESTAMPTZ, tomado_por_mi BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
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
     WHERE l.cuenta_id = public.mi_cuenta() AND l.estado_dni = 'pendiente'
     ORDER BY COALESCE(l.dni_actualizado_at, l.created_at) ASC, l.id;
END $$;

CREATE OR REPLACE FUNCTION public.dni_avisos_pendientes()
RETURNS TABLE(resolucion_id UUID, lead_id UUID, nombre TEXT, telefono TEXT, resultado TEXT, monto_aprobado NUMERIC, aviso_estado TEXT,
              aviso_error TEXT, aviso_intentos INTEGER, resuelto_at TIMESTAMPTZ, operador_nombre TEXT, tiene_contacto BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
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
     WHERE d.cuenta_id = public.mi_cuenta()
       AND d.created_at > now() - INTERVAL '7 days'
       AND d.intento = l.dni_intentos
       AND l.estado_dni = d.resultado
       AND (d.aviso_estado IN ('fallido', 'sin_contacto', 'desactivado')
            OR (d.aviso_estado = 'pendiente' AND d.created_at < now() - INTERVAL '2 minutes'))
     ORDER BY d.created_at ASC;
END $$;

CREATE OR REPLACE FUNCTION public.dni_resueltos_hoy()
RETURNS TABLE(resolucion_id UUID, lead_id UUID, nombre TEXT, origen TEXT, intento INTEGER, resultado TEXT, monto_aprobado NUMERIC,
              aviso_estado TEXT, operador_nombre TEXT, resuelto_at TIMESTAMPTZ)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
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
     WHERE d.cuenta_id = public.mi_cuenta()
       AND d.created_at >= (date_trunc('day', now() AT TIME ZONE 'America/Argentina/Cordoba') AT TIME ZONE 'America/Argentina/Cordoba')
     ORDER BY d.created_at DESC
     LIMIT 100;
END $$;

CREATE OR REPLACE FUNCTION public.dni_marcar_avisado_manual(p_resolucion_id UUID) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_lead UUID;
BEGIN
  IF auth.uid() IS NULL OR NOT public.puede_verificar_dni() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  UPDATE public.dni_resoluciones
     SET aviso_estado = 'manual', aviso_error = NULL, aviso_actualizado_at = now()
   WHERE id = p_resolucion_id AND cuenta_id = public.mi_cuenta()
     AND aviso_estado IN ('pendiente', 'fallido', 'sin_contacto', 'desactivado')
  RETURNING lead_id INTO v_lead;
  IF v_lead IS NULL THEN RETURN false; END IF;
  INSERT INTO public.historial_cambios (lead_id, usuario_id, campo, valor_anterior, valor_nuevo)
  VALUES (v_lead, auth.uid(), 'Aviso al cliente', NULL, 'Avisado a mano por el operador');
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.dni_preparar_reintento(p_resolucion_id UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.dni_resoluciones;
  l public.leads;
BEGIN
  IF auth.uid() IS NULL OR NOT public.puede_verificar_dni() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  IF NOT public.crm_flag('cola_dni_activa') THEN RAISE EXCEPTION 'COLA_DESACTIVADA'; END IF;
  IF NOT public.crm_flag('aviso_sendpulse_activo') THEN
    RETURN jsonb_build_object('ok', false, 'motivo', 'AVISO_DESACTIVADO');
  END IF;
  SELECT * INTO d FROM public.dni_resoluciones WHERE id = p_resolucion_id AND cuenta_id = public.mi_cuenta() FOR UPDATE;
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
END $$;

CREATE OR REPLACE FUNCTION public.dni_tomar(p_lead_id UUID, p_intento INTEGER) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_expira INTERVAL := make_interval(mins => public.crm_numero('toma_expira_minutos', 5)::int);
  l public.leads;
  r RECORD;
BEGIN
  IF v_uid IS NULL OR NOT public.puede_verificar_dni() THEN RAISE EXCEPTION 'SIN_PERMISO' USING ERRCODE = '42501'; END IF;
  IF NOT public.crm_flag('cola_dni_activa') THEN RAISE EXCEPTION 'COLA_DESACTIVADA'; END IF;
  SELECT * INTO l FROM public.leads WHERE id = p_lead_id AND cuenta_id = public.mi_cuenta() FOR UPDATE;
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
END $$;

CREATE OR REPLACE FUNCTION public.dni_resolver(p_lead_id UUID, p_intento INTEGER, p_resultado TEXT, p_monto NUMERIC DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
  SELECT * INTO l FROM public.leads WHERE id = p_lead_id AND cuenta_id = public.mi_cuenta() FOR UPDATE;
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
END $$;

CREATE OR REPLACE FUNCTION public.metricas_dni(p_desde DATE, p_hasta DATE)
RETURNS TABLE(dia DATE, origen TEXT, leads_nuevos INTEGER, dnis_enviados INTEGER, aprobados INTEGER, rechazados INTEGER,
              aprobados_primer_intento INTEGER, aprobados_con_familiar INTEGER, verificacion_segundos NUMERIC,
              verificaciones_medidas INTEGER, asignados INTEGER, ventas_cerradas INTEGER)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
#variable_conflict use_column
DECLARE
  v_tz CONSTANT TEXT := 'America/Argentina/Cordoba';
  v_desde TIMESTAMPTZ;
  v_hasta TIMESTAMPTZ;
  v_cuenta UUID := public.mi_cuenta();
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
     WHERE l.cuenta_id = v_cuenta AND l.created_at >= v_desde AND l.created_at < v_hasta
     GROUP BY 1, 2
  ),
  ev AS (
    SELECT e.lead_id, e.tipo, e.intento, e.relacion, e.created_at,
           (e.created_at AT TIME ZONE v_tz)::date AS dia, COALESCE(l.origen::text, 'otro') AS origen
      FROM public.dni_eventos e JOIN public.leads l ON l.id = e.lead_id
     WHERE e.cuenta_id = v_cuenta AND e.created_at >= v_desde AND e.created_at < v_hasta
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
     WHERE a.cuenta_id = v_cuenta AND a.created_at >= v_desde AND a.created_at < v_hasta
     GROUP BY 1, 2
  ),
  ventas AS (
    SELECT (h.created_at AT TIME ZONE v_tz)::date AS dia, COALESCE(l.origen::text, 'otro') AS origen, count(DISTINCT h.lead_id) AS n
      FROM public.historial_cambios h JOIN public.leads l ON l.id = h.lead_id
     WHERE h.cuenta_id = v_cuenta AND h.campo = 'Estado' AND h.valor_nuevo = 'venta_cerrada'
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
END $$;

-- ---------- 10b. Cron: los trabajos de Motobox leen la configuración de Motobox ----------
-- resumen-vendedor y seguimiento-auto buscan la URL y el interruptor en crm_config por clave. Con más de una
-- cuenta, la subconsulta de la URL devolvería varias filas y el trabajo fallaría. (En los tests no hay pg_cron.)
DO $$
DECLARE j RECORD;
BEGIN
  IF to_regprocedure('cron.alter_job(bigint,text,text,text,text,boolean)') IS NULL THEN RETURN; END IF;
  FOR j IN SELECT jobid, command FROM cron.job WHERE jobname IN ('resumen-vendedor', 'seguimiento-auto') LOOP
    PERFORM cron.alter_job(j.jobid, command := regexp_replace(j.command,
      '(clave\s*=\s*''(aviso_dni_url|resumen_diario_activo|seguimiento_url|seguimiento_activo)'')',
      '\1 and cuenta_id = public.cuenta_legado()', 'gi'));
  END LOOP;
END $$;

-- ---------- 11. Permisos de ejecución ----------
-- Supabase da EXECUTE a anon y authenticated en toda función nueva: se cierran las que no son para el navegador.
REVOKE EXECUTE ON FUNCTION public.crm_flag(text, uuid), public.crm_numero(text, numeric, uuid),
  public.asignacion_siguiente_vendedor(uuid), public.kyrios_cuenta_del_lead(), public.kyrios_validar_lead(),
  public.kyrios_validar_venta(), public.kyrios_cuenta_por_clave(text), public.kyrios_cuenta_por_bot(text),
  public.kyrios_buscar_lead(uuid, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.kyrios_cuenta_por_clave(text), public.kyrios_cuenta_por_bot(text),
  public.kyrios_buscar_lead(uuid, text, text, text), public.crm_flag(text, uuid), public.crm_numero(text, numeric, uuid),
  public.asignacion_siguiente_vendedor(uuid)
  TO service_role;
REVOKE EXECUTE ON FUNCTION public.crear_cuenta(text, text, text, text, text), public.kyrios_clave_entrada(),
  public.kyrios_terminar_alta(), public.mi_cuenta(), public.cuenta_actual()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.crear_cuenta(text, text, text, text, text), public.kyrios_clave_entrada(), public.kyrios_terminar_alta()
  TO authenticated;
-- cuenta_actual() la usan los valores por defecto cuando escribe un visitante de la web (sorteo) y
-- cuenta_legado() la política de la web pública: las dos quedan abiertas (no revelan datos).
GRANT EXECUTE ON FUNCTION public.cuenta_actual(), public.mi_cuenta(), public.cuenta_legado() TO anon, authenticated, service_role;
