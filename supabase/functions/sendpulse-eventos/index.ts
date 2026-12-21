// Supabase Edge Function: sendpulse-eventos
// Webhook de SendPulse (Configuración del bot → Webhooks) que guarda cada mensaje entrante y saliente
// en agente_eventos para verlo en vivo en el CRM. Autenticación: ?k=<token> contra secretos_internos.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

// Kyrios multicuenta (migración 038): esta función trabaja solo con la cuenta de Motobox.
const MOTOBOX = '4d6f746f-626f-4000-8000-000000000001'
import { normalizar, eventosDelBody, claveTelefono, leadDesdeEvento, esRespuestaAPublicacion } from './eventos.ts'
import { crearClienteSendPulse } from './sendpulse.ts'
import { textoStock } from './stock.ts'

const json = (payload: unknown, status: number) =>
  new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } })

let tokenCache: string | null = null

// Stock real del inventario para Valen: se guarda en la variable {{stock}} de cada contacto que escribe.
const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const sendpulse = crearClienteSendPulse({ apiUrl: env('SENDPULSE_API_URL'), clientId: env('SENDPULSE_CLIENT_ID'), clientSecret: env('SENDPULSE_CLIENT_SECRET'), timeoutMs: 6000, esperasMs: [] })
let stockCache: { texto: string; vence: number } | null = null
const stockPorContacto = new Map<string, number>()
// deno-lint-ignore no-explicit-any
async function stockActual(db: any): Promise<string | null> {
  if (stockCache && stockCache.vence > Date.now()) return stockCache.texto
  const { data, error } = await db.from('inventario_motos').select('marca, modelo, color, categoria, cilindrada').eq('cuenta_id', MOTOBOX).eq('estado', 'disponible').eq('visible_web', true).order('marca').order('modelo')
  if (error) return stockCache?.texto ?? null
  stockCache = { texto: textoStock(data ?? []), vence: Date.now() + 5 * 60_000 }
  return stockCache.texto
}

// Vendedor que consulta los DNI: sus mensajes al bot son respuestas (Aprobado / No aprobado), no consultas de clientes.
let equipoCache: { telefono: string; url: string; token: string; vence: number } | null = null
// deno-lint-ignore no-explicit-any
async function equipo(db: any) {
  if (equipoCache && equipoCache.vence > Date.now()) return equipoCache
  const [{ data: cfg }, { data: tok }] = await Promise.all([
    db.from('crm_config').select('clave, valor').eq('cuenta_id', MOTOBOX).in('clave', ['aviso_dni_telefono', 'aviso_dni_url']),
    db.from('secretos_internos').select('valor').eq('clave', 'push_token').maybeSingle(),
  ])
  const v = Object.fromEntries((cfg ?? []).map((f: { clave: string; valor: unknown }) => [f.clave, String(f.valor ?? '')]))
  equipoCache = { telefono: claveTelefono(v.aviso_dni_telefono ?? ''), url: v.aviso_dni_url ?? '', token: tok?.valor ?? '', vence: Date.now() + 5 * 60_000 }
  return equipoCache
}

// Interruptor de Valen en código (crm_config.valen_codigo_modo). Se lee como mucho una vez por minuto.
let valenCache: { prendido: boolean; vence: number } | null = null
// deno-lint-ignore no-explicit-any
async function valenCodigoPrendido(db: any): Promise<boolean> {
  if (valenCache && valenCache.vence > Date.now()) return valenCache.prendido
  const { data } = await db.from('crm_config').select('valor').eq('cuenta_id', MOTOBOX).eq('clave', 'valen_codigo_modo').maybeSingle()
  const modo = String(data?.valor ?? 'apagado')
  valenCache = { prendido: modo === 'prueba' || modo === 'activo', vence: Date.now() + 60_000 }
  return valenCache.prendido
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true }, 200) // SendPulse a veces prueba la URL con GET

  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')

  if (!tokenCache) {
    const { data } = await db.from('secretos_internos').select('valor').eq('clave', 'agente_webhook_token').maybeSingle()
    tokenCache = data?.valor ?? null
  }
  const k = new URL(req.url).searchParams.get('k')
  if (!tokenCache || k !== tokenCache) return json({ error: 'No autorizado' }, 401)

  let body: unknown
  try { body = await req.json() } catch { return json({ error: 'JSON inválido' }, 400) }

  // A cada contacto que escribe se le actualiza {{stock}} (como mucho cada 10 minutos por contacto). Arranca primero
  // y en paralelo para que el agente de SendPulse ya lo tenga cuando responde.
  const entrantes = eventosDelBody(body).map(normalizar).filter((e) => e.tipo === 'mensaje_entrante' && e.contact_id
    && (e.canal === 'whatsapp' || e.canal === 'instagram') && (stockPorContacto.get(e.contact_id) ?? 0) < Date.now() - 10 * 60_000)
  const stockEnCurso = entrantes.length ? (async () => {
    const texto = await stockActual(db)
    if (!texto) return
    await Promise.all(entrantes.map(async (e) => {
      stockPorContacto.set(e.contact_id!, Date.now())
      const r = await sendpulse.guardarVariable(e.contact_id!, 'stock', texto, e.canal as 'whatsapp' | 'instagram')
      if (!r.ok) console.error('No se pudo guardar el stock en SendPulse', r.error)
    }))
  })().catch(() => {}) : Promise.resolve()

  const filas = []
  const creados = new Map<string, string>()
  const eq = await equipo(db)
  const respuestas: Promise<unknown>[] = []
  const delEquipo = new Set<string>()
  for (const ev of eventosDelBody(body)) {
    const e = normalizar(ev)
    if (e.tipo === 'mensaje_entrante' && eq.telefono.length >= 8 && e.telefono && claveTelefono(e.telefono) === eq.telefono) {
      if (eq.url && eq.token) {
        respuestas.push(fetch(eq.url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-push-secret': eq.token },
          body: JSON.stringify({ accion: 'respuesta', texto: e.texto, crudo: JSON.stringify(ev.info ?? {}).slice(0, 5000), contact_id: e.contact_id }),
        }).catch((err) => console.error('No se pudo pasar la respuesta del vendedor', String(err))))
      }
      if (e.contact_id) delEquipo.add(e.contact_id)
      filas.push({ ...e, lead_id: null, raw: ev })
      continue
    }
    // Un mensaje que mandó un vendedor desde el CRM ya quedó guardado (autor humano) por enviar-mensaje:
    // SendPulse lo vuelve a avisar como saliente y no hay que duplicarlo.
    if (e.tipo === 'mensaje_saliente' && e.contact_id && e.texto) {
      // Lo mismo con lo que mandó Valen en código (valen-agente): ya lo guardó con autor agente.
      const { data: yaEsta } = await db.from('agente_eventos').select('id').eq('cuenta_id', MOTOBOX).eq('contact_id', e.contact_id)
        .in('autor', ['humano', 'agente']).eq('texto', e.texto).gte('created_at', new Date(Date.now() - 5 * 60000).toISOString()).limit(1)
      if (yaEsta?.length) continue
    }
    let leadId: string | null = null
    if (e.contact_id) {
      const { data } = await db.from('leads').select('id').eq('cuenta_id', MOTOBOX).eq('sendpulse_contact_id', e.contact_id).order('created_at', { ascending: false }).limit(1)
      leadId = data?.[0]?.id ?? null
    }
    if (!leadId && e.telefono && claveTelefono(e.telefono).length >= 8) {
      const clave = claveTelefono(e.telefono)
      const { data } = await db.from('leads').select('id, telefono').eq('cuenta_id', MOTOBOX).ilike('telefono', `%${clave.slice(-6)}%`).order('created_at', { ascending: false }).limit(30)
      leadId = (data ?? []).find((l) => l.telefono && claveTelefono(l.telefono) === clave)?.id ?? null
    }
    if (!leadId && e.contact_id && creados.has(e.contact_id)) leadId = creados.get(e.contact_id) ?? null
    // Primera consulta real: se carga el lead al toque, sin esperar a que el bot junte los datos.
    if (!leadId) {
      const nuevo = leadDesdeEvento(e, esRespuestaAPublicacion(ev))
      if (nuevo) {
        const { data: lead, error } = await db.from('leads').insert(nuevo).select('id').single()
        if (error) console.error('No se pudo crear el lead', error.message)
        else { leadId = lead.id; creados.set(e.contact_id!, lead.id) }
      }
    }
    // El raw queda para revisar formatos nuevos; se recorta para no inflar la tabla.
    const raw = JSON.stringify(ev)
    filas.push({ ...e, lead_id: leadId, raw: raw.length > 20000 ? { recortado: true, title: ev.title } : ev })
  }

  await stockEnCurso
  // Las respuestas al vendedor (asistente) pueden tardar unos segundos: se terminan en segundo plano para que
  // SendPulse no corte el webhook y lo reintente (eso duplicaría los mensajes).
  const enCurso = Promise.all(respuestas)
  // deno-lint-ignore no-explicit-any
  const runtime = (globalThis as any).EdgeRuntime
  if (runtime?.waitUntil) runtime.waitUntil(enCurso)
  else await enCurso

  if (filas.length) {
    const { data: guardados, error } = await db.from('agente_eventos').insert(filas).select('id, tipo, canal, contact_id, telefono, nombre')
    if (error) {
      console.error('No se pudo guardar el evento', error.message)
      return json({ error: 'No se pudo guardar' }, 500)
    }
    // Valen en código: se le pasa el último mensaje de cada cliente (los del vendedor de los DNI no, no tienen lead).
    if (await valenCodigoPrendido(db)) {
      const ultimos = new Map<string, Record<string, unknown>>()
      for (const g of guardados ?? []) {
        if (g.tipo === 'mensaje_entrante' && g.contact_id && !delEquipo.has(g.contact_id)) ultimos.set(g.contact_id, g)
      }
      const avisos = Promise.all([...ultimos.values()].map((g) => fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/valen-agente?k=${encodeURIComponent(tokenCache!)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contact_id: g.contact_id, canal: g.canal, evento_id: g.id, telefono: g.telefono, nombre: g.nombre }),
      }).catch((err) => console.error('No se pudo avisar a valen-agente', String(err)))))
      if (runtime?.waitUntil) runtime.waitUntil(avisos)
      else await avisos
    }
  }
  return json({ ok: true, guardados: filas.length }, 200)
})
