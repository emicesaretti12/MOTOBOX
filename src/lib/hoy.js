// "Para vender hoy": la cola de trabajo del vendedor.
// Regla del sistema: ningún lead abierto queda sin próximo paso. Cada contacto se cierra con un
// resultado (le escribí / no contesta / agendó visita / posponer / perdido) y el CRM decide cuándo
// vuelve a aparecer. Funciones puras: la pantalla solo las dibuja y guarda lo que devuelven.
import { ordenarCalientes, fechaListo } from './calientes'

const HORA = 36e5
const DIA = 24 * HORA
const ABIERTOS = ['nuevo', 'contactado', 'en_negociacion']
const ZONA_UTC = -3 // Argentina no tiene horario de verano

export const MOTIVOS_PERDIDO = ['Compró en otro lado', 'No le interesa', 'No le alcanza la plata', 'No responde', 'Otro']
export const INTENTOS_MAXIMOS = 4

const ms = (f) => (f ? new Date(f).getTime() : null)

// Medianoche local (Argentina) del día de `ahora`, en milisegundos UTC.
export function inicioDelDia(ahora = new Date()) {
  const local = new Date(new Date(ahora).getTime() + ZONA_UTC * HORA)
  return Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - ZONA_UTC * HORA
}

// Próximo contacto: dentro de `dias` días a las 10:00 (hora local). El local abre de lunes a sábado.
export function proximoContacto(ahora = new Date(), dias = 1) {
  let t = inicioDelDia(ahora) + dias * DIA + 10 * HORA
  if (new Date(t + ZONA_UTC * HORA).getUTCDay() === 0) t += DIA
  return new Date(t).toISOString()
}

export function esCaliente(l) {
  return !!l.caliente_at || ['contado', 'tarjeta', 'anticipo_cuotas'].includes(l.forma_pago) || l.bcra_resultado === 'apto' || l.estado_dni === 'aprobado'
}

// "Listo para comprar": paga de contado, con tarjeta de crédito (o anticipo + tarjeta, que se guarda como tarjeta)
// o tiene el DNI aprobado por la financiera, y la base lo calificó en prioridad alta (sabe qué moto quiere y escribió
// hace poco; ver migración 040). Un "tarjeta" sin moto elegida o de hace semanas queda en media y no entra.
export function esListo(l) {
  if (l.prioridad && l.prioridad !== 'alta') return false
  return ['contado', 'tarjeta'].includes(l.forma_pago) || l.estado_dni === 'aprobado'
}

// Quiere financiar con DNI (cuotas o anticipo + cuotas) y la financiera todavía no lo aprobó, o el DNI está en
// verificación / rechazado. No es "listo para comprar" hasta que se apruebe (salvo que pague de contado o con tarjeta).
export function financiaSinAprobar(l) {
  if (esListo(l)) return false
  return ['cuotas', 'anticipo_cuotas'].includes(l.forma_pago) || ['pendiente', 'rechazado'].includes(l.estado_dni) || l.bcra_resultado === 'no_apto'
}
const dniEnVerificacion = (l) => financiaSinAprobar(l) && l.estado_dni === 'pendiente' && l.bcra_resultado !== 'no_apto'
const dniNoAprobado = (l) => financiaSinAprobar(l) && (l.estado_dni === 'rechazado' || l.bcra_resultado === 'no_apto')

// Lead nuevo que nadie contactó todavía (últimos 14 días): va directo a "Listos para comprar",
// sin importar el puntaje, para que el vendedor le hable cuanto antes.
export function sinContactar(l, ahora = new Date()) {
  const creado = ms(l.created_at)
  return l.estado === 'nuevo' && !l.duplicado_de && !l.ultimo_contacto_at && !(l.contacto_intentos > 0) && !l.caliente_atendido_at
    && (creado == null || new Date(ahora).getTime() - creado < 14 * DIA)
}

// Ya le habló alguien (aunque no haya cargado el resultado: por ejemplo le escribió desde el chat del CRM).
export function contactado(l) {
  return l.estado !== 'nuevo' || !!l.ultimo_contacto_at || l.contacto_intentos > 0 || !!l.caliente_atendido_at
}

// Último movimiento del lead: cuando entró, se calentó, lo contactaron o cambió el DNI.
export function ultimaActividad(l) {
  return Math.max(ms(l.created_at) ?? 0, ms(l.ultimo_contacto_at) ?? 0, ms(l.caliente_atendido_at) ?? 0, ms(l.caliente_at) ?? 0, ms(l.dni_actualizado_at) ?? 0)
}

// Cuándo hay que volver a escribirle: la fecha cargada o, si ya lo contactaron y nadie la cargó,
// el día siguiente al último contacto a las 10. Así ningún lead contactado se pierde.
export function proximoEfectivo(l) {
  if (l.proximo_contacto_at) return ms(l.proximo_contacto_at)
  if (!contactado(l)) return null
  const base = Math.max(ms(l.ultimo_contacto_at) ?? 0, ms(l.caliente_atendido_at) ?? 0) || ultimaActividad(l)
  return base ? ms(proximoContacto(new Date(base), 1)) : null
}

// Arma la cola. Cada lead aparece una sola vez, en el grupo de mayor prioridad que le toque.
export function colaDeHoy(leads, ahora = new Date()) {
  const t = new Date(ahora).getTime()
  const hoy0 = inicioDelDia(ahora)
  const finHoy = hoy0 + DIA
  // Prioridad alta, todo lead nuevo sin contactar y todo el que esté listo para comprar.
  // La prioridad alta la ponía el bot a casi todos: ya no alcanza para entrar a la cola.
  const abiertos = (leads || []).filter((l) => ABIERTOS.includes(l.estado) && !l.duplicado_de && (!!l.caliente_at || sinContactar(l, ahora) || esListo(l) || !!l.fecha_agenda || !!l.proximo_contacto_at || contactado(l)))
  // Quedó para más adelante: el vendedor cargó una fecha futura, o le habló hoy y le toca mañana.
  const pospuesto = (l) => { const p = proximoEfectivo(l); return p != null && p >= finHoy }
  const usados = new Set()
  const tomar = (filtro, orden) => {
    const r = abiertos.filter((l) => !usados.has(l.id) && filtro(l))
    r.forEach((l) => usados.add(l.id))
    return orden ? orden(r) : r
  }
  const porPuntaje = (r) => r.sort((a, b) => (b.puntaje_compra ?? 0) - (a.puntaje_compra ?? 0))
  const porReciente = (r) => r.sort((a, b) => ultimaActividad(b) - ultimaActividad(a))
  const reciente = (l, dias) => t - ultimaActividad(l) < dias * DIA
  // Se puso caliente (dijo cómo paga, le aprobaron el DNI, volvió a escribir) y nadie lo atendió desde entonces.
  const sinAtender = (l) => !!l.caliente_at && (!l.caliente_atendido_at || ms(l.caliente_atendido_at) < ms(l.caliente_at))

  const citas = tomar(
    // Si ya lo contactaste hoy, sale de la cola (la cita sigue en la Agenda).
    (l) => ms(l.fecha_agenda) != null && ms(l.fecha_agenda) >= hoy0 - 2 * DIA && ms(l.fecha_agenda) < finHoy && !(ms(l.ultimo_contacto_at) >= hoy0),
    (r) => r.sort((a, b) => ms(a.fecha_agenda) - ms(b.fecha_agenda)),
  )
  // Listos para comprar (contado, tarjeta, anticipo + tarjeta o DNI aprobado) de los últimos 7 días, del más reciente
  // al más viejo. Los más viejos siguen en Seguimientos / Se enfrían.
  const listos = tomar(
    (l) => esListo(l) && (sinAtender(l) ? !(ms(l.proximo_contacto_at) >= finHoy) : !pospuesto(l))
      && (t - (fechaListo(l)?.getTime() ?? 0) < 7 * DIA || sinContactar(l, ahora)),
    ordenarCalientes,
  )
  // DNI esperando la respuesta de la financiera (al vendedor ya le llegó el pedido por WhatsApp).
  const verificando = tomar((l) => dniEnVerificacion(l) && !pospuesto(l) && reciente(l, 14), ordenarCalientes)
  // DNI no aprobado: ofrecerle tarjeta, anticipo + tarjeta o el DNI de un familiar.
  const otraOpcion = tomar((l) => dniNoAprobado(l) && !pospuesto(l) && reciente(l, 14), porReciente)
  // Entraron, nadie les habló y todavía no se sabe cómo pagan: hay que calificarlos.
  const nuevos = tomar((l) => sinContactar(l, ahora) && !pospuesto(l), ordenarCalientes)
  // Seguimientos: la fecha que quedó para volver a escribirle, o (si nadie la cargó) el día siguiente al último
  // contacto. Hasta 7 días de atraso; más atrasados pasan a "Se enfrían".
  const volver = tomar(
    (l) => { const p = proximoEfectivo(l); return p != null && p < finHoy && p >= hoy0 - 7 * DIA },
    (r) => r.sort((a, b) => proximoEfectivo(a) - proximoEfectivo(b)),
  )
  // Ya contactados que llevan más de una semana sin novedades (hasta 30 días): se enfrían si nadie insiste.
  const enfriando = tomar((l) => {
    if (!contactado(l)) return false
    if (ms(l.fecha_agenda) != null && ms(l.fecha_agenda) >= finHoy) return false
    const p = proximoEfectivo(l)
    return p != null && p < hoy0 - 7 * DIA && t - ultimaActividad(l) < 30 * DIA
  }, porPuntaje)

  const grupos = [
    { clave: 'citas', titulo: 'Citas', ayuda: 'Citas de hoy y de los últimos 2 días. Confirmá que vienen; si no vinieron, reagendá.', leads: citas },
    { clave: 'calientes', titulo: 'Listos para comprar', ayuda: 'Pagan de contado, con tarjeta (o anticipo + tarjeta) o tienen el DNI aprobado. Los de la última semana y los que todavía nadie contactó, del más nuevo al más viejo.', leads: listos },
    { clave: 'nuevos', titulo: 'Nuevos por calificar', ayuda: 'Entraron y nadie les habló todavía, pero no se sabe cómo pagan. Preguntales qué moto buscan y cómo la quieren pagar.', leads: nuevos },
    { clave: 'volver', titulo: 'Seguimientos de hoy', ayuda: 'Quedaste en escribirles hoy, o les hablaste y no se cargó cuándo volver.', leads: volver },
    { clave: 'enfriando', titulo: 'Se enfrían', ayuda: 'Ya los contactaste y llevan más de una semana sin novedades.', leads: enfriando },
    { clave: 'verificando', titulo: 'DNI en verificación', ayuda: 'Pasaron un DNI y estamos esperando la respuesta de la financiera. Cuando se apruebe pasan a Listos para comprar.', leads: verificando },
    { clave: 'otra_opcion', titulo: 'DNI no aprobado', ayuda: 'No les salió el crédito con DNI. Ofreceles tarjeta, anticipo + tarjeta o el DNI de un familiar.', leads: otraOpcion },
  ].filter((g) => g.leads.length > 0)

  return { grupos, total: grupos.reduce((n, g) => n + g.leads.length, 0) }
}

// Cómo paga: lo primero que el vendedor necesita saber antes de escribir.
const PAGOS = {
  contado: { texto: 'Contado', tono: 'verde' },
  tarjeta: { texto: 'Tarjeta de crédito', tono: 'azul' },
  anticipo_cuotas: { texto: 'Anticipo + cuotas', tono: 'violeta' },
  cuotas: { texto: 'Cuotas con DNI', tono: 'gris' },
}
export function comoPaga(l) {
  if (l.estado_dni === 'aprobado' && !['contado', 'tarjeta'].includes(l.forma_pago)) return { texto: 'DNI aprobado', tono: 'verde' }
  return PAGOS[l.forma_pago] || { texto: 'No dijo cómo paga', tono: 'gris' }
}

export function formatoPlata(valor) {
  const n = Number(String(valor ?? '').replace(/[^\d]/g, ''))
  return n > 0 ? `$${n.toLocaleString('es-AR')}` : ''
}

// Asunto del lead en una línea: qué moto quiere y con qué cuenta (anticipo, usada, crédito, pedido de asesor).
export function asunto(l) {
  const partes = []
  const modelo = String(l.modelo_interes || '').trim()
  partes.push(modelo ? `Quiere ${modelo}` : 'Consultale qué moto busca')
  const anticipo = formatoPlata(l.anticipo)
  if (anticipo) partes.push(`anticipo ${anticipo}`)
  if (String(l.usada_detalle || '').trim()) partes.push(`entrega usada: ${String(l.usada_detalle).trim()}`)
  if (l.estado_dni === 'aprobado' || l.bcra_resultado === 'apto') {
    const monto = formatoPlata(l.monto_aprobado)
    partes.push(monto ? `crédito aprobado por ${monto}` : 'crédito aprobado')
  }
  if (l.caliente_motivo === 'asesor') {
    const motivo = /pidió hablar con un asesor \(([^)\n]+)\)/i.exec(l.notas || '')
    partes.push(motivo ? `pidió un asesor (${motivo[1]})` : 'pidió hablar con un asesor')
  }
  return partes.join(' · ')
}

// Lo que el vendedor ya hizo hoy (para la barra de avance).
export function avanceDeHoy(leads, ahora = new Date()) {
  const hoy0 = inicioDelDia(ahora)
  const deHoy = (f) => ms(f) != null && ms(f) >= hoy0 && ms(f) < hoy0 + DIA
  const todos = leads || []
  return {
    contactados: todos.filter((l) => deHoy(l.ultimo_contacto_at)).length,
    citasFuturas: todos.filter((l) => ABIERTOS.includes(l.estado) && ms(l.fecha_agenda) != null && ms(l.fecha_agenda) >= new Date(ahora).getTime()).length,
  }
}

function fechaLocal(iso) {
  return new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}

// Traduce el resultado de un contacto en los cambios a guardar en el lead.
// tipo: 'escribi' | 'no_contesta' | 'visita' | 'posponer' | 'perdido'. datos: { fecha } o { motivo }.
export function resultadoContacto(lead, tipo, datos = {}, ahora = new Date(), vendedor = '') {
  const ahoraIso = new Date(ahora).toISOString()
  const quien = vendedor || 'vendedor'
  const intentos = (lead.contacto_intentos ?? 0) + 1
  const cambios = { ultimo_contacto_at: ahoraIso }
  if (lead.caliente_at && !lead.caliente_atendido_at) cambios.caliente_atendido_at = ahoraIso
  let nota

  if (tipo === 'escribi') {
    if (lead.estado === 'nuevo') cambios.estado = 'contactado'
    cambios.contacto_intentos = intentos
    cambios.proximo_contacto_at = proximoContacto(ahora, 1)
    nota = `le escribió ${quien}`
  } else if (tipo === 'no_contesta') {
    if (lead.estado === 'nuevo') cambios.estado = 'contactado'
    cambios.contacto_intentos = intentos
    cambios.proximo_contacto_at = proximoContacto(ahora, 2)
    nota = `no contesta (intento ${intentos}) — ${quien}`
  } else if (tipo === 'visita') {
    if (!datos.fecha || Number.isNaN(new Date(datos.fecha).getTime())) throw new Error('Falta el día y la hora de la visita')
    cambios.fecha_agenda = new Date(datos.fecha).toISOString()
    cambios.estado = 'en_negociacion'
    cambios.proximo_contacto_at = null
    cambios.contacto_intentos = 0
    nota = `agendó visita para ${fechaLocal(cambios.fecha_agenda)} — ${quien}`
  } else if (tipo === 'posponer') {
    if (!datos.fecha || Number.isNaN(new Date(datos.fecha).getTime())) throw new Error('Falta la fecha')
    if (lead.estado === 'nuevo') cambios.estado = 'contactado'
    cambios.proximo_contacto_at = new Date(datos.fecha).toISOString()
    nota = `volver a contactar el ${fechaLocal(cambios.proximo_contacto_at)} — ${quien}`
  } else if (tipo === 'perdido') {
    if (!datos.motivo) throw new Error('Falta el motivo')
    cambios.estado = 'perdido'
    cambios.proximo_contacto_at = null
    nota = `perdido — ${String(datos.motivo).toLowerCase()} — ${quien}`
  } else {
    throw new Error(`Resultado desconocido: ${tipo}`)
  }

  const marca = new Date(ahora).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', hour12: false })
  cambios.notas = [lead.notas, `[${marca}] CRM: ${nota}`].filter(Boolean).join('\n')
  return cambios
}
