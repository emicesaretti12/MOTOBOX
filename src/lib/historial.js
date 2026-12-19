// Limpia el historial de cambios de un lead para que el vendedor lea solo lo que pasó de verdad.
// - Saca los "cambios" que no cambian nada (vacío → vacío, o el mismo valor).
// - Saca la línea "Vendedor: <id>" cuando la base ya anotó el mismo cambio como "Vendedor Asignado" con el nombre.
// - Saca las líneas repetidas: mismo campo, mismos valores y misma persona en el mismo minuto
//   (la ficha y la base anotan el mismo cambio dos veces).
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const limpio = (v) => String(v ?? '').trim()

export function limpiarHistorial(lista = []) {
  const vistos = new Set()
  return lista.filter((h) => {
    const antes = limpio(h.valor_anterior)
    const despues = limpio(h.valor_nuevo)
    const esCreacion = /creaci[oó]n de lead/i.test(h.campo || '')
    if (!esCreacion && antes === despues) return false
    if (/^vendedor$/i.test(h.campo || '') && (UUID.test(antes) || UUID.test(despues))) return false
    const minuto = String(h.created_at || '').slice(0, 16)
    const clave = [String(h.campo || '').toLowerCase(), antes, despues, h.usuario_id || h.usuario?.full_name || '', minuto].join('|')
    if (vistos.has(clave)) return false
    vistos.add(clave)
    return true
  })
}
