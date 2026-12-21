# Valen en código (`valen-agente`)

Valen deja de vivir en el agente de IA de SendPulse y pasa a ser código nuestro (Supabase Edge Function) que llama a
Claude. SendPulse sigue siendo el canal: recibe los mensajes de WhatsApp e Instagram y manda las respuestas. Sin n8n.

## Cómo funciona

```
Cliente (WhatsApp / Instagram)
   │
SendPulse ── webhook ──► sendpulse-eventos ──► agente_eventos (historial)  ──►  CRM "Agente en vivo"
                               │
                               └─► valen-agente (si valen_codigo_modo ≠ apagado)
                                      1. espera 8 s por si manda varios mensajes y contesta solo el último
                                      2. no contesta si un asesor escribió en la última hora
                                      3. arma: historial + lo que sabe el CRM del lead + stock real + fecha/hora
                                      4. Claude Haiku con herramientas:
                                           registrar_calificacion ─┐
                                           derivar_asesor          ├─► sendpulse-whatsapp-webhook (lo mismo que hoy
                                           agendar_visita          │   usa el flujo: BCRA, notas, prioridad, visita)
                                           dar_baja               ─┘
                                      5. manda la respuesta por la API de SendPulse y la guarda en agente_eventos
```

- La etapa sale del lead: **calificación** (no sabemos cómo paga), **seguimiento** (ya dejó sus datos) o
  **DNI no aprobado** (ofrecer tarjeta, anticipo + tarjeta o el DNI de un familiar).
- El prompt está en `supabase/functions/valen-agente/prompt.ts` (mismo contenido que `valen.md` + `valen-v2-bloques.md`).
- Si Claude falla o se niega, no se le manda nada raro al cliente: el lead se deriva a un asesor (prioridad alta).
- Cada respuesta guarda en `agente_eventos.raw` el modelo, los tokens usados y las herramientas que llamó.

## Puesta en marcha

1. **API key de Anthropic** en los secretos de las funciones (Supabase → Edge Functions → Secrets):
   `ANTHROPIC_API_KEY`. Opcionales: `VALEN_MODELO` (por defecto `claude-haiku-5-5`) y `VALEN_EFFORT`
   (`low` por defecto; `medium` piensa más y tarda un poco más).
2. **Migración** `supabase/migrations/043_valen_codigo.sql` (deja todo apagado).
3. **Desplegar**:
   ```bash
   supabase functions deploy valen-agente --no-verify-jwt
   ```
   ```bash
   supabase functions deploy sendpulse-eventos --no-verify-jwt
   ```
4. **Probar con tu teléfono** (nadie más se entera):
   ```sql
   update crm_config set valor = '"prueba"' where cuenta_id = '4d6f746f-626f-4000-8000-000000000001' and clave = 'valen_codigo_modo';
   update crm_config set valor = '"+54 9 351 555-1234"' where cuenta_id = '4d6f746f-626f-4000-8000-000000000001' and clave = 'valen_codigo_probadores';
   ```
   Para Instagram se pone el `contact_id` de SendPulse (se ve en `agente_eventos`).
   **Importante:** mientras el flujo de SendPulse tenga su paso de IA, a los probadores les van a contestar los dos.
   En el flujo "Respuesta estándar" agregá al principio un filtro: si el teléfono del contacto es uno de prueba →
   terminar el flujo (o pausá la automatización de ese contacto en SendPulse).
5. **Pasar a todos**: `valen_codigo_modo = "activo"` y en SendPulse desactivar los pasos de IA de "Respuesta estándar"
   (Calificación Valen, seguimiento y Cierre rechazados). Los flujos que no son IA (aviso de resultado del DNI,
   recordatorios de `seguimiento-auto`, plantillas) siguen igual.
6. **Volver atrás**: `valen_codigo_modo = "apagado"` y reactivar los pasos de IA en SendPulse. Tarda hasta 1 minuto.

## Ajustes (crm_config, cuenta Motobox)

| clave | por defecto | qué hace |
|---|---|---|
| `valen_codigo_modo` | `apagado` | `apagado`, `prueba` (solo probadores) o `activo` |
| `valen_codigo_probadores` | vacío | teléfonos o contact_id separados por coma |
| `valen_codigo_canales` | `whatsapp,instagram` | canales que atiende |
| `valen_codigo_pausa_humano_min` | `60` | minutos que se calla después de que escribió una persona del local |
| `valen_codigo_espera_seg` | `8` | espera antes de contestar (junta mensajes seguidos) |

## Pendiente / próximos pasos

- Leads de la web: hoy entran al CRM por `kyrios-entrada`/formularios y los contacta el vendedor o `seguimiento-auto`.
  Si se quiere que Valen les escriba primero, hace falta una plantilla de WhatsApp aprobada por Meta.
- Audios: hoy se le pide al cliente que escriba. Se puede sumar transcripción antes de pasarle el mensaje a Claude.
- Medir: comparar en `agente_eventos` (raw.valen_codigo) tasa de calificación y visitas contra el agente de SendPulse.
