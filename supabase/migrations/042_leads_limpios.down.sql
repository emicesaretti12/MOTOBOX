drop trigger if exists a00_limpiar on public.leads;
drop function if exists public.leads_limpiar();
drop function if exists public.limpiar_nombre(text);
drop function if exists public.normalizar_telefono(text);
-- Valores anteriores (si se quiere volver atrás también los datos):
-- update public.leads l set telefono = r.telefono, nombre = r.nombre from public._respaldo_limpieza_20261219 r where r.id = l.id;
