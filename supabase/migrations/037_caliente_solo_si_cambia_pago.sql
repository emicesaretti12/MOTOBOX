-- 037: un lead se marca "caliente" por la forma de pago solo cuando esa forma de pago (o el BCRA) cambia, no ante
-- cualquier edición. Antes, editar las notas de un lead viejo de contado/tarjeta sin caliente_at lo volvía a poner
-- en "Listos para comprar" como si fuera nuevo (pasó el 02/12 con 14 leads de octubre).
CREATE OR REPLACE FUNCTION public.leads_marcar_caliente()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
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
$$;

-- Los 14 leads viejos que se volvieron "calientes" por la limpieza de citas del 02/12 vuelven a como estaban:
-- calientes de cuando entraron y ya atendidos (sin pasar a seguimientos de mañana).
ALTER TABLE public.leads DISABLE TRIGGER trg_leads_proximo_paso;
UPDATE public.leads
SET caliente_at = created_at, caliente_atendido_at = created_at
WHERE date_trunc('second', caliente_at) = '2026-12-02 20:05:24+00' AND caliente_atendido_at IS NULL AND created_at < '2026-11-25';
ALTER TABLE public.leads ENABLE TRIGGER trg_leads_proximo_paso;
