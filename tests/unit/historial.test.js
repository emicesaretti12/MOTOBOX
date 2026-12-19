import { describe, it, expect } from 'vitest'
import { limpiarHistorial } from '../../src/lib/historial'

const t = '2026-12-17T21:33:10Z'

describe('limpiarHistorial', () => {
  it('saca los cambios vacíos y el vendedor con id', () => {
    const r = limpiarHistorial([
      { id: 1, campo: 'Email', valor_anterior: null, valor_nuevo: '', created_at: t },
      { id: 2, campo: 'Vendedor', valor_anterior: null, valor_nuevo: '1586253d-4bd9-462e-96d9-efb66faa6596', created_at: t },
      { id: 3, campo: 'Vendedor Asignado', valor_anterior: null, valor_nuevo: 'Mauricio Barbosa', created_at: t },
      { id: 4, campo: 'Creación de lead', valor_anterior: null, valor_nuevo: null, created_at: t },
    ])
    expect(r.map((h) => h.id)).toEqual([3, 4])
  })

  it('deja una sola vez el mismo cambio anotado dos veces', () => {
    const r = limpiarHistorial([
      { id: 1, campo: 'Estado', valor_anterior: 'nuevo', valor_nuevo: 'contactado', usuario_id: 'u', created_at: t },
      { id: 2, campo: 'Estado', valor_anterior: 'nuevo', valor_nuevo: 'contactado', usuario_id: 'u', created_at: '2026-12-17T21:33:40Z' },
      { id: 3, campo: 'Estado', valor_anterior: 'contactado', valor_nuevo: 'perdido', usuario_id: 'u', created_at: t },
    ])
    expect(r.map((h) => h.id)).toEqual([1, 3])
  })
})

import { nombreOpcion } from '../../src/lib/calculadora'
import { nombreVisible } from '../../src/lib/calientes'

describe('textos para el vendedor', () => {
  it('no repite las cuotas en el nombre del plan', () => {
    expect(nombreOpcion({ etiqueta: '3 cuotas', cuotas: 3 })).toBe('3 cuotas')
    expect(nombreOpcion({ etiqueta: 'una cuota', cuotas: 1 })).toBe('1 pago')
    expect(nombreOpcion({ etiqueta: 'Plan Z', cuotas: 3 })).toBe('Plan Z · 3 cuotas')
  })
  it('un nombre sin letras se muestra como lead nuevo', () => {
    expect(nombreVisible({ nombre: '..', origen: 'whatsapp' })).toBe('Lead nuevo de WhatsApp')
    expect(nombreVisible({ nombre: '🥰', origen: 'instagram' })).toBe('Lead nuevo de Instagram')
    expect(nombreVisible({ nombre: 'valen tín' })).toBe('valen tín')
  })
})
