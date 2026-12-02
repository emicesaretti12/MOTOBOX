import { describe, it, expect } from 'vitest'
import { intencion, armarDia, textoHoy, textoMenu, textoLista, textoResumen, nombreCorto, recortar, botonesMenu } from '../../supabase/functions/aviso-vendedor/asistente.ts'

const AHORA = new Date('2026-12-02T17:00:00Z') // 14:00 en Córdoba
const hace = (h) => new Date(AHORA.getTime() - h * 3600e3).toISOString()
const en = (h) => new Date(AHORA.getTime() + h * 3600e3).toISOString()
let n = 0
const L = (x) => ({ id: `l${++n}`, nombre: `Cliente ${n}`, telefono: '3515551234', estado: 'nuevo', created_at: hace(2), ...x })

describe('asistente del vendedor: qué pide', () => {
  it('entiende los botones del menú y frases sueltas', () => {
    expect(intencion('📋 A quién hablar')).toBe('hoy')
    expect(intencion('a quien le hablo hoy?')).toBe('hoy')
    expect(intencion('Qué hago hoy')).toBe('hoy')
    expect(intencion('🪪 DNI pendientes')).toBe('dni')
    expect(intencion('hay algun dni para consultar?')).toBe('dni')
    expect(intencion('📅 Citas de hoy')).toBe('citas')
    expect(intencion('quién viene hoy a la agencia? agenda')).toBe('citas')
    expect(intencion('Nuevos')).toBe('nuevos')
    expect(intencion('seguimientos')).toBe('seguimientos')
    expect(intencion('resumen')).toBe('resumen')
    expect(intencion('Gracias!')).toBe('gracias')
    expect(intencion('Hola')).toBe('menu')
    expect(intencion('')).toBe('menu')
  })
  // Los botones de los avisos (Aprobado / No aprobado) los atiende leerRespuesta antes que esto.
  it('los títulos de los botones del menú entran en WhatsApp', () => {
    for (const b of botonesMenu) expect([...b.titulo].length).toBeLessThanOrEqual(20)
  })
})

describe('asistente del vendedor: el día', () => {
  it('ordena citas, aprobados, listos y seguimientos sin repetir, y deja afuera los DNI sin aprobar', () => {
    const cita = L({ estado: 'contactado', fecha_agenda: en(2), ultimo_contacto_at: hace(30) })
    const aprobado = L({ estado_dni: 'aprobado', forma_pago: 'cuotas', caliente_at: hace(1) })
    const listo = L({ forma_pago: 'contado' })
    const viejo = L({ created_at: hace(20 * 24) })
    const dniPendiente = L({ forma_pago: 'cuotas', estado_dni: 'pendiente' })
    const dniRechazado = L({ forma_pago: 'tarjeta', estado_dni: 'rechazado' })
    const seguir = L({ estado: 'contactado', ultimo_contacto_at: hace(48), proximo_contacto_at: hace(1) })
    const pospuesto = L({ estado: 'contactado', ultimo_contacto_at: hace(5), proximo_contacto_at: en(48) })
    const perdido = L({ estado: 'perdido' })
    const d = armarDia([cita, aprobado, listo, viejo, dniPendiente, dniRechazado, seguir, pospuesto, perdido], AHORA)
    expect(d.citas.map((l) => l.id)).toEqual([cita.id])
    expect(d.aprobados.map((l) => l.id)).toEqual([aprobado.id])
    expect(d.listos.map((l) => l.id)).toEqual([listo.id])
    expect(d.seguimientos.map((l) => l.id)).toEqual([seguir.id])
    expect(d.verificando.map((l) => l.id)).toEqual([dniPendiente.id])
  })
  it('arma el mensaje con links para escribir y avisa cuando no hay nadie', () => {
    const d = armarDia([L({ nombre: 'Sin nombre (whatsapp)', modelo_interes: 'Honda Wave', forma_pago: 'contado' })], AHORA)
    const t = textoHoy(d, 'Mauricio')
    expect(t).toContain('Mauricio, esto es lo que tenés hoy')
    expect(t).toContain('Listos para comprar')
    expect(t).toContain('*Lead nuevo de WhatsApp* (entró')
    expect(t).toContain('Honda Wave · contado')
    expect(t).toContain('wa.me/5493515551234')
    expect(textoHoy(armarDia([], AHORA), 'Mauricio')).toContain('hoy no tenés a nadie pendiente')
  })
  it('corta las listas largas y nunca pasa el límite de WhatsApp', () => {
    const muchos = Array.from({ length: 40 }, () => L({ forma_pago: 'contado', modelo_interes: 'x'.repeat(80) }))
    const t = textoHoy(armarDia(muchos, AHORA))
    expect(t).toContain('…y 34 más en el CRM')
    expect(recortar('a\n'.repeat(5000)).length).toBeLessThanOrEqual(3960)
    expect(textoLista('🆕 *Entraron hoy*', [], 'Hoy todavía no entró nadie nuevo.')).toBe('Hoy todavía no entró nadie nuevo.')
  })
  it('menú y resumen', () => {
    expect(textoMenu('Mauricio')).toContain('¡Hola Mauricio!')
    expect(textoResumen(armarDia([L({ forma_pago: 'contado' })], AHORA), 3, 2)).toContain('DNI para consultar en la financiera: 2')
    expect(nombreCorto('.')).toBe('Lead nuevo de WhatsApp')
    expect(nombreCorto('Juan Pérez')).toBe('Juan Pérez')
  })
})
