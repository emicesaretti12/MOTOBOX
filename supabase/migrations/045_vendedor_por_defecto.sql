-- 045: cada lead nuevo que entra sin vendedor queda asignado al "vendedor por defecto" de la cuenta.
-- Antes los leads del bot entraban sin asignar y, como un vendedor solo ve los suyos, nadie los veía.
-- Se configura en crm_config (clave 'vendedor_por_defecto' = id del perfil); vacío = no asigna.
-- Corre ANTES que la asignación por turno al aprobar el DNI, que puede reasignarlo después si está activa.

CREATE OR REPLACE FUNCTION public.leads_vendedor_por_defecto()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v uuid;
BEGIN
  IF NEW.vendedor_asignado IS NOT NULL THEN RETURN NEW; END IF;
  SELECT nullif(valor #>> '{}', '')::uuid INTO v
    FROM public.crm_config WHERE clave = 'vendedor_por_defecto' AND cuenta_id = NEW.cuenta_id;
  IF v IS NOT NULL AND EXISTS (SELECT 1 FROM public.profiles WHERE id = v AND cuenta_id = NEW.cuenta_id) THEN
    NEW.vendedor_asignado := v;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS a02_vendedor_por_defecto ON public.leads;
CREATE TRIGGER a02_vendedor_por_defecto
  BEFORE INSERT ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.leads_vendedor_por_defecto();
