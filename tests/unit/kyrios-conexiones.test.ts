import { describe, it, expect, vi } from 'vitest'
import {
  limpiarError, cambiarCodigoMeta, leerActivosMeta, validarEleccionMeta, armarCampana, completarTexto,
  tokenSendPulse, botsSendPulse, validarBots, urlEntrada, ErrorConexion,
} from '../../supabase/functions/kyrios-conectar/logica.ts'
import { leerLead, cambiosLeadExistente, leadNuevo, claveValida, aplanar } from '../../supabase/functions/kyrios-entrada/logica.ts'

const cfg = { appId: '123', appSecret: 'secreto', version: 'v23.0' }
const resp = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status })

describe('kyrios-conectar: Meta', () => {
  it('cambia el código por el token y no deja el secreto en los errores', async () => {
    const f = vi.fn(async (url: string) => {
      expect(url).toContain('/v23.0/oauth/access_token')
      expect(url).toContain('redirect_uri=https%3A%2F%2Fapp.kyrios.com%2Fconectar%2Fmeta')
      return resp({ access_token: 'EAAtokenlargo', token_type: 'bearer' })
    })
    const r = await cambiarCodigoMeta(f as any, cfg, 'AQB' + 'x'.repeat(40), 'https://app.kyrios.com/conectar/meta')
    expect(r).toEqual({ token: 'EAAtokenlargo', expira: null })

    const malo = vi.fn(async () => resp({ error: { message: 'Invalid code access_token=EAAabcdefghijklmnopqrstuvwxyz' } }, 400))
    await expect(cambiarCodigoMeta(malo as any, cfg, 'AQB' + 'x'.repeat(40), 'https://x/conectar/meta')).rejects.toThrow(/access_token=\*\*\*/)
    await expect(cambiarCodigoMeta(f as any, cfg, 'corto', 'https://x/conectar/meta')).rejects.toBeInstanceOf(ErrorConexion)
  })

  it('lee cuentas publicitarias, páginas e Instagram, y solo deja elegir de esa lista', async () => {
    const f = vi.fn(async (url: string) => {
      if (url.includes('/me/adaccounts')) return resp({ data: [{ id: 'act_1', name: 'Autos del Sur', currency: 'ARS', account_status: 1 }, { id: 'act_2', name: 'Vieja', account_status: 2 }] })
      if (url.includes('/me/accounts')) return resp({ data: [{ id: 'p1', name: 'Autos del Sur', instagram_business_account: { id: 'ig1', username: 'autosdelsur' } }, { id: 'p2', name: 'Otra' }] })
      return resp({ id: 'u1', name: 'Laura' })
    })
    const activos = await leerActivosMeta(f as any, cfg, 'tok')
    expect(activos.cuentas_publicitarias).toEqual([
      { id: 'act_1', nombre: 'Autos del Sur', moneda: 'ARS', activa: true },
      { id: 'act_2', nombre: 'Vieja', moneda: 'ARS', activa: false },
    ])
    expect(activos.paginas[0].instagram).toEqual({ id: 'ig1', usuario: 'autosdelsur' })
    expect(validarEleccionMeta(activos, { cuenta_publicitaria: 'act_1', pagina: 'p1', instagram: 'ig1' }))
      .toEqual({ cuenta_publicitaria: 'act_1', pagina: 'p1', instagram: 'ig1' })
    expect(() => validarEleccionMeta(activos, { cuenta_publicitaria: 'act_9', pagina: 'p1' })).toThrow(/cuenta publicitaria/)
    expect(() => validarEleccionMeta(activos, { cuenta_publicitaria: 'act_1', pagina: 'p2', instagram: 'ig1' })).toThrow(/Instagram/)
  })

  it('arma la campaña de plantilla pausada, con la ciudad y el presupuesto en centavos', () => {
    const plantilla = { objetivo: 'OUTCOME_ENGAGEMENT', destino: 'WHATSAPP', presupuesto_diario_sugerido: 10000, edad_min: 21, edad_max: 60, radio_km: 40,
      texto: 'Tu {{rubro_singular}} 0km en {{ciudad}}', titulo: 'Financiá tu {{rubro_singular}}' }
    const cuenta = { nombre: 'Autos del Sur', rubro: 'autos', ciudad: 'Río Cuarto' }
    const a = armarCampana(plantilla, cuenta, { cuenta_publicitaria: 'act_1', pagina: 'p1' }, { ciudadKey: '1234', fecha: new Date('2026-12-07T12:00:00Z') })
    expect(a.campana).toMatchObject({ status: 'PAUSED', objective: 'OUTCOME_ENGAGEMENT', name: 'Kyrios · Mensajes a WhatsApp · 2026-12-07' })
    expect(a.conjunto).toMatchObject({ status: 'PAUSED', daily_budget: 1000000, destination_type: 'WHATSAPP', optimization_goal: 'CONVERSATIONS', promoted_object: { page_id: 'p1' } })
    expect(a.conjunto.targeting.geo_locations).toEqual({ cities: [{ key: '1234', radius: 40, distance_unit: 'kilometer' }] })
    expect(a.texto).toBe('Tu auto 0km en Río Cuarto')
    expect(() => armarCampana(plantilla, cuenta, { cuenta_publicitaria: 'act_1', pagina: 'p1' }, { presupuestoDiario: 50 })).toThrow(/presupuesto/)
    // Sin ciudad encontrada: todo el país.
    expect(armarCampana(plantilla, cuenta, { cuenta_publicitaria: 'act_1', pagina: 'p1' }).conjunto.targeting.geo_locations).toEqual({ countries: ['AR'] })
    expect(completarTexto('{{rubro_singular}}', { nombre: 'X', rubro: 'motos_y_autos', ciudad: null })).toBe('moto o auto')
  })

  it('limpia tokens y números largos de los mensajes', () => {
    expect(limpiarError('falló EAAB1234567890abcdefghijk para 5493511234567')).toBe('falló *** para ***')
  })
})

describe('kyrios-conectar: SendPulse', () => {
  it('valida las credenciales y lista los bots de todos los canales', async () => {
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/oauth/access_token')) {
        const b = JSON.parse(String(init?.body))
        return b.client_secret === 'bueno1234567' ? resp({ access_token: 't' }) : resp({ error: 'invalid_client' }, 401)
      }
      if (url.endsWith('/whatsapp/bots')) return resp({ success: true, data: [{ id: 'w1', channel_data: { name: 'Autos del Sur WA' }, status: 3 }] })
      if (url.endsWith('/instagram/bots')) return resp({ data: [{ id: 'i1', channel_data: { name: 'autosdelsur' }, status: 3 }] })
      return resp({}, 404)
    })
    expect(await tokenSendPulse(f as any, 'https://api.sendpulse.com', 'idbueno12345', 'bueno1234567')).toBe('t')
    await expect(tokenSendPulse(f as any, 'https://api.sendpulse.com', 'idbueno12345', 'malo12345678')).rejects.toThrow(/no aceptó/)
    await expect(tokenSendPulse(f as any, 'https://api.sendpulse.com', 'x', 'y')).rejects.toThrow(/Configuración/)
    const bots = await botsSendPulse(f as any, 'https://api.sendpulse.com', 't')
    expect(bots).toEqual([
      { id: 'w1', nombre: 'Autos del Sur WA', canal: 'whatsapp', activo: true },
      { id: 'i1', nombre: 'autosdelsur', canal: 'instagram', activo: true },
    ])
    expect(validarBots(bots, ['w1', 'w1'])).toEqual(['w1'])
    expect(() => validarBots(bots, ['w1', 'ajeno'])).toThrow(/no es de esta cuenta/)
    expect(() => validarBots(bots, [])).toThrow(/al menos un bot/)
  })

  it('arma la URL de entrada', () => {
    expect(urlEntrada('https://abc.supabase.co/', 'f'.repeat(64))).toBe(`https://abc.supabase.co/functions/v1/kyrios-entrada?k=${'f'.repeat(64)}`)
  })
})

describe('kyrios-entrada', () => {
  const ahora = new Date('2026-12-07T15:30:00Z')

  it('lee el lead del flujo de SendPulse, con variables anidadas y placeholders vacíos', () => {
    const r = leerLead({
      contact: { id: 'c-77', name: 'Juan Pérez', phone: '+54 9 358 444-1234', variables: { modelo: 'Cronos', forma_pago: 'Contado', email: '{{email}}' } },
      bot: { id: 'bot-1' },
    }, ahora)
    expect(r).toEqual({ ok: true, lead: {
      nombre: 'Juan Pérez', telefono: '+54 9 358 444-1234', email: undefined, modelo_interes: 'Cronos', forma_pago: 'contado',
      origen: 'whatsapp', contact_id: 'c-77', bot_id: 'bot-1', nota: '[2026-12-07 15:30] Nuevo contacto vía WhatsApp',
    } })
  })

  it('rechaza lo que no sirve y reconoce el canal y la campaña', () => {
    expect(leerLead({ nombre: 'Sin datos' })).toEqual({ ok: false, error: 'Se necesita al menos un teléfono o un email' })
    expect(leerLead({ telefono: '12' })).toEqual({ ok: false, error: 'El teléfono no es válido' })
    const r = leerLead({ name: 'Ana', email: 'ana@x.com', canal: 'ig', campaign_name: 'Cronos dic', message: 'precio?' }, ahora)
    expect(r.ok && r.lead.origen).toBe('instagram')
    expect(r.ok && r.lead.nota).toBe('[2026-12-07 15:30] Campaña Instagram: Cronos dic — precio?')
  })

  it('actualiza sin pisar con vacíos y crea en la cuenta que corresponde', () => {
    const r = leerLead({ telefono: '3584441234', modelo: 'Cronos' }, ahora)
    if (!r.ok) throw new Error('debería leer')
    expect(cambiosLeadExistente(r.lead, 'nota vieja')).toEqual({ notas: 'nota vieja\n[2026-12-07 15:30] Nuevo contacto vía WhatsApp', modelo_interes: 'Cronos' })
    expect(leadNuevo(r.lead, 'cuenta-1')).toMatchObject({ cuenta_id: 'cuenta-1', nombre: 'Sin nombre', estado: 'nuevo', origen: 'whatsapp' })
  })

  it('solo acepta claves largas en hexadecimal', () => {
    expect(claveValida('a'.repeat(64))).toBe(true)
    expect(claveValida('corta')).toBe(false)
    expect(claveValida("'; drop table--" + 'a'.repeat(40))).toBe(false)
    expect(claveValida(null)).toBe(false)
    expect(aplanar({ bot: { id: 9 } }).bot_id).toBe(9)
  })
})
