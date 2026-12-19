// Reglas del seguimiento automático por SendPulse. Sin dependencias de Deno para testearlas con Vitest.
//
// El reloj de cada lead es bot_ultimo_evento_at: la última vez que el bot nos avisó que el cliente respondió.
// Meta solo deja mandar mensajes libres dentro de las 24 h desde el último mensaje del cliente:
//   * Pasos "texto" (Instagram y WhatsApp): solo dentro de esa ventana.
//   * Pasos "flujo" (solo WhatsApp): después de 24 h, con un flujo de SendPulse que empieza con una
//     PLANTILLA aprobada por Meta. Si el flujo no está configurado, el paso no se manda.
//   * p0_rescate (WhatsApp e Instagram, dentro de las 24 h): al que quedó rechazado (BCRA no apto o
//     Credicuotas) y no siguió la charla se le vuelve a abrir el flujo "DNI rechazado", que lleva al
//     agente de IA de cierre (tarjeta, anticipo, familiar, visita). Es el único paso que se manda a
//     leads en prioridad baja: justamente son los rechazados.
// Instagram no permite mensajes automáticos después de 24 h.

export type Canal = 'instagram' | 'whatsapp'

export interface LeadSeguimiento {
  id: string
  nombre: string | null
  origen: string
  estado: string
  prioridad: string | null
  forma_pago: string | null
  estado_dni: string | null
  bcra_resultado: string | null
  modelo_interes: string | null
  sendpulse_contact_id: string | null
  bot_ultimo_evento_at: string | null
  notas?: string | null
  fecha_agenda?: string | null
  duplicado_de?: string | null
  puntaje_compra?: number | null
}

export interface EnvioPrevio { paso: string; created_at: string }

export interface ConfigSeguimiento {
  horaDesde: number // hora de Córdoba desde la que se puede mandar (incluida)
  horaHasta: number // hasta (excluida)
  textos: Record<string, string>
  // paso -> flow_id. Para p0_rescate va por canal: p0_rescate_whatsapp / p0_rescate_instagram.
  flujos: Record<string, string | undefined>
  separacionMinHoras: number
}

export type Decision =
  | { paso: string; canal: Canal; tipo: 'texto'; texto: string }
  | { paso: string; canal: Canal; tipo: 'flujo'; flowId: string }

interface Paso {
  clave: string
  desdeHoras: number
  hastaHoras: number
  canales: Canal[]
  tipo: 'texto' | 'flujo'
  aplica: (l: LeadSeguimiento) => boolean
}

const ESTADOS_FINALES = new Set(['venta_cerrada', 'perdido', 'en_negociacion'])

// Lead con chances reales: dijo contado o anticipo, DNI aprobado o precalificado apto.
export function esCaliente(l: LeadSeguimiento): boolean {
  return l.forma_pago === 'contado' || l.forma_pago === 'tarjeta' || l.forma_pago === 'anticipo_cuotas' ||
    l.estado_dni === 'aprobado' || l.bcra_resultado === 'apto'
}

// Rechazado por el BCRA o por Credicuotas.
export function esRechazado(l: LeadSeguimiento): boolean {
  return l.bcra_resultado === 'no_apto' || l.estado_dni === 'rechazado'
}

// Ya habló con el agente de cierre, pidió una persona, dijo que no le interesa o ya se lo rescató.
const YA_ATENDIDO = /agente IA|pidió hablar con un asesor|no le interesa|Seguimiento automático: rescate/i
export function yaAtendido(l: LeadSeguimiento): boolean {
  return YA_ATENDIDO.test(l.notas ?? '')
}

const ABANDONO = /sin terminar la calificación/i

export const PASOS: Paso[] = [
  {
    // Rechazado que no siguió: se le reabre el flujo de rechazo con el agente de cierre.
    clave: 'p0_rescate', desdeHoras: 3, hastaHoras: 23, canales: ['instagram', 'whatsapp'], tipo: 'flujo',
    aplica: (l) => esRechazado(l) && !yaAtendido(l),
  },
  {
    // Eligió financiar con DNI (o anticipo + cuotas) y nunca mandó el DNI: se lo pide de nuevo, con el motivo.
    clave: 'p1d_falta_dni', desdeHoras: 1.5, hastaHoras: 23, canales: ['instagram', 'whatsapp'], tipo: 'texto',
    aplica: (l) => (l.forma_pago === 'cuotas' || l.forma_pago === 'anticipo_cuotas') && !l.estado_dni && !l.bcra_resultado &&
      !esRechazado(l) && (l.estado === 'nuevo' || l.estado === 'contactado'),
  },
  {
    // Dijo que paga de contado o con tarjeta pero no qué moto: se le pregunta, así el asesor le pasa fotos y precio.
    clave: 'p1m_falta_moto', desdeHoras: 1.5, hastaHoras: 23, canales: ['instagram', 'whatsapp'], tipo: 'texto',
    aplica: (l) => (l.forma_pago === 'contado' || l.forma_pago === 'tarjeta') && !modeloValido((l.modelo_interes ?? '').trim()) &&
      (l.estado === 'nuevo' || l.estado === 'contactado'),
  },
  {
    // Empezó a hablar y no dijo cómo paga: se le recuerda a la hora.
    clave: 'p1_sin_respuesta', desdeHoras: 1, hastaHoras: 23, canales: ['instagram', 'whatsapp'], tipo: 'texto',
    aplica: (l) => !l.forma_pago && (l.estado === 'nuevo' || l.estado === 'contactado'),
  },
  {
    // Dijo contado, tarjeta o anticipo y nadie cerró la visita: se lo invita a ver la moto.
    clave: 'p1v_visita', desdeHoras: 5, hastaHoras: 23, canales: ['instagram', 'whatsapp'], tipo: 'texto',
    aplica: (l) => esCaliente(l) && !esRechazado(l) && !l.fecha_agenda && (l.estado === 'nuevo' || l.estado === 'contactado'),
  },
  {
    // Antes de que cierre la ventana de 24 h: último mensaje libre.
    clave: 'p2_antes_24h', desdeHoras: 18, hastaHoras: 23.5, canales: ['instagram', 'whatsapp'], tipo: 'texto',
    aplica: (l) => l.estado === 'nuevo' || l.estado === 'contactado',
  },
  {
    // Día 2, solo WhatsApp y solo leads con chances (plantilla aprobada).
    clave: 'p3_dia_2', desdeHoras: 48, hastaHoras: 96, canales: ['whatsapp'], tipo: 'flujo',
    aplica: (l) => esCaliente(l),
  },
  {
    // Día 5, último intento.
    clave: 'p4_dia_5', desdeHoras: 120, hastaHoras: 168, canales: ['whatsapp'], tipo: 'flujo',
    aplica: (l) => esCaliente(l),
  },
]

// El mismo paso puede tener un texto distinto según el cliente: {paso}_{segmento} (si está configurado).
export function segmento(l: LeadSeguimiento): 'caliente' | 'dni' | 'general' {
  if (esCaliente(l) && !esRechazado(l)) return 'caliente'
  if (l.forma_pago === 'cuotas' && !esRechazado(l)) return 'dni'
  return 'general'
}

export const TEXTOS_POR_DEFECTO: Record<string, string> = {
  p1v_visita: 'Hola {nombre}! Soy Valen de MotoBox 🏍️ ¿Querés pasar a ver {moto}? Estamos en Santa Rosa 4227 (BoxPoint), de lunes a sábado de 9 a 19. Decime qué día te queda cómodo y te la tenemos lista.',
  p2_antes_24h_caliente: 'Hola {nombre}! ¿Seguís con ganas de {moto}? Si querés te la reservo y pasás a verla por Santa Rosa 4227 (lunes a sábado de 9 a 19). ¿Qué día te queda bien?',
  p2_antes_24h_dni: 'Hola {nombre}! Mientras revisamos tu DNI, te cuento que con tarjeta de crédito (aceptamos todas, con Naranja hay cuotas bajas) o con un anticipo + cuotas la podés sacar sin esperar la aprobación. ¿Te sirve alguna?',
  // Neutros a propósito: no vuelven a preguntar algo que el cliente quizás ya contestó en el chat.
  p1_sin_respuesta: '¿Seguís por ahí? 🙌 Contame qué moto te gustó y cómo la pensás pagar, así te ayudo a elegir la mejor opción y el asesor te pasa el precio actualizado.',
  // Mismo paso cuando ya sabemos qué moto quiere (sin precios: los pasa el asesor).
  p1_sin_respuesta_moto: '¿Seguís por ahí? 🙌 {moto_may} la podés sacar con tarjeta (con Naranja hay cuotas bajas), con anticipo + tarjeta, de contado o en cuotas con DNI. ¿Cómo te gustaría pagarla? Así el asesor te pasa el precio actualizado.',
  p1d_falta_dni: '{nombre}, para ver si te sale el crédito solo necesito tu DNI (los números, sin puntos). Lo consultamos sin compromiso y en unos minutos te aviso por acá 🙌',
  p1m_falta_moto: '{nombre}, ¿qué moto te gustaría? Así el asesor te manda fotos, colores y el precio actualizado por acá 🙌',
  p2_antes_24h: 'Hola {nombre}! ¿Pudiste pensar lo de {moto}? Si querés seguimos por acá y te ayudo a elegir la mejor forma de pago 🙌',
}

export function horaCordoba(fecha: Date): number {
  // Córdoba es UTC-3 todo el año (sin horario de verano).
  return (fecha.getUTCHours() + 21) % 24
}

export function canalDe(l: LeadSeguimiento): Canal | null {
  // Al que se le mandó el recupero por WhatsApp (sea de Instagram o presencial) y respondió, sigue por WhatsApp:
  // el webhook ya le guardó el contacto de WhatsApp.
  if (/recupero por plantilla de WhatsApp/i.test(l.notas ?? '')) return 'whatsapp'
  // El contacto guardado es el del último canal por el que habló el bot (un lead de Instagram que siguió por
  // WhatsApp queda con el contacto de WhatsApp): se usa ese canal para no mandar al contacto equivocado.
  const notas = l.notas ?? ''
  const ultimoWa = Math.max(notas.lastIndexOf('Bot whatsapp'), notas.lastIndexOf('WhatsApp:'))
  const ultimoIg = notas.lastIndexOf('Bot instagram')
  if (ultimoWa >= 0 || ultimoIg >= 0) return ultimoWa > ultimoIg ? 'whatsapp' : 'instagram'
  if (l.origen === 'instagram') return 'instagram'
  if (l.origen === 'whatsapp') return 'whatsapp'
  return null
}

function primerNombre(n: string | null): string {
  const limpio = (n ?? '').replace(/[^\p{L}\s]/gu, ' ').trim().split(/\s+/)[0] ?? ''
  if (!limpio || /^sin$/i.test(limpio)) return ''
  return limpio[0].toUpperCase() + limpio.slice(1).toLowerCase()
}

// El agente a veces guarda un estado o un relleno en vez del modelo ("pendiente", "a definir"): no es una moto.
const NO_ES_MODELO = /consultar|no sabe|ningun|pendiente|definir|cualquier|no dijo|sin dato|^-$|^null$|^undefined$|^contado$|^tarjeta$|^cuotas$/i
export function modeloValido(modelo: string): boolean {
  return !!modelo && modelo.length >= 3 && !/^\d+$/.test(modelo) && !NO_ES_MODELO.test(modelo)
}

// Estado del chat según el último mensaje registrado por el webhook (agente_eventos). Si el cliente fue el último
// en escribir, le toca responder al bot o a un asesor: un recordatorio ahí lo ignora. Si hubo mensajes hace menos
// de una hora, la charla sigue viva y no hace falta empujar.
export function charlaPideEsperar(ultimo: { autor: string | null; created_at: string } | null, ahora: Date): boolean {
  if (!ultimo) return false
  if (ultimo.autor === 'cliente') return true
  return (ahora.getTime() - Date.parse(ultimo.created_at)) / 36e5 < 1
}

export function completarTexto(plantilla: string, l: LeadSeguimiento): string {
  const nombre = primerNombre(l.nombre)
  const modelo = (l.modelo_interes ?? '').trim()
  const moto = modeloValido(modelo) ? `la ${modelo}` : 'la moto que consultaste'
  return plantilla
    .replace(/\{nombre\}/g, nombre)
    .replace(/\{moto_may\}/g, moto.charAt(0).toUpperCase() + moto.slice(1))
    .replace(/\{moto\}/g, moto)
    .replace(/Hola\s+!/g, 'Hola!')
    .replace(/^\s*,\s*/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

export function decidir(l: LeadSeguimiento, previos: EnvioPrevio[], ahora: Date, cfg: ConfigSeguimiento): Decision | null {
  if (!l.sendpulse_contact_id || !l.bot_ultimo_evento_at) return null
  // Duplicado (mismo teléfono que otro lead): se le escribe solo al principal.
  if (l.duplicado_de) return null
  if (ESTADOS_FINALES.has(l.estado)) return null
  // Pidió hablar con un asesor: el bot ya no le contesta, así que no se le manda nada automático (si respondiera,
  // nadie le contestaría). Lo toma el vendedor desde la alerta de leads calientes del CRM.
  if (/pidió hablar con un asesor/i.test(l.notas ?? '')) return null
  // Baja = dijo que no le interesa o no califica: solo se le manda el rescate de rechazados.
  // Excepción: el que dejó la calificación a medias queda en baja solo por no tener teléfono; ese sí recibe
  // los recordatorios (p1/p2) para retomar la charla.
  const esBaja = l.prioridad === 'baja' && !ABANDONO.test(l.notas ?? '')
  const canal = canalDe(l)
  if (!canal) return null

  const hora = horaCordoba(ahora)
  if (hora < cfg.horaDesde || hora >= cfg.horaHasta) return null

  // No dos mensajes seguidos: separación mínima desde el último envío.
  const ultimo = previos.reduce<number>((max, p) => Math.max(max, Date.parse(p.created_at) || 0), 0)
  if (ultimo && (ahora.getTime() - ultimo) / 36e5 < cfg.separacionMinHoras) return null

  const horas = (ahora.getTime() - Date.parse(l.bot_ultimo_evento_at)) / 36e5
  const enviados = new Set(previos.map((p) => p.paso))

  for (const paso of PASOS) {
    if (enviados.has(paso.clave)) continue
    if (esBaja && paso.clave !== 'p0_rescate') continue
    if (horas < paso.desdeHoras || horas >= paso.hastaHoras) continue
    if (!paso.canales.includes(canal)) continue
    if (!paso.aplica(l)) continue
    if (paso.tipo === 'texto') {
      const porSegmento = `${paso.clave}_${segmento(l)}`
      const conMoto = modeloValido((l.modelo_interes ?? '').trim()) ? `${paso.clave}_moto` : ''
      const plantilla = cfg.textos[porSegmento] ?? TEXTOS_POR_DEFECTO[porSegmento] ??
        (conMoto ? cfg.textos[conMoto] ?? TEXTOS_POR_DEFECTO[conMoto] : undefined) ??
        cfg.textos[paso.clave] ?? TEXTOS_POR_DEFECTO[paso.clave]
      if (!plantilla) continue
      return { paso: paso.clave, canal, tipo: 'texto', texto: completarTexto(plantilla, l) }
    }
    const flowId = cfg.flujos[`${paso.clave}_${canal}`] ?? cfg.flujos[paso.clave]
    if (!flowId) continue
    return { paso: paso.clave, canal, tipo: 'flujo', flowId }
  }
  return null
}

// ---------- p5_recupero: plantilla de WhatsApp por teléfono a leads que se enfriaron ----------
// Fuera de la ventana de 24 h solo se puede escribir con una plantilla aprobada por Meta. Sirve para cualquier
// origen (Instagram, presencial, referido) siempre que el lead tenga teléfono. Se manda una sola vez por lead,
// primero a los de mayor probabilidad de compra, con un tope por día (cada mensaje lo cobra Meta).

export interface LeadRecupero {
  id: string
  telefono: string | null
  estado: string
  prioridad: string | null
  notas?: string | null
  duplicado_de?: string | null
  puntaje_compra?: number | null
  created_at: string
  bot_ultimo_evento_at?: string | null
  primer_contacto_at?: string | null
}

export interface ConfigRecupero {
  puntajeMinimo: number // desde qué probabilidad de compra se le escribe
  puntajeMinimoPerdidos: number // para los marcados como perdidos (su puntaje ya viene castigado)
  diasDesde: number // días sin actividad para considerarlo frío
  diasHasta: number // más viejo que esto ya no se recupera
}

// Teléfono argentino en formato internacional de WhatsApp (549 + área + número, 13 dígitos). null si no se puede.
export function telefonoWhatsApp(t: string | null | undefined): string | null {
  let d = String(t ?? '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (d.length === 13 && d.startsWith('549')) return d
  if (d.length === 12 && d.startsWith('54')) d = d.slice(2)
  else if (d.length === 13 && d.startsWith('54')) d = d.slice(2) // 54 + 0 + 10 dígitos
  if (d.startsWith('0')) d = d.slice(1)
  if (d.length === 12) {
    // Área de 2 a 4 dígitos + 15 + número: se saca el 15.
    for (const area of [2, 3, 4]) {
      if (d.slice(area, area + 2) === '15') { d = d.slice(0, area) + d.slice(area + 2); break }
    }
  }
  if (d.length !== 10 || d.startsWith('15') || !/^[1-3]/.test(d)) return null
  return `549${d}`
}

const NO_RECUPERAR = /no le interesa|no quiere|pidió no recibir|ya compr|compró en otro|Seguimiento automático: recupero|Recuperación manual/i

export function ultimaActividad(l: LeadRecupero): number {
  return Math.max(...[l.created_at, l.bot_ultimo_evento_at, l.primer_contacto_at].map((f) => (f ? Date.parse(f) || 0 : 0)))
}

export function aplicaRecupero(l: LeadRecupero, previos: EnvioPrevio[], ahora: Date, cfg: ConfigRecupero): boolean {
  const perdido = l.estado === 'perdido'
  if (l.estado !== 'nuevo' && l.estado !== 'contactado' && !perdido) return false
  if (l.duplicado_de) return false
  if (!telefonoWhatsApp(l.telefono)) return false
  if ((l.puntaje_compra ?? 0) < (perdido ? cfg.puntajeMinimoPerdidos : cfg.puntajeMinimo)) return false
  if (NO_RECUPERAR.test(l.notas ?? '')) return false
  if (previos.some((p) => p.paso === 'p5_recupero')) return false
  // Si ya recibió algún seguimiento en las últimas 48 h, se espera.
  if (previos.some((p) => (ahora.getTime() - (Date.parse(p.created_at) || 0)) / 36e5 < 48)) return false
  const dias = (ahora.getTime() - ultimaActividad(l)) / 864e5
  return dias >= cfg.diasDesde && dias <= cfg.diasHasta
}
