// Supabase Edge Function: aviso-vendedor
// La llama la base (trigger trg_leads_aviso_dni, migración 032) cuando un DNI pasa la precalificación del BCRA.
// Le manda un WhatsApp al vendedor que consulta los DNI (crm_config.aviso_dni_telefono) desde el número de Motobox,
// con los datos para consultarlo, y además dispara el aviso push del CRM.
//
// El WhatsApp es texto libre (sin plantilla): Meta solo lo entrega si esa persona le escribió al número de Motobox
// en las últimas 24 h. Si no llega, queda anotado en el lead y el aviso push igual sale.
// Autenticación: header x-push-secret = secretos_internos.push_token. verify_jwt = false.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { crearClienteSendPulse } from './sendpulse.ts'
import { textoAvisoDni, telefonoWhatsApp, fueraDeVentana } from './logica.ts'

const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const sendpulse = crearClienteSendPulse({ apiUrl: env('SENDPULSE_API_URL'), clientId: env('SENDPULSE_CLIENT_ID'), clientSecret: env('SENDPULSE_CLIENT_SECRET') })
const json = (p: unknown, status = 200) => new Response(JSON.stringify(p), { status, headers: { 'Content-Type': 'application/json' } })
const ahoraAR = () => new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Cordoba' })

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)
  const secreto = req.headers.get('x-push-secret') ?? ''
  const { data: token } = await db.from('secretos_internos').select('valor').eq('clave', 'push_token').maybeSingle()
  if (!secreto || !token?.valor || secreto !== token.valor) return json({ error: 'No autorizado' }, 401)

  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'Pedido inválido' }, 400) }

  const { data: filas } = await db.from('crm_config').select('clave, valor').in('clave', ['aviso_dni_activo', 'aviso_dni_telefono', 'whatsapp_bot_id', 'push_url'])
  const cfg = Object.fromEntries((filas ?? []).map((f) => [f.clave, typeof f.valor === 'string' ? f.valor : f.valor]))
  if (cfg.aviso_dni_activo !== true && cfg.aviso_dni_activo !== 'true') return json({ ok: true, omitido: 'apagado' })

  const { data: lead } = await db.from('leads')
    .select('id, nombre, telefono, dni, dni_titular_relacion, modelo_interes, forma_pago, anticipo, bcra_situacion, bcra_resultado, origen, notas')
    .eq('id', String(body.lead_id ?? '')).maybeSingle()
  if (!lead || lead.bcra_resultado !== 'apto' || !lead.dni) return json({ ok: true, omitido: 'sin DNI apto' })

  // Aviso push al vendedor asignado (o a los admins): sale siempre, es gratis.
  const { data: tokenPush } = await db.from('secretos_internos').select('valor').eq('clave', 'push_token').maybeSingle()
  if (cfg.push_url && tokenPush?.valor) {
    fetch(String(cfg.push_url), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-push-secret': tokenPush.valor }, body: JSON.stringify({ lead_id: lead.id }) }).catch(() => {})
  }

  const telefono = telefonoWhatsApp(String(cfg.aviso_dni_telefono ?? ''))
  const botId = String(cfg.whatsapp_bot_id ?? '')
  let resultado: string
  if (!telefono || !botId) {
    resultado = 'no configurado (falta el teléfono o el bot)'
  } else {
    const envio = await sendpulse.enviarTextoPorTelefono(botId, telefono, textoAvisoDni(lead))
    resultado = envio.ok ? 'enviado'
      : fueraDeVentana(envio.error) ? 'no llegó: no escribió al WhatsApp de Motobox en las últimas 24 h'
      : `no llegó (${envio.error})`
  }
  await db.from('leads').update({ notas: `${lead.notas ?? ''}\n[${ahoraAR()}] Aviso por WhatsApp para consultar el DNI: ${resultado}` }).eq('id', lead.id)
  return json({ ok: true, whatsapp: resultado })
})
