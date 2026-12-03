// Leads calientes: orden de la alerta y mensaje de WhatsApp ya escrito para el vendedor.
import { telefonoWhatsApp } from '../../supabase/functions/seguimiento-auto/logica.ts'

// Primero los que pueden comprar hoy sin crédito; dentro de cada grupo, el más nuevo arriba.
const ORDEN_PAGO = { contado: 0, tarjeta: 1, anticipo_cuotas: 2 }
export function prioridadCaliente(l) {
  if (l.forma_pago in ORDEN_PAGO) return ORDEN_PAGO[l.forma_pago]
  if (l.bcra_resultado === 'apto' || l.estado_dni === 'aprobado') return 3
  return 4
}
// Los cargados a mano como "datos nuevos" (consultas que quedaron sin responder) llevan su etiqueta.
export const esDatoNuevo = (l) => l?.caliente_motivo === 'datos_nuevos'
// Primero los que entraron hoy, después ayer, etc. Dentro del mismo día, los más listos para comprar y los más recientes.
export function ordenarCalientes(leads) {
  const dia = (l) => { const f = fechaEntrada(l); return f ? new Date(f.getFullYear(), f.getMonth(), f.getDate()).getTime() : 0 }
  const fecha = (l) => new Date(l.caliente_at || l.created_at || 0)
  return [...leads].sort((a, b) => dia(b) - dia(a) || prioridadCaliente(a) - prioridadCaliente(b) || fecha(b) - fecha(a))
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

// Arma los bloques de "Listos para comprar": los que nadie contactó, por el día en que entraron (hoy, ayer, …),
// y al final un bloque con los que ya tuvieron contacto y hoy toca seguir. Respeta el orden que ya traen.
const yaContactado = (l) => (!!l.estado && l.estado !== 'nuevo') || !!l.ultimo_contacto_at || l.contacto_intentos > 0 || !!l.caliente_atendido_at
export function seccionesListos(leads, ahora = new Date()) {
  const secciones = []
  for (const l of leads) {
    if (yaContactado(l)) {
      let sec = secciones[secciones.length - 1]
      if (!sec || sec.clave !== 'seguir') { sec = { k: -1, clave: 'seguir', titulo: 'Ya les escribiste: hoy toca seguir', nuevos: false, leads: [] }; secciones.push(sec) }
      sec.leads.push(l)
      continue
    }
    const f = fechaEntrada(l)
    const k = f ? inicio(f) : 0
    let sec = secciones[secciones.length - 1]
    if (!sec || sec.k !== k) {
      sec = { k, clave: `dia-${k}`, titulo: f ? tituloDia(f, ahora) : 'Sin fecha', nuevos: !!f && inicio(f) === inicio(new Date(ahora)), leads: [] }
      secciones.push(sec)
    }
    sec.leads.push(l)
  }
  return secciones
}
