import { describe, it, expect } from 'vitest'
import { textoAvisoDni, telefonoWhatsApp, fueraDeVentana } from '../../supabase/functions/aviso-vendedor/logica.ts'

describe('aviso de DNI al vendedor', () => {
  it('normaliza teléfonos argentinos', () => {
    expect(telefonoWhatsApp('351 555-1234')).toBe('5493515551234')
    expect(telefonoWhatsApp('0351 15 5551234')).toBe('5493515551234')
    expect(telefonoWhatsApp('+54 9 351 555 1234')).toBe('5493515551234')
    expect(telefonoWhatsApp('54 351 5551234')).toBe('5493515551234')
    expect(telefonoWhatsApp('')).toBe(null)
  })
  it('arma el pedido de consulta', () => {
    const t = textoAvisoDni({ id: 'abc', nombre: 'Melina', telefono: '5493511234567', dni: '41322592', dni_titular_relacion: 'titular', forma_pago: 'cuotas', modelo_interes: 'Keller Crono 110 Full', bcra_situacion: 1, bcra_resultado: 'apto' }, 'Mauricio Barbosa')
    expect(t).toMatch(/^¡Hola Mauricio! 👋 ¿Me consultás este DNI en la financiera\?/)
    expect(t).toContain('🪪 *41322592*')
    expect(t).toContain('👤 Melina\n')
    expect(t).toContain('🏍️ Keller Crono 110 Full')
    expect(t).toContain('💳 cuotas con DNI')
    expect(t).toMatch(/Ya pasó el BCRA. Cuando tengas la respuesta tocá un botón 👇$/)
    expect(textoAvisoDni({ id: 'x', dni: '1', forma_pago: 'tarjeta' })).toMatch(/\nCuando tengas la respuesta/)
  })
  it('aclara cuando el DNI es de un familiar y si no hay nombre', () => {
    const t = textoAvisoDni({ id: 'x', nombre: 'Sin nombre (whatsapp)', dni: '30111222', dni_titular_relacion: 'familiar', anticipo: '300 mil' })
    expect(t).toContain('👤 Cliente sin nombre')
    expect(t).toContain('(es de un familiar)')
    expect(t).toContain('anticipo 300 mil')
  })
  it('detecta el error de la ventana de 24 h', () => {
    expect(fueraDeVentana('SendPulse respondió HTTP 400: Re-engagement message (131047)')).toBe(true)
    expect(fueraDeVentana('SendPulse respondió HTTP 400: Contact is invalid')).toBe(false)
  })
})

import { leerRespuesta, textoAprobadoVendedor, textoRechazadoVendedor, textoPedirOtroDni, botonesDni } from '../../supabase/functions/aviso-vendedor/logica.ts'
describe('respuesta del vendedor', () => {
  const id = '5d64ed5a-a01c-4a5c-a6fb-087ee658dac3'
  it('lee los botones', () => {
    expect(leerRespuesta('✅ Aprobado', `{"button_reply":{"id":"dni_ok_${id}"}}`)).toEqual({ resultado: 'aprobado', leadId: id })
    expect(leerRespuesta('❌ No aprobado', `{"id":"dni_no_${id}"}`)).toEqual({ resultado: 'rechazado', leadId: id })
    expect(botonesDni(id).map((b) => b.titulo)).toEqual(['✅ Aprobado', '❌ No aprobado'])
  })
  it('entiende si lo escribe a mano', () => {
    expect(leerRespuesta('aprobado')).toEqual({ resultado: 'aprobado', leadId: null })
    expect(leerRespuesta('Aprobó!')).toEqual({ resultado: 'aprobado', leadId: null })
    expect(leerRespuesta('no aprobado')).toEqual({ resultado: 'rechazado', leadId: null })
    expect(leerRespuesta('NO APROBÓ')).toEqual({ resultado: 'rechazado', leadId: null })
    expect(leerRespuesta('rechazado')).toEqual({ resultado: 'rechazado', leadId: null })
    expect(leerRespuesta('Qué onda Emi ?')).toBe(null)
    expect(leerRespuesta('Ok 👍🏼')).toBe(null)
  })
  it('le pasa el contacto al vendedor si aprueba', () => {
    const t = textoAprobadoVendedor({ id, nombre: 'Melina', telefono: '5493511234567' })
    expect(t).toContain('APROBADO el DNI de Melina')
    expect(t).toContain('https://wa.me/5493511234567')
  })
  it('si no aprueba avisa qué pasó con el cliente', () => {
    expect(textoRechazadoVendedor({ id, nombre: 'Melina' }, true)).toContain('Ya le escribí a Melina')
    expect(textoRechazadoVendedor({ id, nombre: 'Melina', telefono: '3511234567' }, false)).toContain('https://wa.me/5493511234567')
    expect(textoPedirOtroDni({ id, nombre: 'Sin nombre (whatsapp)' })).toMatch(/^Te escribo de MotoBox/)
    expect(textoPedirOtroDni({ id, nombre: 'melina pérez' })).toMatch(/^Melina, te escribo/)
  })
})
