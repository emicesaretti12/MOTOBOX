// Fechas de los formularios de escritorio (input datetime-local, que trabaja en hora local sin zona).

// ISO guardado en la base -> valor para el input, en hora local.
export function aInputLocal(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

// Valor del input -> lo que se guarda en fecha_agenda.
// - Sin cambios: queda exactamente como estaba.
// - Se convierte a ISO con zona (antes se guardaba la hora local como si fuera UTC: 3 h de diferencia).
// - Una "cita" para este mismo momento no es una visita (pasaba al marcar al cliente como contactado): no se guarda.
export function citaParaGuardar(valor, anterior, ahora = new Date()) {
  if (!valor) return null
  if (anterior && aInputLocal(anterior) === valor) return anterior
  const d = new Date(valor)
  if (Number.isNaN(d.getTime())) return null
  if (Math.abs(d.getTime() - new Date(ahora).getTime()) < 15 * 60000) return null
  return d.toISOString()
}
