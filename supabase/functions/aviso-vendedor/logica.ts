// Arma el aviso a un vendedor cuando un DNI pasa la precalificación del BCRA. Sin dependencias: se prueba con vitest.

export type LeadDni = {
  id: string
  nombre?: string | null
  telefono?: string | null
  dni?: string | null
  dni_titular_relacion?: string | null
  modelo_interes?: string | null
  forma_pago?: string | null
  anticipo?: string | null
  bcra_situacion?: number | null
  bcra_resultado?: string | null
  origen?: string | null
}

const PAGO: Record<string, string> = {
  cuotas: 'cuotas con DNI', anticipo_cuotas: 'anticipo + cuotas', tarjeta: 'tarjeta de crédito', contado: 'contado',
}

// Teléfono argentino en formato internacional para WhatsApp (549 + característica + número).
export function telefonoWhatsApp(t: string | null | undefined): string | null {
  let d = String(t ?? '').replace(/\D/g, '')
  if (!d) return null
  if (d.startsWith('00')) d = d.slice(2)
  if (d.startsWith('0')) d = d.slice(1)
  if (d.length === 10) return `549${d}`
  // Formato local con el 15 del celular después de la característica (351 15 555-1234).
  if (d.length === 12 && !d.startsWith('54')) {
    for (const i of [3, 4, 2]) if (d.slice(i, i + 2) === '15') return `549${d.slice(0, i)}${d.slice(i + 2)}`
  }
  if (d.startsWith('54') && !d.startsWith('549') && d.length === 12) return `549${d.slice(2)}`
  if (d.startsWith('549') && d.length === 13) return d
  return d.length >= 11 ? d : null
}

const limpio = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim()

const primerNombre = (n: unknown) => {
  const t = limpio(n)
  if (!t || /^sin nombre/i.test(t) || /^prueba/i.test(t)) return ''
  const p = t.replace(/[^\p{L}\s]/gu, ' ').trim().split(/\s+/)[0] ?? ''
  return p.length < 2 ? '' : p[0].toUpperCase() + p.slice(1).toLowerCase()
}

// Pedido al vendedor para que consulte el DNI en la financiera. Va con dos botones (Aprobado / No aprobado).
export function textoAvisoDni(l: LeadDni, vendedor = '') {
  const quien = limpio(l.nombre) && !/^sin nombre/i.test(limpio(l.nombre)) ? limpio(l.nombre) : 'Cliente sin nombre'
  const relacion = limpio(l.dni_titular_relacion)
  const saludo = primerNombre(vendedor) ? `¡Hola ${primerNombre(vendedor)}! 👋` : '¡Hola! 👋'
  const detalle = [
    limpio(l.modelo_interes) ? `🏍️ ${limpio(l.modelo_interes)}` : null,
    `💳 ${PAGO[String(l.forma_pago)] ?? 'cuotas con DNI'}${limpio(l.anticipo) ? ` · anticipo ${limpio(l.anticipo)}` : ''}`,
  ].filter(Boolean).join('\n')
  return [
    `${saludo} ¿Me consultás este DNI en la financiera?`,
    '',
    `🪪 *${limpio(l.dni)}*`,
    `👤 ${quien}${relacion && relacion !== 'titular' ? ` (es de un ${relacion})` : ''}`,
    detalle,
    '',
    `${l.bcra_resultado === 'apto' ? 'Ya pasó el BCRA. ' : ''}Cuando tengas la respuesta tocá un botón 👇`,
  ].join('\n')
}

export const botonesDni = (leadId: string) => [
  { id: `dni_ok_${leadId}`, titulo: '✅ Aprobado' },
  { id: `dni_no_${leadId}`, titulo: '❌ No aprobado' },
]

// Si los botones no llegan (o responde escribiendo), igual entiende "aprobado" / "no aprobado".
export const textoAvisoDniSinBotones = (l: LeadDni, vendedor = '') =>
  textoAvisoDni(l, vendedor).replace('tocá un botón 👇', 'respondé *APROBADO* o *NO APROBADO*')

export type Decision = { resultado: 'aprobado' | 'rechazado'; leadId: string | null }

// Lee la respuesta del vendedor: el id del botón (dni_ok_<lead> / dni_no_<lead>) o el texto que escribió.
export function leerRespuesta(texto: string | null | undefined, crudo = ''): Decision | null {
  const boton = /dni_(ok|no)_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(crudo || String(texto ?? ''))
  if (boton) return { resultado: boton[1].toLowerCase() === 'ok' ? 'aprobado' : 'rechazado', leadId: boton[2].toLowerCase() }
  const t = limpio(texto).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  if (!t) return null
  if (/❌|\bno\s*(aprobad|aprueba|aprobo|paso|salio)|\brechaz|\bdesaprob/.test(t)) return { resultado: 'rechazado', leadId: null }
  if (/✅|\baprobad|\baprueba\b|\baprobo\b|\bsalio aprobad/.test(t)) return { resultado: 'aprobado', leadId: null }
  return null
}

export function textoAprobadoVendedor(l: LeadDni, urlCrm = 'https://motoboxcordoba.online') {
  const nombre = primerNombre(l.nombre)
  const tel = telefonoWhatsApp(l.telefono)
  return [
    `✅ Listo, quedó APROBADO${nombre ? ` el DNI de ${nombre}` : ''}.`,
    tel ? `Escribile ya 👉 https://wa.me/${tel}` : 'No tiene teléfono cargado: escribile desde el chat del CRM.',
    `Ficha: ${urlCrm.replace(/\/+$/, '')}/leads/${l.id}`,
  ].join('\n')
}

export function textoRechazadoVendedor(l: LeadDni, avisado: boolean) {
  const nombre = primerNombre(l.nombre) || 'el cliente'
  const tel = telefonoWhatsApp(l.telefono)
  return avisado
    ? `❌ Anotado como NO APROBADO. Ya le escribí a ${nombre} pidiéndole el DNI de un familiar. Si lo manda y pasa el BCRA, te llega de nuevo para consultar.`
    : `❌ Anotado como NO APROBADO. No le pude escribir a ${nombre} (pasaron más de 24 h desde su último mensaje)${tel ? `: escribile vos 👉 https://wa.me/${tel}` : '.'}`
}

export function textoPedirOtroDni(l: LeadDni) {
  const nombre = primerNombre(l.nombre)
  return `${nombre ? `${nombre}, te` : 'Te'} escribo de MotoBox 🙌 La financiera no aprobó el crédito con ese DNI 😕 Pero tenemos otra opción: si un familiar o alguien de confianza (papá, mamá, pareja, hermano/a) puede ser el titular, mandame su DNI (solo los números) y lo consultamos al toque.`
}

// Meta rechaza el texto libre si la persona no escribió en las últimas 24 h.
export const fueraDeVentana = (error: string) => /24|window|ventana|re-?engagement|131047|outside/i.test(error)
