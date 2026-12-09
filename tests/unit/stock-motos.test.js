import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { textoStock, LIMITE_STOCK } from '../../supabase/functions/stock-motos/logica.ts'

describe('stock para Valen', () => {
  it('agrupa por marca, normaliza nombres, pone primero lo que cargó el local y saca repetidos', () => {
    const t = textoStock([
      { marca: 'HONDA', modelo: 'WAVE S', color: 'BLANCO' },
      { marca: 'Honda', modelo: 'XR 190', color: null },
      { marca: 'KELLER', modelo: 'CRONO 110 FULL', color: 'NEGRO' },
      { marca: 'motomel', modelo: 'sirius', color: 'varios' },
      { marca: 'MOTOMEL', modelo: 'SKUA 150', color: 'ARENA' },
      { marca: 'Motomel', modelo: 'Skua 150', color: 'varios' },
      { marca: 'GILERA', modelo: 'SMASH FULL', color: 'NEGRO/ROJO' },
    ])
    expect(t).toBe('Motos 0 km disponibles hoy, entrega inmediata. Honda: Wave S (blanco), XR 190 · Keller: Crono 110 Full (negro) · Motomel: Sirius, Skua 150 (arena) · Gilera: Smash Full (negro y rojo).')
  })

  it('si el mismo modelo viene sin color y después con color, queda el color', () => {
    expect(textoStock([{ marca: 'Honda', modelo: 'Wave S' }, { marca: 'HONDA', modelo: 'WAVE S', color: 'ROJO' }]))
      .toBe('Motos 0 km disponibles hoy, entrega inmediata. Honda: Wave S (rojo).')
  })

  it('sin stock no inventa', () => {
    expect(textoStock([])).toBe('Stock: consultar con el asesor.')
  })

  it('con el inventario completo no pasa el límite de SendPulse y deja afuera primero las motos grandes de catálogo', () => {
    const motos = [{ marca: 'HONDA', modelo: 'WAVE S', color: 'BLANCO', categoria: 'economica', cilindrada: '110cc' }]
    for (let i = 0; i < 120; i++) motos.push({ marca: `Marca${i % 9}`, modelo: `Grande ${i} Adventure Touring`, color: null, categoria: 'viajar', cilindrada: `${600 + i}cc` })
    for (let i = 0; i < 90; i++) motos.push({ marca: `Marca${i % 7}`, modelo: `Urbana ${i}`, color: null, categoria: 'economica', cilindrada: `${110 + i}cc` })
    const t = textoStock(motos)
    expect(t.length).toBeLessThanOrEqual(LIMITE_STOCK)
    expect(LIMITE_STOCK).toBeLessThan(1024)
    expect(t).toContain('Honda: Wave S (blanco)')
    expect(t).toContain('Urbana 0')
    expect(t).not.toContain('Grande 119')
    expect(t).toMatch(/ Hay \d+ modelos más: si preguntan por uno que no está acá, consultalo con el asesor\.$/)
    // Nunca corta un modelo a la mitad: todo lo nombrado es un modelo entero de la lista.
    const nombrados = t.replace(/^Motos 0 km disponibles hoy, entrega inmediata\. /, '').replace(/\. Hay .*$/, '')
      .split(' · ').flatMap((p) => p.replace(/^[^:]+: /, '').split(', '))
    for (const n of nombrados) expect(motos.some((m) => n.replace(/ \(.*\)$/, '').toLowerCase() === m.modelo.toLowerCase())).toBe(true)
  })

  it('las dos copias (stock-motos y sendpulse-eventos) tienen la misma lógica', () => {
    const sinComentarios = (f) => readFileSync(f, 'utf8').split('\n').filter((l) => !l.startsWith('//')).join('\n')
    expect(sinComentarios('supabase/functions/sendpulse-eventos/stock.ts')).toBe(sinComentarios('supabase/functions/stock-motos/logica.ts'))
  })
})
