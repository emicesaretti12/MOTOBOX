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

export function textoAvisoDni(l: LeadDni, urlCrm = 'https://motoboxcordoba.online') {
  const nombre = limpio(l.nombre)
  const quien = !nombre || /^sin nombre/i.test(nombre) ? 'Sin nombre' : nombre
  const relacion = limpio(l.dni_titular_relacion)
  const lineas = [
    '🔔 DNI para consultar (pasó el BCRA)',
    `👤 ${quien}`,
    `🪪 DNI ${limpio(l.dni)}${relacion && relacion !== 'titular' ? ` (de un ${relacion})` : ''}`,
    l.telefono ? `📱 ${limpio(l.telefono)}` : null,
    limpio(l.modelo_interes) ? `🏍️ Quiere: ${limpio(l.modelo_interes)}` : null,
    `💳 Paga: ${PAGO[String(l.forma_pago)] ?? 'cuotas con DNI'}${limpio(l.anticipo) ? ` · anticipo ${limpio(l.anticipo)}` : ''}`,
    l.bcra_situacion ? `📊 BCRA situación ${l.bcra_situacion}` : '📊 BCRA sin deudas en mala situación',
    `👉 ${urlCrm.replace(/\/+$/, '')}/leads/${l.id}`,
    'Consultalo y cargá el resultado en el CRM.',
  ]
  return lineas.filter(Boolean).join('\n')
}

// Meta rechaza el texto libre si la persona no escribió en las últimas 24 h.
export const fueraDeVentana = (error: string) => /24|window|ventana|re-?engagement|131047|outside/i.test(error)
