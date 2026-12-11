import { describe, it, expect } from 'vitest'
import { normalizarConfig, cotizar, textoPresupuesto, planesCargados, motoParaLead, redondear, montoPatente, tramoPatente, hojasParaExportar } from '../../src/lib/calculadora'

const conf = normalizarConfig({
  motos: [{ modelo: 'Keller Crono 110 Full', precio: 1650000 }, { modelo: 'Honda Wave S 110', precio: '3.400.000' }],
  contado: { descuento_pct: 0 },
  tarjetas: [{ id: 'naranja', nombre: 'Naranja', opciones: [{ cuotas: 6, recargo_pct: 20 }, { cuotas: 3, recargo_pct: 10 }, { cuotas: 12, recargo_pct: null }] }],
  credito: { nombre: 'Crédito con DNI', anticipo_min_pct: 20, gastos_pct: 5, opciones: [{ cuotas: 12, recargo_pct: 60 }] },
  extras: { patentamiento: 100000, formulario: 0, flete: 0 },
})

describe('calculadora de precios', () => {
  it('normaliza la configuración y ordena las cuotas', () => {
    expect(conf.motos[1].precio).toBe(3400000)
    expect(conf.tarjetas[0].opciones.map((o) => o.cuotas)).toEqual([3, 6, 12])
    expect(planesCargados(conf)).toBe(true)
    expect(planesCargados(normalizarConfig(null))).toBe(false)
  })

  it('cotiza tarjeta sin anticipo y oculta los planes sin recargo', () => {
    const c = cotizar(conf, { precio: 1650000 })
    expect(c.contado.precio).toBe(1650000)
    const n = c.tarjetas[0].opciones
    expect(n.map((o) => o.cuotas)).toEqual([3, 6])
    expect(n[0].cuota).toBe(605000)
    expect(n[0].total).toBe(1815000)
    expect(n[1].cuota).toBe(330000)
  })

  it('el crédito pide anticipo mínimo y suma gastos', () => {
    const sin = cotizar(conf, { precio: 1000000 })
    expect(sin.credito.opciones).toEqual([])
    expect(sin.credito.falta_anticipo).toBe(200000)
    const con = cotizar(conf, { precio: 1000000, anticipo: 200000 })
    // (1.000.000 - 200.000) * 1,05 * 1,60 / 12 = 112.000
    expect(con.credito.opciones[0].cuota).toBe(112000)
  })

  it('suma patentamiento, casco y sellado como la planilla', () => {
    const c = normalizarConfig({
      motos: [], contado: { recargo_tarjeta_pct: 8.8 }, sellado_pct: 2.5,
      patentes: [{ nombre: 'Hasta 130cc', hasta_cc: 130, monto: 300000 }, { nombre: 'Más de 301cc', hasta_cc: null, monto: 700000, pct: 7, pct_desde: 10000000 }],
      cascos: [{ nombre: '1 casco', monto: 65000 }],
      tarjetas: [{ id: 'naranja', nombre: 'Naranja', opciones: [{ cuotas: 3, recargo_pct: 10, etiqueta: 'Plan Z' }, { cuotas: 24, recargo_pct: 38 }] }],
    })
    // Planilla: moto 1.972.500 + casco 65.000 + sellado 2,5 % = 2.086.812,5 (sin patente).
    const sin = cotizar(c, { precio: 1972500, casco: 0, sellado: true })
    expect(sin.contado.precio).toBe(1972500 + 65000 + 49313)
    // Precio de tarjeta calculado con el recargo general si la moto no tiene uno propio.
    expect(sin.tarjeta.moto).toBe(Math.round(1972500 * 1.088))
    const con = cotizar(c, { precio: 1813200, tarjeta: 1972500, patente: 0, casco: 0, sellado: true })
    expect(con.tarjeta.total).toBe(1972500 + 300000 + 65000 + 49313)
    expect(con.tarjetas[0].opciones.map((o) => o.clave)).toEqual(['naranja-Plan Z', 'naranja-24'])
    // Planilla: Naranja 24 sobre 2.100.000 con coeficiente 1,38 → cupón 2.898.000, cuota 120.750.
    const n24 = cotizar(c, { precio: 2100000, tarjeta: 2100000 }).tarjetas[0].opciones[1]
    expect([n24.total, n24.cuota]).toEqual([2898000, 120750])
    // Más de 10 millones: patente 7 % del precio.
    expect(montoPatente(c, 1, 12000000)).toBe(840000)
    expect(montoPatente(c, 1, 5000000)).toBe(700000)
    expect(tramoPatente(c, 110)).toBe(0)
    expect(tramoPatente(c, 650)).toBe(1)
  })

  it('las configuraciones viejas con patentamiento fijo siguen andando', () => {
    const vieja = normalizarConfig({ extras: { patentamiento: 100000, formulario: 5000, flete: 0 } })
    expect(vieja.patentes).toHaveLength(1)
    const c = cotizar(vieja, { precio: 1000000, patente: tramoPatente(vieja, null), otros: true })
    expect(c.contado.precio).toBe(1105000)
  })

  it('arma el presupuesto solo con lo elegido', () => {
    const c = cotizar(conf, { precio: 1650000 })
    const t = textoPresupuesto({ cot: c, modelo: 'Keller Crono 110 Full', cliente: 'marcelo perez', vendedor: 'Mauricio Barbosa', elegidas: new Set(['naranja-6']), hoy: new Date(2026, 10, 27) })
    expect(t).toContain('¡Hola Marcelo!')
    expect(t).toContain('6 cuotas de $330.000')
    expect(t).not.toContain('Contado')
    expect(t).not.toContain('3 cuotas')
    expect(t).toContain('27/11')
  })

  it('encuentra la moto del lead', () => {
    expect(motoParaLead(conf, 'keller full')?.modelo).toBe('Keller Crono 110 Full')
    expect(motoParaLead(conf, 'wave')?.modelo).toBe('Honda Wave S 110')
    expect(motoParaLead(conf, '')).toBe(null)
  })

  it('no cotiza sin precio', () => {
    expect(cotizar(conf, { precio: '' })).toBe(null)
  })
})
