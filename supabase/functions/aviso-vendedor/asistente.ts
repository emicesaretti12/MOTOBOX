// Asistente del vendedor por WhatsApp: cuando el vendedor (Mauricio) le escribe al número de Motobox, en vez de
// contestarle Valen como a un cliente, le responde este asistente con su lista del día, los DNI pendientes de
// consultar, las citas, etc. Funciones puras (sin red): se prueban con vitest.

import { telefonoWhatsApp } from './logica.ts'

export type LeadAsistente = {
  id: string
  nombre?: string | null
  telefono?: string | null
  modelo_interes?: string | null
  forma_pago?: string | null
  estado?: string | null
  estado_dni?: string | null
  bcra_resultado?: string | null
  created_at?: string | null
  caliente_at?: string | null
  caliente_atendido_at?: string | null
  caliente_motivo?: string | null
  fecha_agenda?: string | null
  proximo_contacto_at?: string | null
  ultimo_contacto_at?: string | null
  contacto_intentos?: number | null
  duplicado_de?: string | null
}

export type Intencion = 'hoy' | 'dni' | 'citas' | 'nuevos' | 'seguimientos' | 'resumen' | 'menu' | 'gracias'

const sinAcentos = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

// Qué pide el vendedor. Entiende los botones del menú (llegan como texto) y frases sueltas.
export function intencion(texto: string | null | undefined): Intencion {
  const t = sinAcentos(String(texto ?? '')).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
  if (!t) return 'menu'
  if (/\b(dni|dnis|documento|financiera|verificar|consultar dni|creditos?)\b/.test(t)) return 'dni'
  if (/\b(citas?|agenda|agendad|vienen|visitas?|turnos?)\b/.test(t)) return 'citas'
  if (/\b(seguimientos?|volver a escribir|recontactar|pendientes de hoy)\b/.test(t)) return 'seguimientos'
  if (/\b(nuevos?|entraron|llegaron|ingresaron)\b/.test(t)) return 'nuevos'
  if (/\b(resumen|como vamos|numeros|estadisticas?|cuantos)\b/.test(t)) return 'resumen'
  if (/\b(hoy|hablar|hablo|escribir|escribo|llamar|llamo|contactar|lista|listos?|clientes?|leads?|a quien|quienes|que hago|trabajo|dia)\b/.test(t)) return 'hoy'
  if (/^(gracias|genial|perfecto|listo|dale|ok|joya|buenisimo|barbaro|de una)\b/.test(t)) return 'gracias'
  return 'menu'
}

const HORA = 36e5
const DIA = 24 * HORA
const ms = (f?: string | null) => (f ? new Date(f).getTime() : null)
// Medianoche de Argentina (UTC-3, sin horario de verano) del día de `ahora`.
export function inicioDelDia(ahora: Date) {
  const local = new Date(ahora.getTime() - 3 * HORA)
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + 3 * HORA
}
const ABIERTOS = ['nuevo', 'contactado', 'en_negociacion']

// Mismas reglas que la pantalla "Para vender hoy" del CRM (src/lib/hoy.js).
export const dniSinAprobar = (l: LeadAsistente) => l.estado_dni !== 'aprobado'
  && (['cuotas', 'anticipo_cuotas'].includes(String(l.forma_pago)) || ['pendiente', 'rechazado'].includes(String(l.estado_dni)) || l.bcra_resultado === 'no_apto')
export const sinContactar = (l: LeadAsistente, ahora: Date) => l.estado === 'nuevo' && !l.duplicado_de && !l.ultimo_contacto_at
  && !((l.contacto_intentos ?? 0) > 0) && !l.caliente_atendido_at && (ms(l.created_at) == null || ahora.getTime() - (ms(l.created_at) ?? 0) < 14 * DIA)

export type Dia = {
  citas: LeadAsistente[]
  aprobados: LeadAsistente[]
  listos: LeadAsistente[]
  seguimientos: LeadAsistente[]
  verificando: LeadAsistente[]
}

// Arma el día del vendedor. Cada lead aparece una sola vez, en el grupo más importante.
export function armarDia(leads: LeadAsistente[], ahora = new Date()): Dia {
  const hoy0 = inicioDelDia(ahora)
  const fin = hoy0 + DIA
  const abiertos = leads.filter((l) => ABIERTOS.includes(String(l.estado)) && !l.duplicado_de)
  const usados = new Set<string>()
  const tomar = (f: (l: LeadAsistente) => boolean, orden: (a: LeadAsistente, b: LeadAsistente) => number) => {
    const r = abiertos.filter((l) => !usados.has(l.id) && f(l)).sort(orden)
    r.forEach((l) => usados.add(l.id))
    return r
  }
  const recientes = (a: LeadAsistente, b: LeadAsistente) => (ms(b.caliente_at) ?? ms(b.created_at) ?? 0) - (ms(a.caliente_at) ?? ms(a.created_at) ?? 0)
  const pospuesto = (l: LeadAsistente) => (ms(l.proximo_contacto_at) ?? 0) >= fin

  const citas = tomar((l) => { const f = ms(l.fecha_agenda); return f != null && f >= hoy0 && f < fin }, (a, b) => (ms(a.fecha_agenda) ?? 0) - (ms(b.fecha_agenda) ?? 0))
  const aprobados = tomar((l) => l.estado_dni === 'aprobado' && (l.estado === 'nuevo' || (!!l.caliente_at && !l.caliente_atendido_at)) && !pospuesto(l), recientes)
  const listos = tomar((l) => !dniSinAprobar(l) && !pospuesto(l)
    && (sinContactar(l, ahora) || (!!l.caliente_at && !l.caliente_atendido_at && l.estado !== 'en_negociacion' && ahora.getTime() - (ms(l.caliente_at) ?? 0) < 14 * DIA)), recientes)
  const seguimientos = tomar((l) => { const p = ms(l.proximo_contacto_at); return p != null && p < fin }, (a, b) => (ms(a.proximo_contacto_at) ?? 0) - (ms(b.proximo_contacto_at) ?? 0))
  const verificando = tomar((l) => l.estado_dni === 'pendiente' && l.bcra_resultado !== 'no_apto' && sinContactar(l, ahora), recientes)
  return { citas, aprobados, listos, seguimientos, verificando }
}

const limpio = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim()
export function nombreCorto(n: unknown) {
  const t = limpio(n)
  if (!t || /^sin nombre/i.test(t) || /^[.\s\p{Extended_Pictographic}]*$/u.test(t) || /^hola$/i.test(t)) return 'Lead nuevo de WhatsApp'
  return t.length > 28 ? `${t.slice(0, 27)}…` : t
}
const PAGO: Record<string, string> = { contado: 'contado', tarjeta: 'tarjeta', anticipo_cuotas: 'anticipo + cuotas', cuotas: 'cuotas DNI' }
const hora = (f?: string | null) => (f ? new Date(f).toLocaleTimeString('es-AR', { timeZone: 'America/Argentina/Cordoba', hour: '2-digit', minute: '2-digit' }) : '')
const fechaCorta = (f?: string | null) => (f ? new Date(f).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Cordoba', day: '2-digit', month: '2-digit' }) : '')

export function renglon(l: LeadAsistente, extra = '') {
  const datos = [limpio(l.modelo_interes).slice(0, 30), PAGO[String(l.forma_pago)]].filter(Boolean).join(' · ')
  const tel = telefonoWhatsApp(l.telefono)
  return `• *${nombreCorto(l.nombre)}*${extra ? ` (${extra})` : ''}${datos ? ` — ${datos}` : ''}\n   ${tel ? `👉 wa.me/${tel}` : 'sin teléfono: escribile desde el CRM'}`
}

function seccion(titulo: string, leads: LeadAsistente[], max: number, extra: (l: LeadAsistente) => string = () => '') {
  if (!leads.length) return ''
  const filas = leads.slice(0, max).map((l) => renglon(l, extra(l)))
  const resto = leads.length > max ? `\n   …y ${leads.length - max} más en el CRM` : ''
  return `${titulo} (${leads.length})\n${filas.join('\n')}${resto}`
}

const URL_CRM = 'https://motoboxcordoba.online'

// "¿A quién le hablo hoy?": lo más importante primero y con el link para escribirle directo.
export function textoHoy(d: Dia, nombre = '', max = 6) {
  const total = d.citas.length + d.aprobados.length + d.listos.length + d.seguimientos.length
  const saludo = nombre ? `${nombre}, ` : ''
  if (!total) return `${saludo}hoy no tenés a nadie pendiente 🙌 Si entra alguien nuevo te aviso.${d.verificando.length ? `\n\n🪪 Hay ${d.verificando.length} DNI esperando la respuesta de la financiera. Escribí *DNI* para verlos.` : ''}`
  const partes = [
    `${saludo}esto es lo que tenés hoy 👇`,
    seccion('📅 *Citas de hoy*', d.citas, max, (l) => hora(l.fecha_agenda)),
    seccion('✅ *Crédito aprobado: escribiles ya*', d.aprobados, max),
    seccion('🔥 *Listos para comprar (nadie les habló)*', d.listos, max, (l) => (l.caliente_motivo === 'datos_nuevos' ? 'dato nuevo' : `entró ${fechaCorta(l.created_at)}`)),
    seccion('🔁 *Seguimientos para hoy*', d.seguimientos, max),
    d.verificando.length ? `🪪 ${d.verificando.length} DNI esperando la financiera (escribí *DNI*).` : '',
    `Todo en el CRM: ${URL_CRM}`,
  ].filter(Boolean)
  return recortar(partes.join('\n\n'))
}

export function textoLista(titulo: string, leads: LeadAsistente[], vacio: string, extra?: (l: LeadAsistente) => string, max = 10) {
  if (!leads.length) return vacio
  return recortar(`${seccion(titulo, leads, max, extra)}\n\n${URL_CRM}`)
}

export function textoResumen(d: Dia, nuevosHoy: number, dniPendientes: number) {
  return [
    '📊 *Cómo viene el día*',
    `• Entraron hoy: ${nuevosHoy}`,
    `• Listos para comprar sin contactar: ${d.listos.length}`,
    `• Crédito aprobado sin contactar: ${d.aprobados.length}`,
    `• Citas de hoy: ${d.citas.length}`,
    `• Seguimientos de hoy: ${d.seguimientos.length}`,
    `• DNI para consultar en la financiera: ${dniPendientes}`,
  ].join('\n')
}

export function textoMenu(nombre = '') {
  return [
    `${nombre ? `¡Hola ${nombre}!` : '¡Hola!'} 👋 Soy tu asistente de ventas de Motobox.`,
    'Preguntame lo que necesites, por ejemplo:',
    '• *Hoy* → a quién hablarle hoy',
    '• *DNI* → DNI para consultar en la financiera',
    '• *Citas* → quién viene hoy',
    '• *Nuevos* → los que entraron hoy',
    '• *Seguimientos* → a quién volver a escribir',
    '• *Resumen* → cómo viene el día',
    '',
    'Cuando entra un DNI para consultar te lo mando solo, con los botones Aprobado / No aprobado.',
  ].join('\n')
}

// Botones de respuesta rápida (máximo 3, títulos de hasta 20 caracteres). Llegan de vuelta como texto.
export const botonesMenu = [
  { id: 'asist_hoy', titulo: '📋 A quién hablar' },
  { id: 'asist_dni', titulo: '🪪 DNI pendientes' },
  { id: 'asist_citas', titulo: '📅 Citas de hoy' },
]

// WhatsApp corta en 4096 caracteres.
export function recortar(t: string, max = 3900) {
  if (t.length <= max) return t
  const corte = t.lastIndexOf('\n', max - 40)
  return `${t.slice(0, corte > 0 ? corte : max - 40)}\n…sigue en el CRM: ${URL_CRM}`
}
