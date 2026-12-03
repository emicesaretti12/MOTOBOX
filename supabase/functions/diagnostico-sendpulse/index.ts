// Supabase Edge Function: diagnostico-sendpulse (solo lectura)
// Consulta la API de SendPulse con GET para comparar los chats que hay allá con los leads del CRM.
// Autenticación: header x-push-secret = secretos_internos.push_token. verify_jwt = false.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const json = (p: unknown, status = 200) => new Response(JSON.stringify(p), { status, headers: { 'Content-Type': 'application/json' } })

let token: { valor: string; vence: number } | null = null
async function obtenerToken() {
  if (token && token.vence > Date.now()) return token.valor
  const res = await fetch(`${env('SENDPULSE_API_URL').replace(/\/+$/, '')}/oauth/access_token`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'client_credentials', client_id: env('SENDPULSE_CLIENT_ID'), client_secret: env('SENDPULSE_CLIENT_SECRET') }),
  })
  const c = await res.json()
  token = { valor: c.access_token, vence: Date.now() + 50 * 60_000 }
  return token.valor
}

Deno.serve(async (req) => {
  const secreto = req.headers.get('x-push-secret') ?? ''
  const { data: t } = await db.from('secretos_internos').select('valor').eq('clave', 'push_token').maybeSingle()
  if (!secreto || secreto !== t?.valor) return json({ error: 'No autorizado' }, 401)
  const body = await req.json().catch(() => ({}))
  const ruta = String(body.ruta ?? '').replace(/^\/+/, '')
  if (!/^(whatsapp|instagram)\/[a-zA-Z/]+(\?[\w=&%.,:-]*)?$/.test(ruta)) return json({ error: 'ruta inválida' }, 400)
  const res = await fetch(`${env('SENDPULSE_API_URL').replace(/\/+$/, '')}/${ruta}`, { headers: { Authorization: `Bearer ${await obtenerToken()}` } })
  const texto = await res.text()
  let cuerpo: unknown = texto
  try { cuerpo = JSON.parse(texto) } catch { /* texto */ }
  return json({ status: res.status, cuerpo })
})
