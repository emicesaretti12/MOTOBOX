import { describe, it, expect } from 'vitest'
import { proximoPaso, hayQueHablarHoy, habladoHoy } from '../../src/lib/hoy'

const ahora = new Date('2026-12-19T18:00:00Z') // sábado 15:00 en Córdoba
const base = { estado: 'nuevo', created_at: '2026-12-19T15:00:00Z' }

describe('próximo paso de la lista de leads', () => {
  it('nuevo sin contactar: escribirle ya', () => {
    expect(proximoPaso(base, ahora).clave).toBe('escribir_ya')
    expect(hayQueHablarHoy(base, ahora)).toBe(true)
  })
  it('contactado ayer sin fecha: hablar hoy', () => {
    const l = { estado: 'contactado', created_at: '2026-12-15T12:00:00Z', ultimo_contacto_at: '2026-12-18T14:00:00Z' }
    expect(proximoPaso(l, ahora).clave).toBe('hoy')
  })
  it('quedó para hace 3 días: atrasado', () => {
    const l = { estado: 'contactado', created_at: '2026-12-01T12:00:00Z', ultimo_contacto_at: '2026-12-10T14:00:00Z', proximo_contacto_at: '2026-12-16T13:00:00Z' }
    const p = proximoPaso(l, ahora)
    expect(p.clave).toBe('atrasado')
    expect(p.texto).toBe('Atrasado 3 días')
    expect(hayQueHablarHoy(l, ahora)).toBe(true)
  })
  it('fecha futura: más adelante, no hoy', () => {
    const l = { estado: 'contactado', created_at: '2026-12-01T12:00:00Z', ultimo_contacto_at: '2026-12-19T14:00:00Z', proximo_contacto_at: '2026-12-21T13:00:00Z' }
    expect(proximoPaso(l, ahora).clave).toBe('despues')
    expect(hayQueHablarHoy(l, ahora)).toBe(false)
    expect(habladoHoy(l, ahora)).toBe(true)
  })
  it('cita de hoy primero; vendido sin paso', () => {
    expect(proximoPaso({ ...base, estado: 'en_negociacion', ultimo_contacto_at: '2026-12-18T12:00:00Z', fecha_agenda: '2026-12-19T20:00:00Z' }, ahora).clave).toBe('cita_hoy')
    expect(proximoPaso({ ...base, estado: 'venta_cerrada' }, ahora).clave).toBe('cerrado')
  })
})
