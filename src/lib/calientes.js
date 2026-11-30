// Leads calientes: orden de la alerta y mensaje de WhatsApp ya escrito para el vendedor.
import { telefonoWhatsApp } from '../../supabase/functions/seguimiento-auto/logica.ts'

// Primero los que pueden comprar hoy sin crédito; dentro de cada grupo, el más nuevo arriba.
const ORDEN_PAGO = { contado: 0, tarjeta: 1, anticipo_cuotas: 2 }
export function prioridadCaliente(l) {
  if (l.forma_pago in ORDEN_PAGO) return ORDEN_PAGO[l.forma_pago]
  if (l.bcra_resultado === 'apto' || l.estado_dni === 'aprobado') return 3
  return 4
}
// Los cargados a mano como "datos nuevos" (consultas que quedaron sin responder) van primero.
export const esDatoNuevo = (l) => l?.caliente_motivo === 'datos_nuevos'
export function ordenarCalientes(leads) {
  const fecha = (l) => new Date(l.caliente_at || l.created_at || 0)
  return [...leads].sort((a, b) => Number(esDatoNuevo(b)) - Number(esDatoNuevo(a)) || prioridadCaliente(a) - prioridadCaliente(b) || fecha(b) - fecha(a))
}

function primerNombre(n) {
  const p = String(n || '').replace(/[^\p{L}\s]/gu, ' ').trim().split(/\s+/)[0] || ''
  if (!p || p.length < 2 || /^sin$/i.test(p)) return ''
  return p[0].toUpperCase() + p.slice(1).toLowerCase()
}

// Mensaje ya escrito para que el vendedor solo tenga que tocar "enviar".
export function primerMensaje(nombreCliente, vendedor) {
  const nombre = primerNombre(nombreCliente)
  const yo = primerNombre(vendedor)
  const quien = yo ? `Soy ${yo} del equipo de MotoBox Córdoba` : 'Te escribo del equipo de MotoBox Córdoba'
  return `¡Hola${nombre ? ' ' + nombre : ''}! ${quien} 🏍️ Con nosotros te podés llevar tu próxima moto financiada solo con tu DNI.`
}

export function mensajeCaliente(l, vendedor) {
  return primerMensaje(l?.nombre, vendedor)
}

export function linkCaliente(l, vendedor) {
  const t = telefonoWhatsApp(l.telefono)
  return t ? `https://wa.me/${t}?text=${encodeURIComponent(mensajeCaliente(l, vendedor))}` : null
}

// Nombre para mostrar: los que llegaron sin nombre se ven como "Lead nuevo de WhatsApp/Instagram".
export function nombreVisible(l) {
  const n = String(l?.nombre || '').trim()
  if (n && !/^sin nombre/i.test(n) && !/^cliente$/i.test(n)) return n
  const canal = l?.origen === 'instagram' ? 'Instagram' : l?.origen === 'whatsapp' ? 'WhatsApp' : ''
  return canal ? `Lead nuevo de ${canal}` : 'Lead nuevo'
}

// Día en que escribió. Para los "datos nuevos" cargados a mano es el día que figura en la nota
// ("escribió por WhatsApp el 27/11"), porque el lead se creó después; para el resto, cuando se creó.
export function fechaEntrada(l) {
  if (l?.caliente_motivo === 'datos_nuevos') {
    const m = [...String(l.notas || '').matchAll(/escribi(?:ó|r) por WhatsApp el (\d{1,2})\/(\d{1,2})/gi)].pop()
    if (m) {
      const ref = new Date(l.caliente_at || l.created_at || Date.now())
      const mes = Number(m[2]) - 1
      const anio = ref.getFullYear() - (mes > ref.getMonth() ? 1 : 0)
      return new Date(anio, mes, Number(m[1]), 12)
    }
  }
  return l?.created_at ? new Date(l.created_at) : null
}

const inicio = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
const ddmm = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

export function textoEntrada(fecha, ahora = new Date()) {
  if (!fecha) return ''
  const d = new Date(fecha)
  const dias = Math.round((inicio(new Date(ahora)) - inicio(d)) / 864e5)
  if (dias <= 0) return 'Entró hoy'
  if (dias === 1) return 'Entró ayer'
  return `Entró el ${DIAS[d.getDay()].slice(0, 3)} ${ddmm(d)}`
}

export function tituloDia(fecha, ahora = new Date()) {
  const d = new Date(fecha)
  const dias = Math.round((inicio(new Date(ahora)) - inicio(d)) / 864e5)
  const nombre = dias <= 0 ? 'Hoy' : dias === 1 ? 'Ayer' : DIAS[d.getDay()][0].toUpperCase() + DIAS[d.getDay()].slice(1)
  return `${nombre} ${ddmm(d)}`
}

// Arma los bloques de "Listos para comprar": primero los datos nuevos separados por el día en que
// escribieron (del más reciente al más viejo) y después el resto.
export function seccionesListos(leads, ahora = new Date()) {
  const nuevos = leads.filter(esDatoNuevo)
  const resto = leads.filter((l) => !esDatoNuevo(l))
  if (!nuevos.length) return [{ clave: 'todos', titulo: null, leads }]
  const porDia = new Map()
  for (const l of [...nuevos].sort((a, b) => (fechaEntrada(b) ?? 0) - (fechaEntrada(a) ?? 0))) {
    const f = fechaEntrada(l)
    const k = f ? inicio(f) : 0
    if (!porDia.has(k)) porDia.set(k, { clave: `dia-${k}`, titulo: `🆕 Datos nuevos · ${f ? tituloDia(f, ahora) : 'sin fecha'}`, nuevos: true, leads: [] })
    porDia.get(k).leads.push(l)
  }
  const secciones = [...porDia.values()]
  if (resto.length) secciones.push({ clave: 'resto', titulo: 'Otros listos para comprar', leads: resto })
  return secciones
}
