import { describe, it, expect } from 'vitest'
import { ordenarCalientes, mensajeCaliente, linkCaliente } from '../../src/lib/calientes'
import { describe as d2, it as it2, expect as ex2 } from 'vitest'

const L = (o) => ({ nombre: 'diego', telefono: '3511234567', caliente_at: '2026-11-08T12:00:00Z', ...o })

describe('alerta de leads calientes', () => {
  it('ordena del más reciente al más viejo (cuando entró o pasó a listo)', () => {
    const r = ordenarCalientes([
      L({ id: 'b', created_at: '2026-11-05T10:00:00Z', caliente_at: '2026-11-06T12:00:00Z' }),
      L({ id: 'a', created_at: '2026-11-07T09:00:00Z', caliente_at: null }),
      L({ id: 'c', created_at: '2026-11-04T09:00:00Z', caliente_at: null }),
    ]).map((l) => l.id)
    expect(r).toEqual(['a', 'b', 'c'])
  })

  it('arma el primer mensaje con nombre y vendedor', () => {
    const m = mensajeCaliente(L({ forma_pago: 'contado', modelo_interes: 'Honda Wave S' }), 'Mauricio Barbosa')
    expect(m).toBe('¡Hola Diego! Soy Mauricio del equipo de MotoBox Córdoba 🏍️ Con nosotros te podés llevar tu próxima moto financiada solo con tu DNI.')
  })

  it('no inventa nombre cuando falta', () => {
    const m = mensajeCaliente(L({ nombre: 'Sin nombre (whatsapp)' }), '')
    expect(m).toBe('¡Hola! Te escribo del equipo de MotoBox Córdoba 🏍️ Con nosotros te podés llevar tu próxima moto financiada solo con tu DNI.')
  })

  it('el link lleva el mensaje; sin teléfono no hay link', () => {
    expect(linkCaliente(L({ forma_pago: 'contado' }), 'Mauricio')).toMatch(/^https:\/\/wa\.me\/549351\d+\?text=/)
    expect(linkCaliente(L({ telefono: '' }), 'Mauricio')).toBeNull()
  })
})

describe('orden de Listos para comprar', () => {
  it('primero los más recientes, aunque haya datos nuevos de otros días', () => {
    const hoy = new Date(); hoy.setHours(10, 0, 0, 0)
    const r = ordenarCalientes([
      { id: 'viejo', caliente_motivo: 'datos_nuevos', caliente_at: hoy.toISOString(), notas: 'escribió por WhatsApp el 1/1' },
      { id: 'hoy-contado', forma_pago: 'contado', created_at: hoy.toISOString() },
      { id: 'hoy', created_at: new Date(hoy.getTime() + 3600e3).toISOString() },
    ])
    expect(r.map((l) => l.id)).toEqual(['hoy', 'hoy-contado', 'viejo'])
  })
})

import { nombreVisible, fechaEntrada, textoEntrada, seccionesListos } from '../../src/lib/calientes'
describe('Listos con fecha y nombre', () => {
  it('sin nombre se ve como lead nuevo del canal', () => {
    expect(nombreVisible({ nombre: 'Sin nombre (whatsapp)', origen: 'whatsapp' })).toBe('Lead nuevo de WhatsApp')
    expect(nombreVisible({ nombre: '', origen: 'instagram' })).toBe('Lead nuevo de Instagram')
    expect(nombreVisible({ nombre: 'Ayelen' })).toBe('Ayelen')
  })
  it('la fecha de los datos nuevos sale de la nota', () => {
    const l = { caliente_motivo: 'datos_nuevos', caliente_at: '2026-11-30T03:10:00Z', notas: 'x\n[30/11] 🆕 DATOS NUEVOS: volvió a escribir por WhatsApp el 27/11 y quedó sin respuesta' }
    const f = fechaEntrada(l)
    expect([f.getDate(), f.getMonth()]).toEqual([27, 10])
    expect(textoEntrada(f, new Date(2026, 10, 30, 10))).toBe('Entró el vie 27/11')
    expect(textoEntrada(new Date(2026, 10, 29, 9), new Date(2026, 10, 30, 10))).toBe('Entró ayer')
  })
  it('agrupa por el día en que entraron', () => {
    const n = (d, id) => ({ id, caliente_motivo: 'datos_nuevos', caliente_at: '2026-11-30T03:00:00Z', notas: `escribió por WhatsApp el ${d}/11` })
    const s = seccionesListos([{ id: 'h', created_at: '2026-11-30T15:00:00Z' }, n(29, 'a'), n(29, 'c'), n(27, 'b'), { id: 'd', created_at: '2026-11-27T15:00:00Z' }], new Date(2026, 10, 30, 14))
    expect(s.map((x) => [x.titulo, x.leads.map((l) => l.id).join('')])).toEqual([
      ['Hoy 30/11', 'h'], ['Ayer 29/11', 'ac'], ['Viernes 27/11', 'bd'],
    ])
  })
})

d2('mensaje de seguimiento', () => {
  it2('si ya le hablaron, retoma la charla con la moto y no se presenta de nuevo', () => {
    const m = mensajeCaliente({ nombre: 'ana lópez', estado: 'contactado', ultimo_contacto_at: '2026-12-10T12:00:00Z', modelo_interes: 'Honda Wave S' }, 'Mauricio Barbosa')
    ex2(m).toContain('¡Hola Ana!')
    ex2(m).toContain('te escribo de nuevo')
    ex2(m).toContain('la Honda Wave S')
    ex2(m).not.toContain('financiada solo con tu DNI')
  })
  it2('con el DNI aprobado lo dice', () => {
    ex2(mensajeCaliente({ nombre: 'Beto', estado: 'contactado', estado_dni: 'aprobado' }, '')).toContain('crédito ya está aprobado')
  })
})
