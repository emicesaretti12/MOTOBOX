import { describe, it, expect } from 'vitest'
import { numero, cilindrada, nombreLindo, claveMoto, detectarColumnas, leerLista, compararListas, aplicarCambios, variacion } from '../../src/lib/listaPrecios'
import { leerXlsx, crearXlsx, leerCsv } from '../../src/lib/xlsx'
import { normalizarConfig, hojasParaExportar } from '../../src/lib/calculadora'

// Igual que la hoja "Motos segun sisema" de la planilla de MotoBox.
const SISTEMA = [
  ['Código', 'Sel', 'Mod', 'Artículo', 'Modelo', 'Marca', 'Subrubro', 'Act.', '$ Costo', 'Fch. Costo', 'Rec', '$ Contado', '% Ctdo.', 'Fch.Ctdo.', 'Stock'],
  [960001, false, false, 'KELLER CRONO FULL 110 A D/T', 'CRONO FULL ADT', 'KELLER', '110 CC', 'S', 1540000, 45735, '$', 2737310, 77.75, 45967, 11],
  [960002, false, false, 'BAJAJ ROUSER NS 200 DUNLOP', 'ROUSER NS 200 D', 'BAJAJ', '200 CC', 'S', 0, 45735, '$', 0, 0, 45735, 0],
  [960005, false, false, 'KELLER CRONO CLASSIC ECO 110 R T/T', 'CRONO CLASSIC E', 'KELLER', '110 CC', 'S', 1360000, 45735, '$', 2238560, 64.6, 45967, 130],
]

describe('lista de precios', () => {
  it('lee números como los escriben en Argentina', () => {
    expect(numero('1.972.500')).toBe(1972500)
    expect(numero('$ 1.972.500,50')).toBe(1972500.5)
    expect(numero('1,972,500.00')).toBe(1972500)
    expect(numero('1972500')).toBe(1972500)
    expect(numero('1,5')).toBe(1.5)
    expect(numero(2737310)).toBe(2737310)
    expect(numero('')).toBe(null)
    expect(numero('consultar')).toBe(null)
  })

  it('saca la cilindrada y arma nombres prolijos', () => {
    expect(cilindrada('110 CC')).toBe(110)
    expect(cilindrada(null, 'HONDA XR 150L')).toBe(150)
    expect(nombreLindo('KELLER CRONO FULL 110 A D/T')).toBe('Keller Crono Full 110 A D/T')
    expect(claveMoto('Keller', 'Crono 110 Full')).toBe(claveMoto('KELLER', 'KELLER CRONO FULL 110'))
  })

  it('reconoce las columnas de la hoja del sistema', () => {
    const d = detectarColumnas([[null], ['Lista de precios diciembre'], ...SISTEMA])
    expect(d.fila_encabezado).toBe(2)
    expect(d.columnas).toMatchObject({ codigo: 0, modelo: 3, marca: 5, cc: 6, contado: 11, costo: 8 })
    expect(d.dudas).toEqual([])
    const items = leerLista([[null], ['Lista'], ...SISTEMA], d)
    expect(items.map((i) => i.modelo)).toEqual(['Keller Crono Full 110 A D/T', 'Keller Crono Classic Eco 110 R T/T'])
    expect(items[0]).toMatchObject({ codigo: '960001', marca: 'Keller', cc: 110, precio: 2737310 })
  })

  it('con "$ Contado" del sistema y "contado" de la planilla, usa el de la planilla y avisa', () => {
    const filas = [
      ['Código', 'Artículo', 'Marca', '$ Contado', 'contado', 'financiado'],
      [960033, 'MOTOMEL SKUA 150', 'MOTOMEL', 4481370, 3047600, 2900000],
    ]
    const d = detectarColumnas(filas)
    expect(d.columnas.contado).toBe(4)
    expect(d.columnas.tarjeta).toBe(5)
    expect(d.dudas).toContain('contado')
    expect(leerLista(filas, d)[0]).toMatchObject({ precio: 3047600, tarjeta: 2900000 })
  })

  it('una lista de proveedor con precio y costo: usa el costo con margen si no hay precio', () => {
    const filas = [['Descripción', 'Costo'], ['Motomel Blitz 110', '1.000.000'], ['TOTAL', null]]
    const d = detectarColumnas(filas)
    expect(d.columnas.costo).toBe(1)
    expect(leerLista(filas, { ...d, margen_pct: 30 })[0].precio).toBe(1300000)
  })

  it('compara con lo cargado y aplica solo lo elegido', () => {
    const actuales = [
      { codigo: null, marca: 'Keller', modelo: 'Keller Crono Full 110 A D/T', precio: 2500000, tarjeta: null },
      { codigo: '960005', marca: 'Keller', modelo: 'Crono Eco', precio: 2238560, tarjeta: null },
    ]
    const nuevos = leerLista(SISTEMA, detectarColumnas(SISTEMA))
    const cmp = compararListas(actuales, nuevos)
    expect(cmp.map((c) => c.estado)).toEqual(['cambia', 'igual'])
    expect(variacion(2500000, 2737310)).toBe(9.5)
    const lista = aplicarCambios(actuales, cmp.filter((c) => c.estado !== 'igual'), '2026-12-11')
    expect(lista[0]).toMatchObject({ precio: 2737310, codigo: '960001', cc: 110, actualizado: '2026-12-11' })
    expect(actuales[0].precio).toBe(2500000)
    const otra = compararListas(lista, [{ codigo: null, marca: 'Honda', modelo: 'Honda Wave S', precio: 3000000, tarjeta: null }])
    expect(otra[0].estado).toBe('nueva')
    expect(aplicarCambios(lista, otra)).toHaveLength(3)
  })

  it('lo que se exporta se puede volver a importar', async () => {
    const config = normalizarConfig({
      motos: [{ codigo: '1', marca: 'Honda', modelo: 'Honda Wave S', cc: 110, precio: 3000000, tarjeta: 3300000 }],
      patentes: [{ nombre: 'Hasta 130', hasta_cc: 130, monto: 300000 }],
      tarjetas: [{ id: 'naranja', nombre: 'Naranja', opciones: [{ cuotas: 12, recargo_pct: 18 }] }, { id: 'sol', nombre: 'Tarjeta Sol', opciones: [{ cuotas: 9, recargo_pct: 20 }] }],
    })
    const hojas = hojasParaExportar(config)
    expect(hojas[0].filas[0]).toContain('Naranja 12 cuotas (cuota)')
    expect(hojas[0].filas[1].slice(4, 7)).toEqual([3000000, 3300000, 300000])
    expect(hojas[0].filas[1][8]).toBe(Math.ceil(3894000 / 12))
    const leidas = await leerXlsx(crearXlsx(hojas))
    const d = detectarColumnas(leidas[0].filas)
    const items = leerLista(leidas[0].filas, d)
    expect(items[0]).toMatchObject({ codigo: '1', modelo: 'Honda Wave S', precio: 3000000, tarjeta: 3300000, cc: 110 })
    expect(compararListas(config.motos, items)[0].estado).toBe('igual')
  })

  it('limpia los saltos de línea que Excel guarda como _x000D_', async () => {
    const hojas = await leerXlsx(crearXlsx([{ nombre: 'H', filas: [['Modelo', 'Precio'], ['Honda NAVI_x000D_', 3533400]] }]))
    expect(hojas[0].filas[1][0]).toBe('Honda NAVI')
  })

  it('lee CSV con punto y coma', () => {
    const [h] = leerCsv('Modelo;Precio\n"Gilera Smash; 110";"1.200.000"\n')
    expect(h.filas[1]).toEqual(['Gilera Smash; 110', '1.200.000'])
    const d = detectarColumnas(h.filas)
    expect(leerLista(h.filas, d)[0].precio).toBe(1200000)
  })
})
