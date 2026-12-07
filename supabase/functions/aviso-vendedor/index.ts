// Supabase Edge Function: aviso-vendedor
//
// 1) Aviso (body { lead_id }): la llama la base (trigger trg_leads_aviso_dni, migración 032) cuando un DNI pasa la
//    precalificación del BCRA (o entra a la cola de verificación sin BCRA, p. ej. con tarjeta). Le pide por WhatsApp al vendedor que consulta los DNI (crm_config.aviso_dni_telefono)
//    que lo consulte en la financiera, con dos botones: "Aprobado" y "No aprobado". También dispara el aviso push.
// 2) Respuesta (body { accion: 'respuesta', texto, crudo, contact_id }): la llama sendpulse-eventos cuando ese vendedor
//    contesta. Aprobado -> el lead queda aprobado y asignado a él, y le pasa el contacto para que le hable.
//    No aprobado -> el lead queda rechazado y al cliente se le pide el DNI de un familiar (vuelve a la calificación de Valen).
//
// Los mensajes son texto libre (sin plantilla): Meta solo los entrega dentro de las 24 h desde el último mensaje de esa
// persona al número de Motobox. Autenticación: header x-push-secret = secretos_internos.push_token. verify_jwt = false.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { crearClienteSendPulse } from './sendpulse.ts'
import {
  textoAvisoDni, textoAvisoDniSinBotones, botonesDni, telefonoWhatsApp, fueraDeVentana, leerRespuesta,
  textoAprobadoVendedor, textoRechazadoVendedor, textoPedirOtroDni,
} from './logica.ts'
import {
  intencion, armarDia, textoHoy, textoLista, textoResumen, textoMenu, botonesMenu, inicioDelDia, type LeadAsistente,
} from './asistente.ts'

const env = (n: string) => (Deno.env.get(n) ?? '').trim()
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } })

// Kyrios multicuenta (migración 038): esta función trabaja solo con la cuenta de Motobox.
const MOTOBOX = '4d6f746f-626f-4000-8000-000000000001'
const sendpulse = crearClienteSendPulse({ apiUrl: env('SENDPULSE_API_URL'), clientId: env('SENDPULSE_CLIENT_ID'), clientSecret: env('SENDPULSE_CLIENT_SECRET') })
const json = (p: unknown, status = 200) => new Response(JSON.stringify(p), { status, headers: { 'Content-Type': 'application/json' } })
const ahoraAR = () => new Date().toLocaleString('es-AR', { timeZone: 'America/Argentina/Cordoba' })
const CAMPOS_DIA = 'id, nombre, telefono, modelo_interes, forma_pago, estado, estado_dni, bcra_resultado, created_at, caliente_at, ' +
  'caliente_atendido_at, caliente_motivo, fecha_agenda, proximo_contacto_at, ultimo_contacto_at, contacto_intentos, duplicado_de'
const CAMPOS = 'id, nombre, telefono, dni, dni_titular_relacion, modelo_interes, forma_pago, anticipo, bcra_situacion, bcra_resultado, estado_dni, origen, notas, sendpulse_contact_id'

async function config() {
  const { data } = await db.from('crm_config').select('clave, valor').eq('cuenta_id', MOTOBOX)
    .in('clave', ['aviso_dni_activo', 'aviso_dni_telefono', 'aviso_dni_vendedor_id', 'whatsapp_bot_id', 'push_url',
      'aviso_plantilla', 'aviso_plantilla_idioma', 'aviso_plantilla_ultima'])
  return Object.fromEntries((data ?? []).map((f) => [f.clave, f.valor])) as Record<string, unknown>
}

async function anotar(lead: { id: string; notas?: string | null }, texto: string) {
  const { data } = await db.from('leads').select('notas').eq('id', lead.id).maybeSingle()
  await db.from('leads').update({ notas: `${data?.notas ?? lead.notas ?? ''}\n[${ahoraAR()}] ${texto}` }).eq('id', lead.id)
}

// Contacto de SendPulse del vendedor (el último que le escribió al bot desde ese número), para pausar a Valen con él.
async function contactoDe(telefono: string): Promise<string | null> {
  const { data } = await db.from('agente_eventos').select('contact_id').eq('cuenta_id', MOTOBOX).eq('canal', 'whatsapp')
    .like('telefono', `%${telefono.slice(-10)}`).not('contact_id', 'is', null).order('created_at', { ascending: false }).limit(1)
  return data?.[0]?.contact_id ?? null
}

async function nombreVendedor(id: unknown): Promise<string> {
  if (!id) return ''
  const { data } = await db.from('profiles').select('full_name').eq('id', String(id)).maybeSingle()
  return data?.full_name ?? ''
}

async function avisar(leadId: string, cfg: Record<string, unknown>) {
  const { data: lead } = await db.from('leads').select(CAMPOS).eq('id', leadId).eq('cuenta_id', MOTOBOX).maybeSingle()
  // Todo DNI que entra a la cola de verificación (pendiente). Los que el BCRA descartó no llegan acá.
  if (!lead || !lead.dni || (lead.estado_dni !== 'pendiente' && lead.bcra_resultado !== 'apto') || lead.bcra_resultado === 'no_apto') return json({ ok: true, omitido: 'sin DNI para consultar' })

  const { data: tokenPush } = await db.from('secretos_internos').select('valor').eq('clave', 'push_token').maybeSingle()
  if (cfg.push_url && tokenPush?.valor) {
    fetch(String(cfg.push_url), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-push-secret': tokenPush.valor }, body: JSON.stringify({ lead_id: lead.id }) }).catch(() => {})
  }

  const telefono = telefonoWhatsApp(String(cfg.aviso_dni_telefono ?? ''))
  const botId = String(cfg.whatsapp_bot_id ?? '')
  if (!telefono || !botId) {
    await anotar(lead, 'Aviso para consultar el DNI: no configurado (falta el teléfono del vendedor)')
    return json({ ok: true, whatsapp: 'no configurado' })
  }
  const vendedor = await nombreVendedor(cfg.aviso_dni_vendedor_id)
  const { data: aviso } = await db.from('avisos_dni').insert({ lead_id: lead.id, telefono, dni: lead.dni }).select('id').single()

  // Valen no le contesta al vendedor (si no, le respondería a los botones como a un cliente).
  const contacto = await contactoDe(telefono)
  if (contacto) await pausarValen(contacto)

  const envio = await mandarAviso(lead, vendedor, botId, telefono)
  if (envio.ok && aviso) await db.from('avisos_dni').update({ entregado_at: new Date().toISOString() }).eq('id', aviso.id)
  let resultado = envio.ok ? 'enviado'
    : fueraDeVentana(envio.error) ? 'en espera: el vendedor no le escribió al WhatsApp de Motobox en las últimas 24 h. Le llega apenas escriba cualquier cosa'
    : `no llegó (${envio.error})`
  if (!envio.ok && fueraDeVentana(envio.error)) resultado += await despertar(cfg, botId, telefono)
  await anotar(lead, `Aviso por WhatsApp para consultar el DNI: ${resultado}`)
  return json({ ok: true, whatsapp: resultado })
}

async function mandarAviso(lead: Record<string, unknown> & { id: string }, vendedor: string, botId: string, telefono: string) {
  let envio = await sendpulse.enviarBotonesPorTelefono(botId, telefono, textoAvisoDni(lead, vendedor), botonesDni(lead.id))
  if (!envio.ok && !fueraDeVentana(envio.error)) {
    console.error('Botones no aceptados, se manda texto', envio.error)
    envio = await sendpulse.enviarTextoPorTelefono(botId, telefono, textoAvisoDniSinBotones(lead, vendedor))
  }
  return envio
}

// Valen pausado para el vendedor: una semana, y se renueva cada vez que escribe.
async function pausarValen(contacto: string) {
  const r = await sendpulse.pausarBot(contacto, 10080)
  if (!r.ok) await sendpulse.pausarBot(contacto, 1440)
}

// Fuera de las 24 h el texto libre no llega. Si hay una plantilla aprobada (crm_config.aviso_plantilla), se le manda
// una vez cada 20 h para que toque el botón: eso abre la ventana y le llegan los DNI en espera. La cobra Meta.
async function despertar(cfg: Record<string, unknown>, botId: string, telefono: string): Promise<string> {
  const plantilla = String(cfg.aviso_plantilla ?? '').trim()
  if (!plantilla) return ''
  const ultima = Date.parse(String(cfg.aviso_plantilla_ultima ?? ''))
  if (Number.isFinite(ultima) && Date.now() - ultima < 20 * 36e5) return ' (ya se le mandó la plantilla para que abra el chat)'
  const r = await sendpulse.enviarPlantillaPorTelefono(botId, telefono, plantilla, String(cfg.aviso_plantilla_idioma ?? 'es_AR'))
  if (r.ok) {
    await db.from('crm_config').update({ valor: new Date().toISOString() }).eq('clave', 'aviso_plantilla_ultima').eq('cuenta_id', MOTOBOX)
    return ' (se le mandó la plantilla para que abra el chat)'
  }
  console.error('No se pudo mandar la plantilla', r.error)
  return ` (la plantilla tampoco salió: ${r.error})`
}

// Los avisos que no llegaron por la regla de las 24 h se mandan apenas el vendedor escribe.
async function entregarEnEspera(cfg: Record<string, unknown>, botId: string, telefono: string, todos = false) {
  let q = db.from('avisos_dni').select('id, lead_id').eq('cuenta_id', MOTOBOX).is('resultado', null)
    .gte('enviado_at', new Date(Date.now() - 14 * 24 * 36e5).toISOString()).order('enviado_at', { ascending: true }).limit(8)
  if (!todos) q = q.is('entregado_at', null)
  const { data: avisos } = await q
  const vendedor = await nombreVendedor(cfg.aviso_dni_vendedor_id)
  let enviados = 0
  const vistos = new Set<string>()
  for (const a of avisos ?? []) {
    if (vistos.has(a.lead_id)) continue
    vistos.add(a.lead_id)
    const { data: lead } = await db.from('leads').select(CAMPOS).eq('id', a.lead_id).maybeSingle()
    if (!lead || lead.estado_dni === 'aprobado' || lead.estado_dni === 'rechazado') {
      await db.from('avisos_dni').update({ entregado_at: new Date().toISOString() }).eq('id', a.id)
      continue
    }
    const r = await mandarAviso(lead, vendedor, botId, telefono)
    if (!r.ok) break
    enviados++
    await db.from('avisos_dni').update({ entregado_at: new Date().toISOString() }).eq('id', a.id)
  }
  return enviados
}

async function leadsDelDia(): Promise<LeadAsistente[]> {
  const { data, error } = await db.from('leads').select(CAMPOS_DIA).eq('cuenta_id', MOTOBOX).in('estado', ['nuevo', 'contactado', 'en_negociacion'])
    .is('duplicado_de', null).gte('updated_at', new Date(Date.now() - 45 * 24 * 36e5).toISOString()).limit(2000)
  if (error) console.error('No se pudieron leer los leads', error.message)
  return (data ?? []) as unknown as LeadAsistente[]
}

// El vendedor le escribió al número de Motobox: le contesta el asistente (nunca Valen).
async function asistente(body: Record<string, unknown>, cfg: Record<string, unknown>) {
  const telefono = telefonoWhatsApp(String(cfg.aviso_dni_telefono ?? ''))
  const botId = String(cfg.whatsapp_bot_id ?? '')
  if (!telefono || !botId) return json({ ok: true, omitido: 'sin vendedor configurado' })
  if (body.contact_id) await pausarValen(String(body.contact_id))
  const nombre = (await nombreVendedor(cfg.aviso_dni_vendedor_id)).split(/\s+/)[0] ?? ''
  const enEspera = await entregarEnEspera(cfg, botId, telefono)

  // Botones Aprobado / No aprobado, o "aprobado" escrito a mano.
  if (leerRespuesta(String(body.texto ?? ''), String(body.crudo ?? ''))) return await responder(body, cfg)

  const quiere = intencion(String(body.texto ?? ''))
  const decir = (texto: string) => sendpulse.enviarTextoPorTelefono(botId, telefono, texto)
  if (quiere === 'gracias') { await decir('¡De nada! 💪 Cualquier cosa escribime *Hoy* o *DNI*.'); return json({ ok: true, intencion: quiere }) }
  if (quiere === 'menu') {
    if (enEspera) return json({ ok: true, intencion: 'avisos en espera', enviados: enEspera })
    const r = await sendpulse.enviarBotonesPorTelefono(botId, telefono, textoMenu(nombre), botonesMenu)
    if (!r.ok) await decir(textoMenu(nombre))
    return json({ ok: true, intencion: quiere })
  }
  if (quiere === 'dni') {
    const reenviados = enEspera ? 0 : await entregarEnEspera(cfg, botId, telefono, true)
    if (!enEspera && !reenviados) await decir('No hay ningún DNI esperando que lo consultes 👍 Cuando entre uno te lo mando al toque.')
    return json({ ok: true, intencion: quiere, enviados: enEspera + reenviados })
  }

  const ahora = new Date()
  const leads = await leadsDelDia()
  const dia = armarDia(leads, ahora)
  let texto = ''
  if (quiere === 'hoy') texto = textoHoy(dia, nombre)
  else if (quiere === 'citas') texto = textoLista('📅 *Citas de hoy*', dia.citas, 'Hoy no hay citas agendadas 📅', (l) => (l.fecha_agenda ? new Date(l.fecha_agenda).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Cordoba', hour: '2-digit', minute: '2-digit' }) : ''))
  else if (quiere === 'seguimientos') texto = textoLista('🔁 *Seguimientos para hoy*', dia.seguimientos, 'Hoy no tenés seguimientos pendientes 👌')
  else if (quiere === 'nuevos') {
    const hoy0 = inicioDelDia(ahora)
    const nuevos = leads.filter((l) => l.created_at && Date.parse(l.created_at) >= hoy0).sort((a, b) => Date.parse(b.created_at!) - Date.parse(a.created_at!))
    texto = textoLista('🆕 *Entraron hoy*', nuevos, 'Hoy todavía no entró nadie nuevo.')
  } else {
    const hoy0 = inicioDelDia(ahora)
    const { count } = await db.from('avisos_dni').select('id', { count: 'exact', head: true }).eq('cuenta_id', MOTOBOX).is('resultado', null)
      .gte('enviado_at', new Date(Date.now() - 14 * 24 * 36e5).toISOString())
    texto = textoResumen(dia, leads.filter((l) => l.created_at && Date.parse(l.created_at) >= hoy0).length, count ?? 0)
  }
  const r = await decir(texto)
  if (!r.ok) console.error('El asistente no pudo responder', r.error)
  return json({ ok: r.ok, intencion: quiere })
}

// Resumen de la mañana (lo dispara el cron). Si el vendedor no escribió en 24 h, va la plantilla (si hay).
async function resumenDiario(cfg: Record<string, unknown>) {
  const telefono = telefonoWhatsApp(String(cfg.aviso_dni_telefono ?? ''))
  const botId = String(cfg.whatsapp_bot_id ?? '')
  if (!telefono || !botId) return json({ ok: true, omitido: 'sin vendedor configurado' })
  const nombre = (await nombreVendedor(cfg.aviso_dni_vendedor_id)).split(/\s+/)[0] ?? ''
  const texto = `☀️ ¡Buen día! ${textoHoy(armarDia(await leadsDelDia()), nombre)}`
  const r = await sendpulse.enviarTextoPorTelefono(botId, telefono, texto)
  if (r.ok) return json({ ok: true, enviado: true })
  const extra = fueraDeVentana(r.error) ? await despertar(cfg, botId, telefono) : ''
  return json({ ok: true, enviado: false, error: r.error, plantilla: extra })
}

// SendPulse cambia el id de los botones por uno propio (base64 con el element_id). Con ese element_id se busca el
// mensaje de aviso que se tocó (quedó guardado en agente_eventos) y de ahí el DNI, para resolver el pedido correcto
// aunque haya varios pendientes.
async function dniDelBoton(crudo: string, telefono: string | null): Promise<string | null> {
  const ids = [...crudo.matchAll(/"(eyJ[A-Za-z0-9+/=_-]{20,})"/g)].map((m) => m[1])
  const elementos: string[] = []
  for (const id of ids) {
    try { const d = JSON.parse(atob(id.replace(/-/g, '+').replace(/_/g, '/'))); if (d?.element_id) elementos.push(String(d.element_id)) } catch { /* no es un id de botón */ }
  }
  if (!elementos.length || !telefono) return null
  const { data } = await db.from('agente_eventos').select('texto, raw').eq('cuenta_id', MOTOBOX).eq('tipo', 'mensaje_saliente')
    .like('telefono', `%${telefono.slice(-10)}`).order('created_at', { ascending: false }).limit(60)
  const aviso = (data ?? []).find((e) => elementos.some((el) => JSON.stringify(e.raw ?? {}).includes(el)))
  return /🪪 \*(\d{7,8})\*/.exec(aviso?.texto ?? '')?.[1] ?? null
}

async function responder(body: Record<string, unknown>, cfg: Record<string, unknown>) {
  const decision = leerRespuesta(String(body.texto ?? ''), String(body.crudo ?? ''))
  if (!decision) return json({ ok: true, omitido: 'no es una respuesta de DNI' })
  const dni = decision.leadId ? null : await dniDelBoton(String(body.crudo ?? ''), telefonoWhatsApp(String(cfg.aviso_dni_telefono ?? '')))
  const telefono = telefonoWhatsApp(String(cfg.aviso_dni_telefono ?? ''))
  const botId = String(cfg.whatsapp_bot_id ?? '')
  const alVendedor = (texto: string) => telefono && botId ? sendpulse.enviarTextoPorTelefono(botId, telefono, texto) : Promise.resolve(null)

  // Con botón se sabe qué lead es; si escribió a mano, el último DNI pendiente.
  let q = db.from('avisos_dni').select('id, lead_id, resultado').order('enviado_at', { ascending: false }).limit(1)
  q = decision.leadId ? q.eq('lead_id', decision.leadId) : dni ? q.eq('dni', dni) : q.is('resultado', null)
  const { data: avisos } = await q
  const aviso = avisos?.[0]
  if (!aviso) {
    await alVendedor('No tengo ningún DNI pendiente de respuesta 👍')
    return json({ ok: true, omitido: 'sin pendientes' })
  }
  if (aviso.resultado) {
    await alVendedor(`Ese DNI ya estaba marcado como ${aviso.resultado === 'aprobado' ? 'APROBADO' : 'NO APROBADO'} 👍`)
    return json({ ok: true, omitido: 'ya resuelto' })
  }
  const { data: lead } = await db.from('leads').select(CAMPOS).eq('id', aviso.lead_id).maybeSingle()
  if (!lead) return json({ ok: true, omitido: 'lead borrado' })
  await db.from('avisos_dni').update({ resultado: decision.resultado, resuelto_at: new Date().toISOString() }).eq('id', aviso.id)

  const ahora = new Date().toISOString()
  if (decision.resultado === 'aprobado') {
    await db.from('leads').update({
      estado_dni: 'aprobado', dni_actualizado_at: ahora, prioridad: 'alta',
      vendedor_asignado: cfg.aviso_dni_vendedor_id ? String(cfg.aviso_dni_vendedor_id) : undefined,
      caliente_at: ahora, caliente_atendido_at: null,
    }).eq('id', lead.id)
    await anotar(lead, 'DNI APROBADO por la financiera (respondió el vendedor por WhatsApp)')
    if (lead.sendpulse_contact_id) await sendpulse.guardarVariable(lead.sendpulse_contact_id, 'estado_dni', 'aprobado', lead.origen === 'instagram' ? 'instagram' : 'whatsapp')
    await alVendedor(textoAprobadoVendedor(lead))
    return json({ ok: true, resultado: 'aprobado' })
  }

  await db.from('leads').update({ estado_dni: 'rechazado', dni_actualizado_at: ahora }).eq('id', lead.id)
  let avisado = false
  if (lead.sendpulse_contact_id) {
    const canal = lead.origen === 'instagram' ? 'instagram' : 'whatsapp'
    // Vuelve a la calificación de Valen para que el DNI del familiar se consulte igual que el primero.
    for (const v of ['estado_dni', 'bot_estado', 'precalificacion', 'pedir_otro_dni']) await sendpulse.guardarVariable(lead.sendpulse_contact_id, v, '', canal)
    const envio = await sendpulse.enviarTexto(lead.sendpulse_contact_id, textoPedirOtroDni(lead), canal)
    avisado = envio.ok
    if (!envio.ok) console.error('No se pudo pedir otro DNI', envio.error)
  }
  await anotar(lead, `DNI NO APROBADO por la financiera (respondió el vendedor por WhatsApp). ${avisado ? 'Se le pidió el DNI de un familiar.' : 'No se le pudo escribir al cliente.'}`)
  await alVendedor(textoRechazadoVendedor(lead, avisado))
  return json({ ok: true, resultado: 'rechazado', cliente_avisado: avisado })
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405)
  const secreto = req.headers.get('x-push-secret') ?? ''
  const { data: token } = await db.from('secretos_internos').select('valor').eq('clave', 'push_token').maybeSingle()
  if (!secreto || !token?.valor || secreto !== token.valor) return json({ error: 'No autorizado' }, 401)

  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'Pedido inválido' }, 400) }

  const cfg = await config()
  if (cfg.aviso_dni_activo !== true && cfg.aviso_dni_activo !== 'true') return json({ ok: true, omitido: 'apagado' })
  if (body.accion === 'respuesta') return await asistente(body, cfg)
  if (body.accion === 'resumen_diario') return await resumenDiario(cfg)
  return await avisar(String(body.lead_id ?? ''), cfg)
})
