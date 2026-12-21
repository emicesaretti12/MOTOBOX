// Supabase Edge Function: valen-agente
// Valen en código: contesta los mensajes de WhatsApp e Instagram con Claude, sin el agente de IA de SendPulse.
// SendPulse sigue siendo el canal (recibe y manda los mensajes); el "cerebro" corre acá.
//
//   sendpulse-eventos (webhook de SendPulse) guarda el mensaje en agente_eventos y llama a esta función con
//   { contact_id, canal, evento_id, telefono, nombre }. Autenticación: ?k=<agente_webhook_token> (secretos_internos).
//
//   1. Mira crm_config (valen_codigo_modo: apagado | prueba | activo) y si este contacto le toca.
//   2. Espera unos segundos por si el cliente manda varios mensajes seguidos; solo contesta el último.
//   3. No contesta si una persona del local escribió en el chat hace poco.
//   4. Arma el historial (agente_eventos), lo que ya sabe el CRM (leads) y el stock, y llama a Claude con
//      herramientas. Las herramientas pegan en sendpulse-whatsapp-webhook igual que hoy el flujo de SendPulse.
//   5. Manda la respuesta por la API de SendPulse y la guarda en agente_eventos (autor agente).
//
// Secretos: ANTHROPIC_API_KEY, SENDPULSE_* y SENDPULSE_WEBHOOK_SECRET (los mismos de las otras funciones).
// Opcionales: VALEN_MODELO (por defecto claude-haiku-5-5), VALEN_EFFORT (low | medium | high, por defecto low).
// Desplegar con --no-verify-jwt (la llama otra función, no un usuario logueado).

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk@1'
import { crearClienteSendPulse } from './sendpulse.ts'
import { textoStock } from './stock.ts'
import { PROMPT_BASE, promptConversacion, modoDelLead } from './prompt.ts'
import {
  leerConfig, atiendeContacto, decidir, historialParaClaude, HERRAMIENTAS, pedidoWebhook, resultadoParaClaude,
  ejecutarAgente, type Config, type Canal, type EventoChat, type RespuestaClaude,
} from './logica.ts'

const MOTOBOX = '4d6f746f-626f-4000-8000-000000000001'
const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const MODELO = env('VALEN_MODELO') || 'claude-haiku-5-5'
const EFFORT = (['low', 'medium', 'high'].includes(env('VALEN_EFFORT')) ? env('VALEN_EFFORT') : 'low') as 'low' | 'medium' | 'high'

const json = (payload: unknown, status: number) =>
  new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } })

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })
const claude = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY'), timeout: 60_000, maxRetries: 2 })
const sendpulse = crearClienteSendPulse({
  apiUrl: env('SENDPULSE_API_URL') || 'https://api.sendpulse.com', clientId: env('SENDPULSE_CLIENT_ID'), clientSecret: env('SENDPULSE_CLIENT_SECRET'),
  // Un mensaje al cliente no se reintenta si SendPulse tardó: podría llegarle dos veces.
  timeoutMs: 15000, esperasMs: [800],
})

let tokenCache: string | null = null
let cfgCache: { cfg: Config; vence: number } | null = null
let stockCache: { texto: string; vence: number } | null = null

async function config(): Promise<Config> {
  if (cfgCache && cfgCache.vence > Date.now()) return cfgCache.cfg
  const { data } = await db.from('crm_config').select('clave, valor').eq('cuenta_id', MOTOBOX).like('clave', 'valen_codigo_%')
  cfgCache = { cfg: leerConfig(data ?? []), vence: Date.now() + 60_000 }
  return cfgCache.cfg
}

async function stock(): Promise<string | null> {
  if (stockCache && stockCache.vence > Date.now()) return stockCache.texto
  const { data, error } = await db.from('inventario_motos').select('marca, modelo, color, categoria, cilindrada')
    .eq('cuenta_id', MOTOBOX).eq('estado', 'disponible').eq('visible_web', true).order('marca').order('modelo')
  if (error) return stockCache?.texto ?? null
  stockCache = { texto: textoStock(data ?? []), vence: Date.now() + 5 * 60_000 }
  return stockCache.texto
}

async function eventosDe(contactId: string): Promise<EventoChat[]> {
  const { data } = await db.from('agente_eventos').select('id, created_at, tipo, autor, texto')
    .eq('cuenta_id', MOTOBOX).eq('contact_id', contactId).in('tipo', ['mensaje_entrante', 'mensaje_saliente'])
    .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(60)
  return (data ?? []) as EventoChat[]
}

async function llamarWebhook(cuerpo: Record<string, unknown>): Promise<{ status: number; cuerpo: Record<string, unknown> | null }> {
  const res = await fetch(`${env('SUPABASE_URL')}/functions/v1/sendpulse-whatsapp-webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-webhook-secret': env('SENDPULSE_WEBHOOK_SECRET') },
    body: JSON.stringify(cuerpo),
  })
  let r: Record<string, unknown> | null = null
  try { r = await res.json() } catch { /* sin cuerpo */ }
  return { status: res.status, cuerpo: r }
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Pedido = { contact_id: string; canal: Canal; evento_id: number; telefono: string | null; nombre: string | null }

async function procesar(p: Pedido) {
  const cfg = await config()
  if (!atiendeContacto(cfg, p.canal, p.contact_id, p.telefono)) return
  if (cfg.esperaMs > 0) await dormir(cfg.esperaMs)

  const eventos = await eventosDe(p.contact_id)
  const { data: previa } = await db.from('agente_eventos').select('id').eq('cuenta_id', MOTOBOX).eq('contact_id', p.contact_id)
    .eq('raw->>respuesta_a', String(p.evento_id)).limit(1)
  const decision = decidir(eventos, p.evento_id, cfg, new Date(), !!previa?.length)
  if (!decision.responder) { console.log('Valen no contesta:', decision.motivo); return }

  const { data: leads } = await db.from('leads')
    .select('id, nombre, telefono, forma_pago, modelo_interes, anticipo, dni, estado_dni, bcra_resultado, estado, fecha_agenda')
    .eq('cuenta_id', MOTOBOX).eq('sendpulse_contact_id', p.contact_id).order('created_at', { ascending: false }).limit(1)
  const lead = (leads?.[0] ?? null) as Record<string, unknown> | null

  const ahora = new Date()
  const historial = historialParaClaude(eventos, ahora)
  if (!historial.length || historial[historial.length - 1].role !== 'user') return
  const system = [
    { type: 'text' as const, text: PROMPT_BASE, cache_control: { type: 'ephemeral' as const } },
    { type: 'text' as const, text: promptConversacion({ modo: modoDelLead(lead), canal: p.canal, ahora, stock: await stock(), lead }) },
  ]
  const ctx = { contactId: p.contact_id, canal: p.canal, telefono: p.canal === 'whatsapp' ? p.telefono : null, nombrePerfil: p.nombre }

  let resultado
  try {
    resultado = await ejecutarAgente(historial, {
      crear: async (messages) => await claude.messages.create({
        model: MODELO,
        max_tokens: 4000,
        output_config: { effort: EFFORT },
        system,
        tools: HERRAMIENTAS.map((h) => ({ ...h, strict: true })),
        // deno-lint-ignore no-explicit-any
        messages: messages as any,
      // deno-lint-ignore no-explicit-any
      } as any) as unknown as RespuestaClaude,
      herramienta: async (nombre, input) => {
        const cuerpo = pedidoWebhook(nombre, input, ctx)
        if (!cuerpo) return JSON.stringify({ ok: false, error: 'Herramienta o datos no válidos' })
        const r = await llamarWebhook(cuerpo)
        return resultadoParaClaude(r.status, r.cuerpo)
      },
    })
  } catch (e) {
    console.error('Claude no respondió', e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : String(e))
    resultado = null
  }

  // Si mientras pensaba llegó otro mensaje del cliente, contesta la próxima vuelta (con todo junto).
  const recientes = await eventosDe(p.contact_id)
  if (recientes[0] && recientes[0].id !== p.evento_id) { console.log('Valen no contesta: llegó un mensaje más nuevo'); return }

  if (!resultado?.texto) {
    // Sin respuesta (error o rechazo del modelo): que lo agarre una persona, nunca dejar al cliente sin nadie.
    await llamarWebhook({ ...pedidoWebhook('derivar_asesor', { motivo: 'Valen (código) no pudo responder: contestar a mano' }, ctx) })
    await db.from('agente_eventos').insert({
      cuenta_id: MOTOBOX, canal: p.canal, tipo: 'otro', autor: 'sistema', contact_id: p.contact_id, telefono: p.telefono, nombre: p.nombre,
      lead_id: lead?.id ?? null, texto: 'Valen no pudo responder: se pasó a un asesor',
      raw: { valen_codigo: true, respuesta_a: p.evento_id, stop_reason: resultado?.stop_reason ?? 'error', modelo: MODELO },
    })
    return
  }

  const envio = await sendpulse.enviarTexto(p.contact_id, resultado.texto, p.canal)
  if (!envio.ok) console.error('SendPulse no mandó la respuesta de Valen', envio.error)
  await db.from('agente_eventos').insert({
    cuenta_id: MOTOBOX, canal: p.canal, tipo: 'mensaje_saliente', autor: 'agente', contact_id: p.contact_id, telefono: p.telefono,
    nombre: p.nombre, lead_id: lead?.id ?? null, texto: envio.ok ? resultado.texto : `[NO ENVIADO] ${resultado.texto}`,
    raw: {
      valen_codigo: true, respuesta_a: p.evento_id, modelo: MODELO, effort: EFFORT, vueltas: resultado.vueltas, usage: resultado.usage,
      herramientas: resultado.herramientas.map((h) => ({ nombre: h.nombre, resultado: h.resultado.slice(0, 500) })),
      ...(envio.ok ? {} : { error_envio: envio.error }),
    },
  })
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: true }, 200)
  if (!tokenCache) {
    const { data } = await db.from('secretos_internos').select('valor').eq('clave', 'agente_webhook_token').maybeSingle()
    tokenCache = data?.valor ?? null
  }
  if (!tokenCache || new URL(req.url).searchParams.get('k') !== tokenCache) return json({ error: 'No autorizado' }, 401)

  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'JSON inválido' }, 400) }
  const pedido: Pedido = {
    contact_id: String(body.contact_id ?? ''),
    canal: body.canal === 'instagram' ? 'instagram' : 'whatsapp',
    evento_id: Number(body.evento_id),
    telefono: typeof body.telefono === 'string' ? body.telefono : null,
    nombre: typeof body.nombre === 'string' ? body.nombre : null,
  }
  if (!pedido.contact_id || !Number.isFinite(pedido.evento_id)) return json({ error: 'Faltan contact_id o evento_id' }, 400)

  // Se contesta enseguida y se trabaja en segundo plano: el que llama no espera a Claude.
  const trabajo = procesar(pedido).catch((e) => console.error('Error en valen-agente', String(e)))
  // deno-lint-ignore no-explicit-any
  const runtime = (globalThis as any).EdgeRuntime
  if (runtime?.waitUntil) runtime.waitUntil(trabajo)
  else await trabajo
  return json({ ok: true }, 202)
})
