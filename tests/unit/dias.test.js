import { describe, it, expect } from 'vitest'
import { claveDia, etiquetaDia, agruparPorDia } from '../../src/lib/dias'

const ahora = new Date('2026-12-21T12:00:00Z') // lunes 9:00 en Córdoba
describe('leads por día', () => {
  it('usa el día de Córdoba (UTC-3)', () => {
    expect(claveDia('2026-12-21T02:30:00Z')).toBe('2026-12-20') // domingo 23:30
  })
  it('etiquetas Hoy / Ayer / día de la semana', () => {
    expect(etiquetaDia('2026-12-21T11:00:00Z', ahora)).toMatch(/^Hoy · lunes 21\/12$/)
    expect(etiquetaDia('2026-12-20T20:00:00Z', ahora)).toMatch(/^Ayer · domingo 20\/12$/)
    expect(etiquetaDia('2026-12-19T20:00:00Z', ahora)).toMatch(/^Sábado 19\/12$/)
  })
  it('agrupa en orden', () => {
    const g = agruparPorDia([
      { id: 1, created_at: '2026-12-21T11:00:00Z' }, { id: 2, created_at: '2026-12-20T22:00:00Z' },
      { id: 3, created_at: '2026-12-20T13:00:00Z' }, { id: 4, created_at: '2026-12-19T13:00:00Z' },
    ], 'created_at', ahora)
    expect(g.map((x) => [x.clave, x.items.length])).toEqual([['2026-12-21', 1], ['2026-12-20', 2], ['2026-12-19', 1]])
  })
})
