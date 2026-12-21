import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import {
  leerConfig, atiendeContacto, decidir, historialParaClaude, pedidoWebhook, resultadoParaClaude, ejecutarAgente,
  limpiarTexto, HERRAMIENTAS, type EventoChat, type RespuestaClaude,
} from '../../supabase/functions/valen-agente/logica.ts'
import { modoDelLead, promptConversacion, resumenLead, fechaAR, PROMPT_BASE } from '../../supabase/functions/valen-agente/prompt.ts'

const ahora = new Date('2026-12-19T18:00:00Z') // sábado 15:00 en Córdoba
const ev = (id: number, minutosAtras: number, tipo: string, autor: string, texto: string): EventoChat =>
  ({ id, created_at: new Date(ahora.getTime() - minutosAtras * 60_000).toISOString(), tipo, autor, texto })

describe('valen-agente: configuración', () => {
  it('arranca apagado y lee los ajustes', () => {
    expect(leerConfig([]).modo).toBe('apagado')
    const c = leerConfig([
      { clave: 'valen_codigo_modo', valor: 'prueba' },
      { clave: 'valen_codigo_probadores', valor: '+54 9 351 555-1234, abc123' },
      { clave: 'valen_codigo_canales', valor: 'whatsapp' },
      { clave: 'valen_codigo_pausa_humano_min', valor: 30 },
      { clave: 'valen_codigo_espera_seg', valor: 0 },
    ])
    expect(c).toEqual({ modo: 'prueba', probadores: ['3515551234', 'abc123'], canales: ['whatsapp'], pausaHumanoMin: 30, esperaMs: 0 })
  })
  it('en prueba solo atiende a los probadores; activo atiende a todos', () => {
    const prueba = leerConfig([{ clave: 'valen_codigo_modo', valor: 'prueba' }, { clave: 'valen_codigo_probadores', valor: '3515551234,abc123' }])
    expect(atiendeContacto(prueba, 'whatsapp', 'x', '+5493515551234')).toBe(true)
    expect(atiendeContacto(prueba, 'instagram', 'abc123', null)).toBe(true)
    expect(atiendeContacto(prueba, 'whatsapp', 'y', '+5493519999999')).toBe(false)
    const activo = leerConfig([{ clave: 'valen_codigo_modo', valor: 'activo' }, { clave: 'valen_codigo_canales', valor: 'instagram' }])
    expect(atiendeContacto(activo, 'instagram', 'z', null)).toBe(true)
    expect(atiendeContacto(activo, 'whatsapp', 'z', null)).toBe(false)
    expect(atiendeContacto(activo, 'facebook', 'z', null)).toBe(false)
    expect(atiendeContacto(leerConfig([]), 'whatsapp', 'z', null)).toBe(false)
  })
})

describe('valen-agente: cuándo contesta', () => {
  const cfg = leerConfig([{ clave: 'valen_codigo_modo', valor: 'activo' }])
  it('contesta el último mensaje del cliente', () => {
    const eventos = [ev(3, 0, 'mensaje_entrante', 'cliente', 'precio?'), ev(2, 1, 'mensaje_entrante', 'cliente', 'hola')]
    expect(decidir(eventos, 3, cfg, ahora, false)).toEqual({ responder: true })
  })
  it('si llegó otro mensaje después, contesta ese (no este)', () => {
    const eventos = [ev(3, 0, 'mensaje_entrante', 'cliente', 'precio?'), ev(2, 1, 'mensaje_entrante', 'cliente', 'hola')]
    expect(decidir(eventos, 2, cfg, ahora, false).responder).toBe(false)
  })
  it('no contesta si ya le contestaron o si ya respondió a este mensaje', () => {
    expect(decidir([ev(4, 0, 'mensaje_saliente', 'agente', 'hola!'), ev(3, 1, 'mensaje_entrante', 'cliente', 'hola')], 3, cfg, ahora, false).responder).toBe(false)
    expect(decidir([ev(3, 0, 'mensaje_entrante', 'cliente', 'hola')], 3, cfg, ahora, true).responder).toBe(false)
  })
  it('se calla si un asesor escribió hace poco', () => {
    const conHumano = [ev(5, 0, 'mensaje_entrante', 'cliente', 'dale'), ev(4, 20, 'mensaje_saliente', 'humano', 'te paso fotos')]
    expect(decidir(conHumano, 5, cfg, ahora, false)).toEqual({ responder: false, motivo: 'un asesor está atendiendo el chat' })
    const viejo = [ev(5, 0, 'mensaje_entrante', 'cliente', 'dale'), ev(4, 120, 'mensaje_saliente', 'humano', 'te paso fotos')]
    expect(decidir(viejo, 5, cfg, ahora, false).responder).toBe(true)
  })
})

describe('valen-agente: historial', () => {
  it('ordena, junta mensajes seguidos, marca al asesor y empieza por el cliente', () => {
    const eventos = [
      ev(6, 0, 'mensaje_entrante', 'cliente', 'con tarjeta'),
      ev(5, 1, 'mensaje_entrante', 'cliente', '[Audio]'),
      ev(4, 2, 'mensaje_saliente', 'humano', 'Hola, soy Juan'),
      ev(3, 3, 'mensaje_saliente', 'agente', '¡Hola! ¿Cómo la pensás pagar?'),
      ev(2, 4, 'mensaje_entrante', 'cliente', 'hola, precio de la wave'),
      ev(1, 5, 'mensaje_saliente', 'agente', 'mensaje de una campaña'),
      ev(0, 60 * 24 * 30, 'mensaje_entrante', 'cliente', 'muy viejo'),
    ]
    expect(historialParaClaude(eventos, ahora)).toEqual([
      { role: 'user', content: 'hola, precio de la wave' },
      { role: 'assistant', content: '¡Hola! ¿Cómo la pensás pagar?\n[asesor] Hola, soy Juan' },
      { role: 'user', content: '[Audio]\ncon tarjeta' },
    ])
  })
})

describe('valen-agente: herramientas -> webhook del bot', () => {
  const ctx = { contactId: 'c1', canal: 'whatsapp' as const, telefono: '+5493515551234', nombrePerfil: 'Juli' }
  it('contado y tarjeta salen por "contado" (el webhook distingue con forma_pago)', () => {
    expect(pedidoWebhook('registrar_calificacion', { forma_pago: 'anticipo_tarjeta', modelo: 'Wave', nombre: 'Juli', anticipo: '500 mil' }, ctx))
      .toMatchObject({ accion: 'contado', forma_pago: 'tarjeta', modelo: 'Wave', anticipo: '500 mil', contact_id: 'c1', telefono: '+5493515551234', origen: 'whatsapp' })
    expect(pedidoWebhook('registrar_calificacion', { forma_pago: 'contado', modelo: 'XR' }, ctx)).toMatchObject({ accion: 'contado', forma_pago: 'contado' })
  })
  it('cuotas sale por "financia" con el DNI limpio', () => {
    expect(pedidoWebhook('registrar_calificacion', { forma_pago: 'cuotas', dni: '30.123.456', relacion: 'familiar' }, ctx))
      .toMatchObject({ accion: 'financia', forma_pago: 'cuotas', dni: '30123456', relacion: 'familiar' })
    expect(pedidoWebhook('registrar_calificacion', { forma_pago: 'anticipo_cuotas', dni: '30123456' }, ctx)).toMatchObject({ forma_pago: 'anticipo' })
  })
  it('derivar, visita y baja', () => {
    expect(pedidoWebhook('derivar_asesor', { motivo: 'quiere hablar' }, ctx)).toMatchObject({ accion: 'derivar', motivo: 'quiere hablar' })
    expect(pedidoWebhook('agendar_visita', { cuando: 'lunes 21/12 a las 10:30', detalle: 'Wave roja' }, ctx))
      .toMatchObject({ accion: 'visita', visita: 'lunes 21/12 a las 10:30 — Wave roja' })
    expect(pedidoWebhook('dar_baja', {}, ctx)).toMatchObject({ accion: 'baja' })
    expect(pedidoWebhook('otra', {}, ctx)).toBeNull()
  })
  it('a Claude solo le vuelve lo útil', () => {
    expect(JSON.parse(resultadoParaClaude(200, { lead_id: 'x', precalificacion: 'apto', mensaje_bot: 'Listo', pedir_otro_dni: 'no', alerta_dni: false })))
      .toEqual({ ok: true, precalificacion: 'apto', mensaje_bot: 'Listo', pedir_otro_dni: 'no', alerta_dni: false })
    expect(JSON.parse(resultadoParaClaude(500, null)).ok).toBe(false)
  })
  it('las herramientas tienen esquemas cerrados (strict)', () => {
    for (const h of HERRAMIENTAS) expect(h.input_schema.additionalProperties).toBe(false)
  })
})

describe('valen-agente: ciclo con Claude', () => {
  it('usa la herramienta, devuelve el resultado y manda el texto final', async () => {
    const pedidos: unknown[][] = []
    const respuestas: RespuestaClaude[] = [
      { stop_reason: 'tool_use', usage: { input_tokens: 100, output_tokens: 20 }, content: [
        { type: 'thinking', thinking: '', signature: 's' },
        { type: 'tool_use', id: 't1', name: 'registrar_calificacion', input: { forma_pago: 'cuotas', dni: '30123456' } },
      ] },
      { stop_reason: 'end_turn', usage: { input_tokens: 150, output_tokens: 30, cache_read_input_tokens: 80 }, content: [
        { type: 'text', text: '¡Listo, **Juli**! Tu DNI pasó la primera revisión.' },
      ] },
    ]
    const llamadas: string[] = []
    const r = await ejecutarAgente([{ role: 'user', content: 'mi dni 30123456' }], {
      crear: async (m) => { pedidos.push(JSON.parse(JSON.stringify(m))); return respuestas.shift()! },
      herramienta: async (nombre) => { llamadas.push(nombre); return '{"ok":true,"precalificacion":"apto"}' },
    })
    expect(llamadas).toEqual(['registrar_calificacion'])
    expect(r.texto).toBe('¡Listo, Juli! Tu DNI pasó la primera revisión.')
    expect(r.usage).toEqual({ input_tokens: 250, output_tokens: 50, cache_read_input_tokens: 80 })
    // Segunda vuelta: el turno de Claude entero (con thinking) y los resultados en un solo mensaje.
    const segunda = pedidos[1] as { role: string; content: { type: string }[] }[]
    expect(segunda[1].content.map((b) => b.type)).toEqual(['thinking', 'tool_use'])
    expect(segunda[2]).toEqual({ role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: '{"ok":true,"precalificacion":"apto"}' }] })
  })
  it('un error de la herramienta vuelve como is_error y la charla sigue', async () => {
    const respuestas: RespuestaClaude[] = [
      { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name: 'derivar_asesor', input: { motivo: 'x' } }] },
      { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Ya le aviso a un asesor.' }] },
    ]
    let enviado: unknown
    const r = await ejecutarAgente([{ role: 'user', content: 'quiero hablar con alguien' }], {
      crear: async (m) => { enviado = m; return respuestas.shift()! },
      herramienta: async () => { throw new Error('caído') },
    })
    expect(r.texto).toBe('Ya le aviso a un asesor.')
    expect(JSON.stringify(enviado)).toContain('"is_error":true')
  })
  it('si Claude se niega, no hay texto (lo agarra una persona)', async () => {
    const r = await ejecutarAgente([{ role: 'user', content: 'x' }], {
      crear: async () => ({ stop_reason: 'refusal', content: [] }),
      herramienta: async () => '',
    })
    expect(r.texto).toBeNull()
  })
  it('corta después de unas vueltas aunque siga pidiendo herramientas', async () => {
    let n = 0
    const r = await ejecutarAgente([{ role: 'user', content: 'x' }], {
      crear: async () => ({ stop_reason: 'tool_use', content: [{ type: 'text', text: 'Dame un segundo.' }, { type: 'tool_use', id: `t${++n}`, name: 'dar_baja', input: {} }] }),
      herramienta: async () => '{"ok":true}',
    })
    expect(r.vueltas).toBe(5)
    expect(r.texto).toContain('Dame un segundo.')
  })
  it('limpia Markdown y recorta', () => {
    expect(limpiarTexto('## Hola\n- Wave\n- XR\n\n\n\n**dale**')).toBe('Hola\nWave\nXR\n\ndale')
    expect(limpiarTexto('[asesor] hola')).toBe('hola')
    expect(limpiarTexto('Una frase. '.repeat(200)).length).toBeLessThanOrEqual(1000)
  })
})

describe('valen-agente: prompt', () => {
  it('elige la etapa según el lead', () => {
    expect(modoDelLead(null)).toBe('calificacion')
    expect(modoDelLead({ forma_pago: 'tarjeta' })).toBe('seguimiento')
    expect(modoDelLead({ forma_pago: 'cuotas' })).toBe('calificacion')
    expect(modoDelLead({ forma_pago: 'cuotas', dni: '30123456' })).toBe('seguimiento')
    expect(modoDelLead({ forma_pago: 'cuotas', dni: '30123456', estado_dni: 'rechazado' })).toBe('rechazado')
    expect(modoDelLead({ bcra_resultado: 'no_apto' })).toBe('rechazado')
  })
  it('lo que sabe del cliente, sin mostrar el DNI', () => {
    const t = resumenLead({ nombre: 'Juli', forma_pago: 'anticipo_cuotas', dni: '30123456', estado_dni: 'pendiente', modelo_interes: 'Wave' })
    expect(t).toContain('Nombre: Juli')
    expect(t).toContain('anticipo + cuotas')
    expect(t).not.toContain('30123456')
    expect(resumenLead({ nombre: 'Sin nombre (whatsapp)' })).toBe('Todavía no hay datos guardados de este cliente.')
  })
  it('fecha de Córdoba y canal', () => {
    expect(fechaAR(ahora)).toBe('sábado 19/12/2026, 15:00 hs')
    const ig = promptConversacion({ modo: 'calificacion', canal: 'instagram', ahora, stock: 'Honda: Wave S', lead: null })
    expect(ig).toContain('CANAL: Instagram')
    expect(ig).toContain('Honda: Wave S')
    expect(promptConversacion({ modo: 'seguimiento', canal: 'whatsapp', ahora, stock: null, lead: null })).toContain('nunca se lo pidas')
  })
  it('la parte fija no cambia entre pedidos (se cachea)', () => {
    expect(PROMPT_BASE).not.toMatch(/\{\{|\d{2}\/\d{2}\/\d{4}/)
  })
})

describe('valen-agente: copias', () => {
  const sinComentarios = (f: string) => readFileSync(f, 'utf8').split('\n').filter((l) => !l.startsWith('//')).join('\n')
  it('stock.ts igual al de sendpulse-eventos y sendpulse.ts igual al de aviso-vendedor', () => {
    expect(sinComentarios('supabase/functions/valen-agente/stock.ts')).toBe(sinComentarios('supabase/functions/sendpulse-eventos/stock.ts'))
    expect(readFileSync('supabase/functions/valen-agente/sendpulse.ts', 'utf8')).toBe(readFileSync('supabase/functions/aviso-vendedor/sendpulse.ts', 'utf8'))
  })
})
