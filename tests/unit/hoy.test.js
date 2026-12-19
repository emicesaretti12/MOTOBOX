import { describe, it, expect } from 'vitest'
import { colaDeHoy, resultadoContacto, proximoContacto, inicioDelDia, avanceDeHoy, comoPaga, asunto, formatoPlata } from '../../src/lib/hoy'

// Martes 10/11/2026 15:00 en Córdoba (18:00 UTC).
const AHORA = new Date('2026-11-10T18:00:00Z')
const hace = (h) => new Date(AHORA.getTime() - h * 36e5).toISOString()
const en = (h) => new Date(AHORA.getTime() + h * 36e5).toISOString()
let n = 0
const L = (o = {}) => ({ id: `l${++n}`, nombre: 'Ana', estado: 'nuevo', prioridad: 'alta', telefono: '3511234567', ...o })
const claves = (leads) => Object.fromEntries(colaDeHoy(leads, AHORA).grupos.map((g) => [g.clave, g.leads.map((l) => l.id)]))

describe('fechas en hora de Argentina', () => {
  it('el día empieza a las 00:00 locales', () => {
    expect(new Date(inicioDelDia(AHORA)).toISOString()).toBe('2026-11-10T03:00:00.000Z')
    expect(new Date(inicioDelDia(new Date('2026-11-11T01:30:00Z'))).toISOString()).toBe('2026-11-10T03:00:00.000Z')
  })
  it('el próximo contacto es a las 10:00 y saltea el domingo', () => {
    expect(proximoContacto(AHORA, 1)).toBe('2026-11-11T13:00:00.000Z')
    const sabado = new Date('2026-11-14T18:00:00Z')
    expect(proximoContacto(sabado, 1)).toBe('2026-11-16T13:00:00.000Z')
  })
})

describe('cola de hoy', () => {
  it('pone cada lead en un solo grupo, por prioridad', () => {
    const cita = L({ estado: 'en_negociacion', fecha_agenda: en(2), caliente_at: hace(50), caliente_atendido_at: hace(40) })
    const caliente = L({ forma_pago: 'contado', caliente_at: hace(5), created_at: hace(5) })
    const aprobado = L({ estado_dni: 'aprobado', created_at: hace(3) })
    const volver = L({ estado: 'contactado', proximo_contacto_at: hace(1) })
    const frio = L({ estado: 'contactado', forma_pago: 'tarjeta', caliente_at: hace(100), caliente_atendido_at: hace(80) })
    // El de tarjeta que se contactó hace 3 días sigue en Listos (abajo, en "hoy toca seguir"): paga con tarjeta.
    expect(claves([frio, volver, aprobado, caliente, cita])).toEqual({
      citas: [cita.id], calientes: [aprobado.id, caliente.id, frio.id], volver: [volver.id],
    })
  })

  it('la prioridad ya no decide: entran los listos, los nuevos sin contactar y los seguimientos de quien ya habló', () => {
    const alta = L({ forma_pago: 'contado', caliente_at: hace(5), created_at: hace(5) })
    const media = L({ prioridad: 'media', estado: 'contactado', proximo_contacto_at: hace(1) })
    const baja = L({ prioridad: 'baja', fecha_agenda: en(1) })
    const sin = L({ prioridad: null, estado: 'contactado', proximo_contacto_at: hace(1) })
    const nuevoMedia = L({ prioridad: 'media', created_at: hace(3) })
    const contactadoMedia = L({ prioridad: 'media', ultimo_contacto_at: hace(2) })
    const contadoBaja = L({ prioridad: 'baja', estado: 'contactado', forma_pago: 'contado', created_at: hace(48), ultimo_contacto_at: hace(30) })
    expect(claves([alta, media, baja, sin, nuevoMedia, contactadoMedia, contadoBaja])).toEqual({
      citas: [baja.id], calientes: [alta.id], nuevos: [nuevoMedia.id], volver: [contadoBaja.id, media.id, sin.id],
    })
  })

  it('un contactado sin próximo paso vuelve al día siguiente; con más de una semana sin novedades se enfría', () => {
    const ayer = L({ estado: 'contactado', created_at: hace(30), ultimo_contacto_at: hace(26) })
    const haceTres = L({ estado: 'contactado', created_at: hace(24 * 4), caliente_atendido_at: hace(24 * 3) })
    const frio = L({ estado: 'contactado', created_at: hace(24 * 12), ultimo_contacto_at: hace(24 * 10) })
    const viejo = L({ estado: 'contactado', created_at: hace(24 * 50), ultimo_contacto_at: hace(24 * 40) })
    const hoy = L({ estado: 'contactado', created_at: hace(5), ultimo_contacto_at: hace(2) })
    expect(claves([ayer, haceTres, frio, viejo, hoy])).toEqual({ volver: [haceTres.id, ayer.id], enfriando: [frio.id] })
  })

  it('escribirle desde el chat (contactado sin resultado cargado) no lo hace desaparecer', () => {
    // Pasó a "contactado" sin fecha de contacto ni próximo paso: mañana vuelve a seguimientos.
    const l = L({ estado: 'contactado', created_at: hace(28), updated_at: hace(27) })
    expect(claves([l])).toEqual({ volver: [l.id] })
  })

  it('los DNI no aprobados van a su grupo y no ensucian los seguimientos', () => {
    const rechazado = L({ estado: 'contactado', forma_pago: 'cuotas', estado_dni: 'rechazado', created_at: hace(48), ultimo_contacto_at: hace(30) })
    const viejo = L({ estado: 'nuevo', forma_pago: 'cuotas', estado_dni: 'rechazado', created_at: hace(24 * 20), proximo_contacto_at: hace(24 * 20) })
    expect(claves([rechazado, viejo])).toEqual({ otra_opcion: [rechazado.id] })
  })

  it('no muestra cerrados, duplicados ni leads sin motivo para contactar', () => {
    expect(colaDeHoy([
      L({ estado: 'perdido', caliente_at: hace(2) }),
      L({ estado: 'venta_cerrada', proximo_contacto_at: hace(2) }),
      L({ duplicado_de: 'x', caliente_at: hace(2) }),
      L({ estado: 'contactado' }),
    ], AHORA).total).toBe(0)
  })

  it('un lead pospuesto para otro día no aparece hasta ese día', () => {
    const l = L({ forma_pago: 'contado', caliente_at: hace(5), proximo_contacto_at: en(30) })
    expect(colaDeHoy([l], AHORA).total).toBe(0)
    expect(claves([l].map((x) => ({ ...x, proximo_contacto_at: en(3) })))).toEqual({ calientes: [l.id] })
  })

  it('las citas viejas no inundan la cola: solo hoy y los 2 días anteriores', () => {
    const vieja = L({ estado: 'contactado', fecha_agenda: hace(24 * 20) })
    const ayer = L({ estado: 'contactado', fecha_agenda: hace(26) })
    expect(claves([vieja, ayer])).toEqual({ citas: [ayer.id] })
  })

  it('una cita ya confirmada hoy sale de la cola', () => {
    const cita = L({ estado: 'en_negociacion', fecha_agenda: en(2) })
    expect(claves([cita])).toEqual({ citas: [cita.id] })
    expect(colaDeHoy([{ ...cita, ...resultadoContacto(cita, 'escribi', {}, AHORA) }], AHORA).total).toBe(0)
  })

  it('listos: del más reciente al más viejo; los contactados de hace más de 7 días ya no entran', () => {
    const tarjeta = L({ forma_pago: 'tarjeta', caliente_at: hace(1), created_at: hace(1) })
    const contado = L({ forma_pago: 'contado', caliente_at: hace(2), created_at: hace(2) })
    const cinco = L({ estado: 'contactado', forma_pago: 'contado', created_at: hace(24 * 5), ultimo_contacto_at: hace(24 * 2) })
    const viejo = L({ estado: 'contactado', forma_pago: 'contado', created_at: hace(24 * 9), ultimo_contacto_at: hace(24 * 2) })
    expect(claves([viejo, contado, cinco, tarjeta]).calientes).toEqual([tarjeta.id, contado.id, cinco.id])
  })

  it('un cliente viejo que vuelve a escribir para comprar aparece en Listos aunque ya lo hayan contactado antes', () => {
    const l = L({ estado: 'contactado', forma_pago: 'tarjeta', created_at: hace(24 * 50), caliente_at: hace(3) })
    expect(claves([l])).toEqual({ calientes: [l.id] })
  })

  it('listos para comprar: contado, tarjeta, anticipo + tarjeta o DNI aprobado, aunque ya los hayan contactado', () => {
    const base = { estado: 'contactado', prioridad: 'alta', created_at: hace(24 * 5) }
    const contado = L({ ...base, forma_pago: 'contado', ultimo_contacto_at: hace(24 * 4) })
    const anticipoTarjeta = L({ ...base, forma_pago: 'tarjeta', anticipo: '500000', ultimo_contacto_at: hace(24 * 2) })
    const aprobado = L({ ...base, forma_pago: 'anticipo_cuotas', estado_dni: 'aprobado', ultimo_contacto_at: hace(24 * 3) })
    const cuotas = L({ ...base, prioridad: 'alta', forma_pago: 'cuotas', ultimo_contacto_at: hace(30) })
    const hoy = L({ ...base, forma_pago: 'contado', ultimo_contacto_at: hace(2) }) // le hablaron hoy: vuelve mañana
    // Tarjeta pero la base lo dejó en media (no sabe qué moto o hace semanas que no escribe): no es "listo".
    const tarjetaMedia = L({ ...base, prioridad: 'media', forma_pago: 'tarjeta', ultimo_contacto_at: hace(30) })
    expect(claves([contado, anticipoTarjeta, aprobado, cuotas, hoy, tarjetaMedia])).toEqual({
      calientes: [contado.id, anticipoTarjeta.id, aprobado.id], volver: [cuotas.id, tarjetaMedia.id],
    })
  })

  it('un caliente contactado con próximo paso no figura como enfriándose', () => {
    const l = L({ estado: 'contactado', forma_pago: 'tarjeta', caliente_at: hace(100), caliente_atendido_at: hace(80), proximo_contacto_at: en(40) })
    expect(colaDeHoy([l], AHORA).total).toBe(0)
  })
})

describe('resultado de un contacto', () => {
  const base = { id: 'a', estado: 'nuevo', notas: 'antes', caliente_at: hace(3), caliente_atendido_at: null, contacto_intentos: 0 }

  it('le escribí: pasa a contactado, marca atendido y vuelve mañana', () => {
    const c = resultadoContacto(base, 'escribi', {}, AHORA, 'Mauricio')
    expect(c).toMatchObject({ estado: 'contactado', contacto_intentos: 1, proximo_contacto_at: '2026-11-11T13:00:00.000Z', caliente_atendido_at: AHORA.toISOString(), ultimo_contacto_at: AHORA.toISOString() })
    expect(c.notas).toMatch(/^antes\n\[.*\] CRM: le escribió Mauricio$/)
  })

  it('no contesta: suma el intento y vuelve en 2 días', () => {
    const c = resultadoContacto({ ...base, estado: 'contactado', contacto_intentos: 2 }, 'no_contesta', {}, AHORA, 'Mauricio')
    expect(c.contacto_intentos).toBe(3)
    expect(c.proximo_contacto_at).toBe('2026-11-12T13:00:00.000Z')
    expect(c.estado).toBeUndefined()
    expect(c.notas).toContain('no contesta (intento 3)')
  })

  it('agendó visita: guarda la cita, pasa a negociación y limpia el próximo contacto', () => {
    const c = resultadoContacto(base, 'visita', { fecha: '2026-11-12T20:00:00Z' }, AHORA, 'Mauricio')
    expect(c).toMatchObject({ estado: 'en_negociacion', fecha_agenda: '2026-11-12T20:00:00.000Z', proximo_contacto_at: null, contacto_intentos: 0 })
    expect(c.notas).toContain('agendó visita para')
    expect(() => resultadoContacto(base, 'visita', {}, AHORA)).toThrow(/día y la hora/)
  })

  it('perdido: exige motivo y deja la nota que frena el recupero automático cuando corresponde', () => {
    const c = resultadoContacto(base, 'perdido', { motivo: 'Compró en otro lado' }, AHORA, 'Mauricio')
    expect(c).toMatchObject({ estado: 'perdido', proximo_contacto_at: null })
    expect(c.notas).toMatch(/compró en otro/)
    expect(() => resultadoContacto(base, 'perdido', {}, AHORA)).toThrow(/motivo/)
  })

  it('posponer: guarda la fecha elegida', () => {
    const c = resultadoContacto(base, 'posponer', { fecha: '2026-11-20T13:00:00Z' }, AHORA)
    expect(c.proximo_contacto_at).toBe('2026-11-20T13:00:00.000Z')
    expect(c.estado).toBe('contactado')
  })

  it('después de registrar el contacto, el lead sale de la cola de hoy', () => {
    const lead = L({ forma_pago: 'contado', caliente_at: hace(3) })
    const despues = { ...lead, ...resultadoContacto(lead, 'escribi', {}, AHORA) }
    expect(colaDeHoy([despues], AHORA).total).toBe(0)
    expect(avanceDeHoy([despues], AHORA).contactados).toBe(1)
  })
})

describe('cómo paga y asunto', () => {
  it('muestra la forma de pago o avisa que no la dijo', () => {
    expect(comoPaga({ forma_pago: 'contado' }).texto).toBe('Contado')
    expect(comoPaga({ forma_pago: 'anticipo_cuotas' }).texto).toBe('Anticipo + cuotas')
    expect(comoPaga({}).texto).toBe('No dijo cómo paga')
  })
  it('formatea montos escritos de cualquier forma', () => {
    expect(formatoPlata('$2.500.000')).toBe('$2.500.000')
    expect(formatoPlata('600000')).toBe('$600.000')
    expect(formatoPlata(1000000)).toBe('$1.000.000')
    expect(formatoPlata('no sé')).toBe('')
  })
  it('arma el asunto con moto, anticipo, usada, crédito y pedido de asesor', () => {
    expect(asunto({ modelo_interes: 'Honda Wave S', anticipo: '600000', usada_detalle: 'Honda Tornado 300' }))
      .toBe('Quiere Honda Wave S · anticipo $600.000 · entrega usada: Honda Tornado 300')
    expect(asunto({ estado_dni: 'aprobado', monto_aprobado: 1500000 })).toBe('Consultale qué moto busca · crédito aprobado por $1.500.000')
    expect(asunto({ caliente_motivo: 'asesor', notas: 'x\n[6/11] Bot: el cliente pidió hablar con un asesor (El DNI del familiar tampoco pasó: ofrecerle tarjeta)' }))
      .toBe('Consultale qué moto busca · pidió un asesor (El DNI del familiar tampoco pasó: ofrecerle tarjeta)')
  })
})

describe('DNI sin aprobar', () => {
  it('no van a Listos hasta que la financiera aprueba el DNI', () => {
    const nuevo = { estado: 'nuevo', prioridad: 'alta', created_at: new Date(AHORA.getTime() - 3600e3).toISOString() }
    const pendiente = L({ ...nuevo, forma_pago: 'cuotas', estado_dni: 'pendiente', bcra_resultado: 'apto', caliente_at: hace(1) })
    const rechazado = L({ ...nuevo, forma_pago: 'cuotas', estado_dni: 'rechazado', bcra_resultado: 'no_apto' })
    const aprobado = L({ ...nuevo, forma_pago: 'cuotas', estado_dni: 'aprobado', caliente_at: hace(1) })
    const tarjeta = L({ ...nuevo, forma_pago: 'tarjeta' })
    // Si paga de contado o con tarjeta está listo, aunque haya pasado un DNI que no salió.
    const tarjetaDni = L({ ...nuevo, forma_pago: 'tarjeta', estado_dni: 'pendiente' })
    const contadoRechazado = L({ ...nuevo, forma_pago: 'contado', estado_dni: 'rechazado' })
    expect(claves([pendiente, rechazado, aprobado, tarjeta, tarjetaDni, contadoRechazado])).toEqual({
      calientes: expect.arrayContaining([aprobado.id, tarjeta.id, tarjetaDni.id, contadoRechazado.id]),
      verificando: [pendiente.id],
      otra_opcion: [rechazado.id],
    })
  })
})

import { aInputLocal, citaParaGuardar } from '../../src/lib/fechas'
describe('cita del formulario de escritorio', () => {
  const ahora = new Date('2026-12-01T15:55:00Z')
  it('una cita para este mismo momento no se guarda (era el clic al marcar contactado)', () => {
    expect(citaParaGuardar(aInputLocal(ahora.toISOString()), null, ahora)).toBe(null)
  })
  it('una cita de verdad se guarda con zona horaria', () => {
    const manana = new Date('2026-12-02T13:00:00Z')
    expect(citaParaGuardar(aInputLocal(manana.toISOString()), null, ahora)).toBe(manana.toISOString())
  })
  it('si no se toca, queda igual', () => {
    expect(citaParaGuardar(aInputLocal('2026-12-05T14:00:00+00:00'), '2026-12-05T14:00:00+00:00', ahora)).toBe('2026-12-05T14:00:00+00:00')
    expect(citaParaGuardar('', '2026-12-05T14:00:00+00:00', ahora)).toBe(null)
  })
})

import { serieDiaria, variacion, porOrigen, ventasComparadas } from '../../src/lib/modulos'
describe('números del inicio', () => {
  const ahora = new Date('2026-12-03T18:00:00Z') // 15:00 en Córdoba
  it('cuenta los leads por día en hora de Argentina', () => {
    const s = serieDiaria(['2026-12-03T12:00:00Z', '2026-12-03T02:00:00Z', '2026-12-02T15:00:00Z'], ahora, 3)
    expect(s.map((d) => d.n)).toEqual([0, 2, 1]) // 02:00Z del 3 es el 2 a la noche en Córdoba
    expect(s[2].dia).toBe('03/12')
  })
  it('variación y origen', () => {
    expect(variacion(12, 10)).toBe(20)
    expect(variacion(5, 0)).toBe(null)
    expect(porOrigen(['whatsapp', 'whatsapp', 'instagram', 'x'])[0]).toEqual({ clave: 'whatsapp', nombre: 'WhatsApp', n: 2, pct: 50 })
  })
  it('compara las ventas del mes con el mes pasado hasta el mismo día', () => {
    expect(ventasComparadas(['2026-12-02T15:00:00Z', '2026-11-02T15:00:00Z', '2026-11-20T15:00:00Z'], ahora)).toEqual({ este: 1, pasado: 1 })
  })
})
