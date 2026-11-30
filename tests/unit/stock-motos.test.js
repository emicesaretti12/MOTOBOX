import { describe, it, expect } from 'vitest'
import { textoStock } from '../../supabase/functions/stock-motos/logica.ts'

describe('stock para Valen', () => {
  it('agrupa por marca, normaliza nombres y colores y saca repetidos', () => {
    const t = textoStock([
      { marca: 'HONDA', modelo: 'WAVE S', color: 'BLANCO' },
      { marca: 'Honda', modelo: 'XR 190', color: null },
      { marca: 'KELLER', modelo: 'CRONO 110 FULL', color: 'NEGRO' },
      { marca: 'motomel', modelo: 'sirius', color: 'varios' },
      { marca: 'MOTOMEL', modelo: 'SKUA 150', color: 'ARENA' },
      { marca: 'Motomel', modelo: 'Skua 150', color: 'varios' },
      { marca: 'GILERA', modelo: 'SMASH FULL', color: 'NEGRO/ROJO' },
    ])
    expect(t).toBe('Motos 0 km disponibles hoy, entrega inmediata. Gilera: Smash Full (negro y rojo) · Honda: Wave S (blanco), XR 190 (varios colores) · Keller: Crono 110 Full (negro) · Motomel: Sirius (varios colores), Skua 150 (arena).')
  })
  it('sin stock no inventa', () => {
    expect(textoStock([])).toBe('Stock: consultar con el asesor.')
  })
})
