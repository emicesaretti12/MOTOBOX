-- 043: Valen en código (supabase/functions/valen-agente). Interruptor y ajustes en crm_config de Motobox.
-- Arranca APAGADO: nada cambia hasta poner valen_codigo_modo en "prueba" (solo los probadores) o "activo" (todos).
-- Ver docs/agente/valen-codigo.md.

insert into public.crm_config (cuenta_id, clave, valor, descripcion) values
  ('4d6f746f-626f-4000-8000-000000000001', 'valen_codigo_modo', '"apagado"'::jsonb,
   'Valen en código: apagado | prueba (solo probadores) | activo (todos los chats)'),
  ('4d6f746f-626f-4000-8000-000000000001', 'valen_codigo_probadores', '""'::jsonb,
   'Modo prueba: teléfonos (con característica) o contact_id de SendPulse separados por coma'),
  ('4d6f746f-626f-4000-8000-000000000001', 'valen_codigo_canales', '"whatsapp,instagram"'::jsonb,
   'Canales que atiende Valen en código'),
  ('4d6f746f-626f-4000-8000-000000000001', 'valen_codigo_pausa_humano_min', '60'::jsonb,
   'Minutos que Valen no contesta después de que una persona del local escribió en el chat'),
  ('4d6f746f-626f-4000-8000-000000000001', 'valen_codigo_espera_seg', '8'::jsonb,
   'Segundos que espera antes de contestar, por si el cliente manda varios mensajes seguidos')
on conflict (cuenta_id, clave) do nothing;
