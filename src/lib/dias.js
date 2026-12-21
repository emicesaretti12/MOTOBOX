// Agrupar leads por el día en que entraron (hora de Córdoba), para ver primero lo que trajo la última campaña.
const TZ = 'America/Argentina/Buenos_Aires'

export function claveDia(fecha) {
  const d = new Date(fecha)
  if (Number.isNaN(d.getTime())) return 'sin-fecha'
  return d.toLocaleDateString('en-CA', { timeZone: TZ }) // AAAA-MM-DD
}

const mayuscula = (s) => s.charAt(0).toUpperCase() + s.slice(1)

// "Hoy · lunes 21/12", "Ayer · domingo 20/12", "Sábado 19/12"
export function etiquetaDia(fecha, ahora = new Date()) {
  const k = claveDia(fecha)
  if (k === 'sin-fecha') return 'Sin fecha'
  const d = new Date(fecha)
  const nombre = d.toLocaleDateString('es-AR', { timeZone: TZ, weekday: 'long' })
  const fechaCorta = d.toLocaleDateString('es-AR', { timeZone: TZ, day: 'numeric', month: 'numeric' })
  if (k === claveDia(ahora)) return `Hoy · ${nombre} ${fechaCorta}`
  if (k === claveDia(new Date(new Date(ahora).getTime() - 864e5))) return `Ayer · ${nombre} ${fechaCorta}`
  const anio = d.toLocaleDateString('es-AR', { timeZone: TZ, year: 'numeric' })
  const esteAnio = new Date(ahora).toLocaleDateString('es-AR', { timeZone: TZ, year: 'numeric' })
  return `${mayuscula(nombre)} ${fechaCorta}${anio !== esteAnio ? `/${anio}` : ''}`
}

// Agrupa conservando el orden que ya traen los items (de más nuevo a más viejo).
export function agruparPorDia(items, campo = 'created_at', ahora = new Date()) {
  const grupos = []
  let actual = null
  for (const it of items) {
    const k = claveDia(it[campo])
    if (!actual || actual.clave !== k) {
      actual = { clave: k, titulo: etiquetaDia(it[campo], ahora), items: [] }
      grupos.push(actual)
    }
    actual.items.push(it)
  }
  return grupos
}
