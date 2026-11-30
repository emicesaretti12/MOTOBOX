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
  it('arma el mensaje con lo que hay', () => {
    const t = textoAvisoDni({ id: 'abc', nombre: 'Melina', telefono: '5493511234567', dni: '41322592', dni_titular_relacion: 'titular', forma_pago: 'cuotas', modelo_interes: 'Keller Crono 110 Full', bcra_situacion: 1 })
    expect(t).toContain('🪪 DNI 41322592\n')
    expect(t).toContain('👤 Melina')
    expect(t).toContain('🏍️ Quiere: Keller Crono 110 Full')
    expect(t).toContain('💳 Paga: cuotas con DNI')
    expect(t).toContain('https://motoboxcordoba.online/leads/abc')
  })
  it('aclara cuando el DNI es de un familiar y si no hay nombre', () => {
    const t = textoAvisoDni({ id: 'x', nombre: 'Sin nombre (whatsapp)', dni: '30111222', dni_titular_relacion: 'familiar', anticipo: '300 mil' })
    expect(t).toContain('👤 Sin nombre')
    expect(t).toContain('(de un familiar)')
    expect(t).toContain('anticipo 300 mil')
  })
  it('detecta el error de la ventana de 24 h', () => {
    expect(fueraDeVentana('SendPulse respondió HTTP 400: Re-engagement message (131047)')).toBe(true)
    expect(fueraDeVentana('SendPulse respondió HTTP 400: Contact is invalid')).toBe(false)
  })
})
