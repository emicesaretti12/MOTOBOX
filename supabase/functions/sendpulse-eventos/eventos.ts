// Traduce los eventos del webhook de SendPulse a filas de agente_eventos. Funciones puras (sin red).

export type Evento = {
  canal: string | null
  tipo: string
  autor: string | null
  contact_id: string | null
  telefono: string | null
  nombre: string | null
  texto: string | null
  anuncio_id: string | null
  anuncio_titulo: string | null
  ctwa_clid: string | null
}

export type Anuncio = { anuncio_id: string | null; anuncio_titulo: string | null; ctwa_clid: string | null }

// Datos del anuncio cuando el mensaje llega desde un anuncio de Meta (clic a WhatsApp o a Instagram Direct).
// WhatsApp los manda en message.referral { source_id, source_type: 'ad', headline, ctwa_clid };
// Instagram en referral { ad_id, source: 'ADS' }. Se busca el primer objeto referral no vacío.
export function anuncioDe(nodo: unknown, profundidad = 0): Anuncio {
  const vacio: Anuncio = { anuncio_id: null, anuncio_titulo: null, ctwa_clid: null }
  if (profundidad > 8 || !nodo || typeof nodo !== 'object') return vacio
  if (Array.isArray(nodo)) {
    for (const x of nodo) { const a = anuncioDe(x, profundidad + 1); if (a.anuncio_id || a.ctwa_clid) return a }
    return vacio
  }
  const o = nodo as Record<string, unknown>
  const ref = o.referral
  if (ref && typeof ref === 'object' && !Array.isArray(ref)) {
    const r = ref as Record<string, unknown>
    const tipo = String(r.source_type ?? r.source ?? r.type ?? '').toLowerCase()
    const id = str(r.ad_id) ?? (tipo === 'ad' || tipo === 'ads' || !tipo ? str(r.source_id) : null)
    const a = { anuncio_id: id, anuncio_titulo: str(r.headline) ?? str(r.ads_context_data && (r.ads_context_data as Record<string, unknown>).ad_title) ?? str(r.body), ctwa_clid: str(r.ctwa_clid) }
    if (a.anuncio_id || a.ctwa_clid) return { ...a, anuncio_titulo: a.anuncio_titulo ? a.anuncio_titulo.slice(0, 200) : null }
  }
  for (const [k, v] of Object.entries(o)) {
    if (k === 'contact' || k === 'last_message_data') continue
    const a = anuncioDe(v, profundidad + 1)
    if (a.anuncio_id || a.ctwa_clid) return a
  }
  return vacio
}

const soloDigitos = (s: string) => s.replace(/\D/g, '')
export const claveTelefono = (s: string) => soloDigitos(s).slice(-10)

function str(v: unknown): string | null {
  if (typeof v === 'string' && v.trim()) return v.trim()
  if (typeof v === 'number') return String(v)
  return null
}

// Busca el primer texto legible del mensaje sin depender de una estructura exacta,
// porque SendPulse arma el payload distinto según el canal y el tipo de mensaje.
const CLAVES_TEXTO = ['text', 'body', 'caption', 'title', 'payload']
export function textoDe(nodo: unknown, profundidad = 0): string | null {
  if (profundidad > 7 || nodo == null) return null
  if (typeof nodo === 'string') return null
  if (Array.isArray(nodo)) {
    for (const x of nodo) { const t = textoDe(x, profundidad + 1); if (t) return t }
    return null
  }
  if (typeof nodo === 'object') {
    const o = nodo as Record<string, unknown>
    for (const k of CLAVES_TEXTO) {
      const v = o[k]
      if (typeof v === 'string' && v.trim()) return v.trim()
      if (v && typeof v === 'object') { const t = textoDe(v, profundidad + 1); if (t) return t }
    }
    for (const [k, v] of Object.entries(o)) {
      if (CLAVES_TEXTO.includes(k) || k === 'contact' || k === 'bot') continue
      const t = textoDe(v, profundidad + 1)
      if (t) return t
    }
  }
  return null
}

// Tipo de adjunto cuando no hay texto (audio, imagen, etc.).
function adjuntoDe(info: unknown): string | null {
  const s = JSON.stringify(info ?? {}).toLowerCase()
  for (const [clave, nombre] of [['audio', 'Audio'], ['voice', 'Audio'], ['image', 'Imagen'], ['video', 'Video'], ['document', 'Documento'], ['sticker', 'Sticker'], ['location', 'Ubicación']]) {
    if (s.includes(`"${clave}"`) || s.includes(`"type":"${clave}"`)) return `[${nombre}]`
  }
  return null
}

// Señales de que un mensaje saliente lo mandó una persona desde el chat y no el bot.
function esHumano(ev: Record<string, unknown>): boolean {
  const s = JSON.stringify(ev.info ?? {}).toLowerCase()
  return /"(manual|operator|user_id|sent_by_user|from_operator)"\s*:\s*(true|"?[a-z0-9-]{3,})/.test(s) && !/"bot"\s*:\s*true/.test(s)
}

export function normalizar(ev: Record<string, unknown>): Evento {
  const titulo = String(ev.title ?? ev.event ?? ev.type ?? '').toLowerCase()
  const contacto = (ev.contact ?? {}) as Record<string, unknown>
  const bot = (ev.bot ?? {}) as Record<string, unknown>
  const servicio = String(ev.service ?? bot.channel ?? bot.service ?? '').toLowerCase()
  const canal = servicio.includes('whatsapp') ? 'whatsapp' : servicio.includes('instagram') ? 'instagram' : (servicio || null)

  let tipo = 'otro'
  let autor: string | null = 'sistema'
  if (titulo.includes('incoming')) { tipo = 'mensaje_entrante'; autor = 'cliente' }
  else if (titulo.includes('outgoing')) { tipo = 'mensaje_saliente'; autor = esHumano(ev) ? 'humano' : 'agente' }
  else if (titulo.includes('flow') || titulo.includes('chain')) tipo = 'flujo'

  let texto = textoDe(ev.info) ?? (tipo.startsWith('mensaje') ? adjuntoDe(ev.info) : null)
  if (tipo === 'flujo') texto = `Flujo: ${str((ev.info as Record<string, unknown>)?.flow_name) ?? str((ev.info as Record<string, unknown>)?.name) ?? texto ?? titulo}`
  if (tipo === 'otro') texto = texto ? `${titulo}: ${texto}` : titulo || null
  if (texto && texto.length > 4000) texto = texto.slice(0, 4000) + '…'

  return {
    canal,
    tipo,
    autor,
    contact_id: str(contacto.id),
    telefono: str(contacto.phone),
    nombre: str(contacto.name) ?? str(contacto.username),
    texto,
    ...(tipo === 'mensaje_entrante' ? anuncioDe(ev.info) : { anuncio_id: null, anuncio_titulo: null, ctwa_clid: null }),
  }
}

export function eventosDelBody(body: unknown): Record<string, unknown>[] {
  if (Array.isArray(body)) return body.filter((x) => x && typeof x === 'object') as Record<string, unknown>[]
  if (body && typeof body === 'object') return [body as Record<string, unknown>]
  return []
}

// Mensajes que no son una consulta de compra: menciones o respuestas a historias, comentarios a un post
// (el sorteo), consultas por entradas del campeonato, saludos sueltos, emojis, fotos o videos sin texto.
export function esRespuestaAPublicacion(ev: Record<string, unknown>): boolean {
  const s = JSON.stringify(ev.info ?? {})
  if (/"type"\s*:\s*"(story_mention|story_reply|share|ig_reel|reel)"/.test(s) || /"story"\s*:\s*\{/.test(s)) return true
  const media = (((ev.info as Record<string, unknown>)?.message as Record<string, unknown>)?.channel_data as Record<string, unknown>)?.media as Record<string, unknown> | null
  return !!(media && media.id)
}

const NO_ES_CONSULTA = /\b(entradas?|campeonato|ccv|aut[oó]dromo|cabalen|sorteo|historia|particip(o|ar|ando)|story)\b/i
const SALUDO = /^(hola+|holis|buenas+|buen(os|as)? (d[ií]as?|tardes?|noches?)|hey|que tal|qu[eé] onda|como (estas|andan|va)|gracias)[\s!.,¡¿?]*$/i
// Respuestas automáticas de otras empresas y gente que viene a vender un servicio: nunca son clientes.
const NO_ES_CLIENTE = /(en qu[eé] (te |le |los )?(podemos|puedo) ayudar|c[oó]mo (te |le |los )?(podemos|puedo) ayudar|gracias por (comunicarte|escribirnos|contactarte|contactarnos|tu mensaje|su mensaje)|(mensaje|respuesta) autom[aá]tica|te (responderemos|contestaremos)|a la brevedad|editor(a)? de (videos?|contenido)|community manager|media ?kit|ofrecemos|nuestros servicios|franquicia|colaboraci[oó]n|canje|pauta|propuesta (comercial|publicitaria)|presentarles una propuesta)/i
// Algo que diga que busca una moto. Sin esto, un mensaje que no vino de un anuncio no es una consulta
// (un "jajaja" o un "muy bueno" después de responder una historia, por ejemplo).
const INTENCION = /(moto|0 ?km|cero ?kil|precio|cu[aá]nto|cuesta|\bsale\b|valor|cuota|financ|contado|efectivo|tarjeta|\bdni\b|\bd\.+ ?n\.* ?i\b|cr[eé]dito|anticipo|entrega|permuta|usad[ao]|disponib|stock|\btienen\b|ten[eé]s|modelo|keller|honda|gilera|motomel|yamaha|corven|zanella|siam|bajaj|mondial|beta|benelli|wave|biz|smash|tornado|crono|stratus|\bxr\b|glh|\bfz\b|sirius|\b(110|125|150|190|200|250|300)\b|\binfo|consult|compr|quiero|quisiera|gustar[ií]a|interes(a|ad)|asesor|horario|direcci[oó]n|d[oó]nde (est[aá]n|quedan)|\blocal\b|requisito|recibo|sueldo|papeles|patent|garant[ií]a)/i

export function pareceConsulta(e: Evento, respuestaAPublicacion = false): boolean {
  const t = (e.texto ?? '').trim()
  const limpio = t.replace(/@[\w.]+/g, '').replace(/\[(Imagen|Video|Audio|Sticker|Documento|Ubicación)\]/g, '')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]/gu, '').replace(/[\s!.,¡¿?…]+/g, ' ').trim()
  if (!limpio) return false // vacío, solo emojis, menciones o adjuntos
  if (NO_ES_CONSULTA.test(t) || NO_ES_CLIENTE.test(t)) return false
  const desdeAnuncio = !!(e.anuncio_id || e.ctwa_clid)
  // Desde un anuncio alcanza con escribir (aunque sea "Hola"); si no, tiene que decir qué busca.
  if (desdeAnuncio && !respuestaAPublicacion) return true
  // WhatsApp manda así el mensaje de un anuncio que no puede mostrar: es alguien que tocó el anuncio.
  if (e.canal === 'whatsapp' && /^this message is unavailable/i.test(t)) return true
  if (SALUDO.test(limpio)) return false
  return INTENCION.test(t)
}

// Lead que se carga apenas alguien hace una consulta (sin esperar a que el bot junte los datos).
// Después, cuando el bot junta más datos, el webhook del bot completa este mismo lead (lo busca por contact_id).
export function leadDesdeEvento(e: Evento, respuestaAPublicacion = false) {
  if (e.tipo !== 'mensaje_entrante' || !e.contact_id) return null
  const origen = e.canal === 'whatsapp' || e.canal === 'instagram' ? e.canal : null
  if (!origen) return null
  if (!pareceConsulta(e, respuestaAPublicacion)) return null
  const nombre = (e.nombre ?? '').trim()
  const telefono = e.telefono && claveTelefono(e.telefono).length >= 8 ? e.telefono : null
  const primero = (e.texto ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
  const anuncio = e.anuncio_titulo ? ` (anuncio: ${e.anuncio_titulo})` : e.anuncio_id ? ' (desde un anuncio)' : ''
  return {
    nombre: nombre || `Sin nombre (${origen})`,
    telefono,
    origen,
    estado: 'nuevo',
    // Escribir no alcanza para ser prioridad alta: eso lo deciden la forma de pago, el DNI o el vendedor.
    prioridad: 'media',
    sendpulse_contact_id: e.contact_id,
    notas: `Escribió por ${origen === 'whatsapp' ? 'WhatsApp' : 'Instagram'}${anuncio}${primero ? `: "${primero}"` : ''}`,
  }
}
