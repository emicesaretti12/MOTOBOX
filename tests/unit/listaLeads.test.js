import { vi } from 'vitest'
vi.mock('../../src/lib/supabase', () => ({ supabase: {}, traerTodos: async () => ({ data: [] }) }))
import { describe, it, expect } from 'vitest'
import { aplicarCambio, soloColumnas } from '../../src/lib/listaLeads'

const a = { id: 'a', nombre: 'Ana', estado: 'nuevo', vendedor_asignado: 'v1', vendedor: { id: 'v1', full_name: 'Mauri' } }
const b = { id: 'b', nombre: 'Beto', estado: 'contactado', vendedor_asignado: null, vendedor: null }

describe('cambios en tiempo real sin volver a bajar la lista', () => {
  it('actualiza la fila y conserva el vendedor', () => {
    const r = aplicarCambio([a, b], { eventType: 'UPDATE', new: { ...a, estado: 'contactado', notas: 'muy largo' } })
    expect(r[0].estado).toBe('contactado')
    expect(r[0].vendedor.full_name).toBe('Mauri')
    expect('notas' in r[0]).toBe(false)
    expect(r[1]).toBe(b)
  })
  it('lead nuevo arriba, con el nombre del vendedor', () => {
    const r = aplicarCambio([a], { eventType: 'INSERT', new: { id: 'c', nombre: 'Caro', estado: 'nuevo', vendedor_asignado: 'v2' } }, { nombreVendedor: () => 'Lu' })
    expect(r.map((l) => l.id)).toEqual(['c', 'a'])
    expect(r[0].vendedor).toEqual({ id: 'v2', full_name: 'Lu' })
  })
  it('borrado y reasignado a otro vendedor salen de la lista del vendedor', () => {
    expect(aplicarCambio([a, b], { eventType: 'DELETE', old: { id: 'a' } }).map((l) => l.id)).toEqual(['b'])
    const soloMios = (f) => f.vendedor_asignado === 'v1'
    expect(aplicarCambio([a], { eventType: 'UPDATE', new: { ...a, vendedor_asignado: 'v2' } }, { visible: soloMios })).toEqual([])
  })
  it('soloColumnas deja afuera las notas', () => {
    expect(soloColumnas({ id: 'x', notas: 'n', nombre: 'X' })).toEqual({ id: 'x', nombre: 'X' })
  })
})
