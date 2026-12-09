// Supabase Edge Function: kyrios-entrada
// Entrada de leads de cualquier concesionaria de Kyrios. La llama el flujo de plantilla de SendPulse
// (nodo "Solicitud API", POST JSON) o cualquier formulario.
//   URL: /functions/v1/kyrios-entrada?k=<clave de la cuenta>   (la clave la muestra el asistente de alta)
//   Sin ?k=, la cuenta se busca por el bot de SendPulse que manda el pedido (bot_id o bot.id).
// verify_jwt = false: la autenticación es la clave larga de la cuenta.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { leerLead, cambiosLeadExistente, leadNuevo, claveValida } from './logica.ts'

const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' }
const json = (p: unknown, status = 200) => new Response(JSON.stringify(p), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)

  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'El cuerpo tiene que ser JSON' }, 400) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'El cuerpo tiene que ser JSON' }, 400)

  const r = leerLead(body)
  if (!r.ok) return json({ error: r.error }, 400)
  const lead = r.lead

  // De qué concesionaria es.
  const clave = new URL(req.url).searchParams.get('k')
  let cuenta: string | null = null
  if (claveValida(clave)) {
    const { data } = await db.rpc('kyrios_cuenta_por_clave', { p_clave: clave })
    cuenta = data ?? null
  } else if (lead.bot_id) {
    const { data } = await db.rpc('kyrios_cuenta_por_bot', { p_bot_id: lead.bot_id })
    cuenta = data ?? null
  }
  if (!cuenta) return json({ error: 'No autorizado' }, 401)

  try {
    const { data: existentes, error: errBusqueda } = await db.rpc('kyrios_buscar_lead', {
      p_cuenta: cuenta, p_contact_id: lead.contact_id ?? null, p_telefono: lead.telefono ?? null, p_email: lead.email ?? null,
    })
    if (errBusqueda) console.error('kyrios-entrada: búsqueda', errBusqueda.code ?? 'sin_codigo')
    const existente = Array.isArray(existentes) ? existentes[0] : null

    if (existente?.id) {
      const cambios = cambiosLeadExistente(lead, existente.notas)
      // Si estaba perdido y vuelve a escribir, vuelve a la bandeja.
      if (existente.estado === 'perdido') cambios.estado = 'nuevo'
      const { error } = await db.from('leads').update(cambios).eq('id', existente.id).eq('cuenta_id', cuenta)
      if (error) { console.error('kyrios-entrada: actualizar', error.code ?? 'sin_codigo'); return json({ error: 'No se pudo actualizar el lead' }, 500) }
      return json({ ok: true, lead_id: existente.id, nuevo: false })
    }

    const { data, error } = await db.from('leads').insert(leadNuevo(lead, cuenta)).select('id').single()
    if (error) { console.error('kyrios-entrada: crear', error.code ?? 'sin_codigo'); return json({ error: 'No se pudo crear el lead' }, 500) }
    return json({ ok: true, lead_id: data.id, nuevo: true })
  } catch (e) {
    console.error('kyrios-entrada: inesperado', e instanceof Error ? e.name : 'desconocido')
    return json({ error: 'Error interno' }, 500)
  }
})
