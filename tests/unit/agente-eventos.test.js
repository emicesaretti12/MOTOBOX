import { describe, it, expect } from 'vitest'
import { normalizar, eventosDelBody, textoDe, anuncioDe, leadDesdeEvento, pareceConsulta, esRespuestaAPublicacion } from '../../supabase/functions/sendpulse-eventos/eventos.ts'

describe('eventos del webhook de SendPulse', () => {
  it('mensaje entrante de WhatsApp', () => {
    const e = normalizar({
      service: 'whatsapp', title: 'incoming_message',
      contact: { id: 'c1', name: 'Diego', phone: '5493511234567' },
      info: { message: { channel_data: { message: { type: 'text', text: { body: 'Hola, precio de la Wave?' } } } } },
    })
    expect(e).toEqual({ canal: 'whatsapp', tipo: 'mensaje_entrante', autor: 'cliente', contact_id: 'c1', telefono: '5493511234567', nombre: 'Diego', texto: 'Hola, precio de la Wave?', anuncio_id: null, anuncio_titulo: null, ctwa_clid: null })
  })

  it('mensaje saliente del bot en Instagram', () => {
    const e = normalizar({ service: 'instagram', title: 'outgoing_message', contact: { id: 'c2', username: 'juan_ok' }, info: { message: { text: '¡Hola! Soy Valen' } } })
    expect(e).toMatchObject({ canal: 'instagram', tipo: 'mensaje_saliente', autor: 'agente', nombre: 'juan_ok', texto: '¡Hola! Soy Valen' })
  })

  it('mensaje saliente escrito por una persona', () => {
    const e = normalizar({ service: 'whatsapp', title: 'outgoing_message', contact: { id: 'c3' }, info: { message: { text: 'te habla Mauricio' }, operator: 'u-123' } })
    expect(e.autor).toBe('humano')
  })

  it('audio sin texto', () => {
    const e = normalizar({ service: 'whatsapp', title: 'incoming_message', contact: { id: 'c4' }, info: { message: { channel_data: { message: { type: 'audio', audio: { id: 'x' } } } } } })
    expect(e.texto).toBe('[Audio]')
  })

  it('acepta un evento suelto o una lista', () => {
    expect(eventosDelBody([{ title: 'a' }, null, { title: 'b' }])).toHaveLength(2)
    expect(eventosDelBody({ title: 'a' })).toHaveLength(1)
    expect(eventosDelBody('x')).toHaveLength(0)
  })

  it('no toma el nombre del contacto como texto del mensaje', () => {
    expect(textoDe({ contact: { name: 'Ana' }, message: { text: 'Hola' } })).toBe('Hola')
  })

  it('toma el anuncio de un clic a WhatsApp', () => {
    const e = normalizar({
      service: 'whatsapp', title: 'incoming_message', contact: { id: 'c5' },
      info: { message: { channel_data: { message: { type: 'text', text: { body: 'Hola' }, referral: { source_id: '120248835387240772', source_type: 'ad', headline: 'Honda Wave S', ctwa_clid: 'ARAx' } } } } },
    })
    expect(e).toMatchObject({ anuncio_id: '120248835387240772', anuncio_titulo: 'Honda Wave S', ctwa_clid: 'ARAx' })
  })

  it('toma el anuncio de Instagram Direct y deja vacío cuando referral es null', () => {
    expect(anuncioDe({ message: { referral: { ad_id: '1202481875985', source: 'ADS' } } }).anuncio_id).toBe('1202481875985')
    expect(anuncioDe({ message: { referral: null } })).toEqual({ anuncio_id: null, anuncio_titulo: null, ctwa_clid: null })
  })

  it('un post orgánico no es un anuncio', () => {
    expect(anuncioDe({ referral: { source_id: '99', source_type: 'post' } }).anuncio_id).toBe(null)
  })
})

describe('lead apenas escribe', () => {
  const base = { canal: 'whatsapp', tipo: 'mensaje_entrante', autor: 'cliente', contact_id: 'c1', telefono: '5493511234567', nombre: 'Juan', texto: 'Hola, precio de la wave?', anuncio_id: null, anuncio_titulo: 'Motos 110', ctwa_clid: null }
  it('arma el lead con lo que hay', () => {
    expect(leadDesdeEvento(base)).toEqual({
      nombre: 'Juan', telefono: '5493511234567', origen: 'whatsapp', estado: 'nuevo', prioridad: 'alta', sendpulse_contact_id: 'c1',
      notas: 'Escribió por WhatsApp (anuncio: Motos 110): "Hola, precio de la wave?"',
    })
  })
  it('instagram sin nombre ni teléfono', () => {
    const l = leadDesdeEvento({ ...base, canal: 'instagram', nombre: null, telefono: null, anuncio_titulo: null, texto: 'Q precio la crono?' })
    expect(l.nombre).toBe('Sin nombre (instagram)')
    expect(l.telefono).toBe(null)
    expect(l.notas).toBe('Escribió por Instagram: "Q precio la crono?"')
  })
  it('no carga lo que no es una consulta', () => {
    const t = (texto) => pareceConsulta({ ...base, anuncio_id: null, ctwa_clid: null, texto })
    for (const x of [null, '', '🛴', '👏🏻👏🏻', '[Imagen]', '[Video]', '@juan @pedro', 'Hola', 'Buenas tardes!', 'Gracias',
      'Quiero comprar las entradas para el campeonato del 29', 'Es la captura de mi historia compartida de tu sorteo']) expect(t(x)).toBe(false)
    expect(pareceConsulta({ ...base, texto: 'Hola', anuncio_id: '120249215132220772' })).toBe(true)
    for (const x of ['Que precio tiene por favor', 'Quiero sacar una moto solo con mi DNI', 'Hola info de la Keller crono', 'Hola busco una keller 110', 'Una 110']) expect(t(x)).toBe(true)
  })
  it('respuesta a una historia o al reel del sorteo solo cuenta si pregunta por una moto', () => {
    expect(esRespuestaAPublicacion({ info: { message: { channel_data: { attachments: [{ type: 'story_mention' }] } } } })).toBe(true)
    expect(esRespuestaAPublicacion({ info: { message: { channel_data: { media: { id: '179' } } } } })).toBe(true)
    expect(esRespuestaAPublicacion({ info: { message: { channel_data: { media: null, message: { text: 'hola' } } } } })).toBe(false)
    expect(pareceConsulta({ ...base, texto: 'Que lindo!' }, true)).toBe(false)
    expect(pareceConsulta({ ...base, texto: 'Cuánto sale la crono?' }, true)).toBe(true)
  })
  it('no crea nada con mensajes salientes o sin contacto', () => {
    expect(leadDesdeEvento({ ...base, tipo: 'mensaje_saliente' })).toBe(null)
    expect(leadDesdeEvento({ ...base, contact_id: null })).toBe(null)
    expect(leadDesdeEvento({ ...base, canal: null })).toBe(null)
  })
})
