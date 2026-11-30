import { describe, it, expect } from 'vitest'
import { ordenarCalientes, mensajeCaliente, linkCaliente } from '../../src/lib/calientes'

const L = (o) => ({ nombre: 'diego', telefono: '3511234567', caliente_at: '2026-11-08T12:00:00Z', ...o })

describe('alerta de leads calientes', () => {
  it('ordena contado, tarjeta, anticipo, apto y al final el resto; lo más nuevo primero', () => {
    const r = ordenarCalientes([
      L({ id: 'asesor', forma_pago: 'cuotas', caliente_motivo: 'asesor' }),
      L({ id: 'tarjeta', forma_pago: 'tarjeta' }),
      L({ id: 'contado-viejo', forma_pago: 'contado', caliente_at: '2026-11-05T12:00:00Z' }),
      L({ id: 'apto', forma_pago: 'cuotas', bcra_resultado: 'apto' }),
      L({ id: 'contado-nuevo', forma_pago: 'contado' }),
      L({ id: 'anticipo', forma_pago: 'anticipo_cuotas' }),
    ]).map((l) => l.id)
    expect(r).toEqual(['contado-nuevo', 'contado-viejo', 'tarjeta', 'anticipo', 'apto', 'asesor'])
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

describe('datos nuevos primero', () => {
  it('los marcados como datos nuevos van arriba aunque otros paguen de contado', () => {
    const r = ordenarCalientes([
      { id: 'a', forma_pago: 'contado', caliente_at: '2026-11-29T10:00:00Z' },
      { id: 'b', caliente_motivo: 'datos_nuevos', caliente_at: '2026-11-29T09:00:00Z' },
      { id: 'c', caliente_motivo: 'datos_nuevos', caliente_at: '2026-11-29T11:00:00Z' },
    ])
    expect(r.map((l) => l.id)).toEqual(['c', 'b', 'a'])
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
  it('agrupa los datos nuevos por día y deja el resto al final', () => {
    const n = (d, id) => ({ id, caliente_motivo: 'datos_nuevos', caliente_at: '2026-11-30T03:00:00Z', notas: `escribió por WhatsApp el ${d}/11` })
    const s = seccionesListos([n(29, 'a'), n(27, 'b'), n(29, 'c'), { id: 'd', created_at: '2026-11-27T12:00:00Z' }], new Date(2026, 10, 30, 10))
    expect(s.map((x) => [x.titulo, x.leads.map((l) => l.id).join('')])).toEqual([
      ['🆕 Datos nuevos · Ayer 29/11', 'ac'], ['🆕 Datos nuevos · Viernes 27/11', 'b'], ['Otros listos para comprar', 'd'],
    ])
  })
})
