// Supabase Edge Function: enviar-push
// La llama la base (trigger trg_leads_aviso_push, migración 030) cuando un lead se vuelve "listo para comprar".
// Manda una notificación al celular/compu del vendedor asignado (o a los admins), aunque tengan el CRM cerrado.
//
// Autenticación: header x-push-secret, comparado con secretos_internos.push_token. verify_jwt = false.
// Claves VAPID: la pública en crm_config.push_vapid_publica y la privada en secretos_internos.vapid_privada
// (tabla que solo lee el servidor).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { textoAviso, destinatarios } from './logica.ts'

const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })

// Kyrios multicuenta (migración 038): esta función trabaja solo con la cuenta de Motobox.
const MOTOBOX = '4d6f746f-626f-4000-8000-000000000001'
let vapidListo = false
async function prepararVapid() {
  if (vapidListo) return true
  const [{ data: pub }, { data: priv }] = await Promise.all([
    db.from('crm_config').select('valor').eq('cuenta_id', MOTOBOX).eq('clave', 'push_vapid_publica').maybeSingle(),
    db.from('secretos_internos').select('valor').eq('clave', 'vapid_privada').maybeSingle(),
  ])
  const publica = typeof pub?.valor === 'string' ? pub.valor : ''
  if (!publica || !priv?.valor) return false
  webpush.setVapidDetails('mailto:admin@motoboxcordoba.online', publica, priv.valor)
  vapidListo = true
  return true
}

const json = (p: unknown, status = 200) => new Response(JSON.stringify(p), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)
  const secreto = req.headers.get('x-push-secret') ?? ''
  const { data: token } = await db.from('secretos_internos').select('valor').eq('clave', 'push_token').maybeSingle()
  if (!secreto || !token?.valor || secreto !== token.valor) return json({ error: 'No autorizado' }, 401)

  if (!(await prepararVapid())) return json({ error: 'Faltan las claves de los avisos' }, 500)

  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'Pedido inválido' }, 400) }

  const { data: lead } = await db.from('leads')
    .select('id, cuenta_id, nombre, modelo_interes, forma_pago, caliente_motivo, bcra_resultado, origen, vendedor_asignado, caliente_atendido_at')
    .eq('id', String(body.lead_id ?? '')).maybeSingle()
  if (!lead || lead.caliente_atendido_at) return json({ ok: true, enviados: 0 })

  let admins: string[] = []
  if (!lead.vendedor_asignado) {
    const { data } = await db.from('profiles').select('id').eq('role', 'admin').eq('cuenta_id', lead.cuenta_id)
    admins = (data ?? []).map((p) => p.id)
  }
  const usuarios = destinatarios(lead.vendedor_asignado, admins)
  if (!usuarios.length) return json({ ok: true, enviados: 0 })

  const { data: subs } = await db.from('push_suscripciones').select('endpoint, p256dh, auth').in('user_id', usuarios)
  const aviso = JSON.stringify(textoAviso(lead))
  let enviados = 0
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, aviso, { TTL: 3600, urgency: 'high' })
      enviados++
      await db.from('push_suscripciones').update({ ultimo_envio_at: new Date().toISOString() }).eq('endpoint', s.endpoint)
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode
      // El celular desinstaló la app o revocó el permiso: se borra la suscripción vieja.
      if (code === 404 || code === 410) await db.from('push_suscripciones').delete().eq('endpoint', s.endpoint)
    }
  }
  return json({ ok: true, enviados })
})
