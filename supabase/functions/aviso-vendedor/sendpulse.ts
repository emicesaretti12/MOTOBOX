// Cliente mínimo de la API de chatbots de SendPulse (WhatsApp e Instagram).
//   Token:          POST {SENDPULSE_API_URL}/oauth/access_token  (client_credentials, dura ~1 h)
//   Ejecutar flujo: POST {SENDPULSE_API_URL}/{canal}/flows/run  { contact_id, flow_id }  (canal: whatsapp | instagram)
// Sin dependencias de Deno para poder testearlo con Vitest.

export interface ConfigSendPulse {
  apiUrl: string
  clientId: string
  clientSecret: string
  timeoutMs?: number
  // Esperas entre intentos: con [500, 1500] se hacen hasta 3 intentos.
  esperasMs?: number[]
}

export type ResultadoAviso =
  | { ok: true; intentos: number }
  | { ok: false; intentos: number; error: string }

export type CanalSendPulse = 'whatsapp' | 'instagram'

export interface ClienteSendPulse {
  ejecutarFlujo(contactId: string, flowId: string, canal?: CanalSendPulse): Promise<ResultadoAviso>
  // Mensaje de texto libre. Meta solo lo permite dentro de las 24 h desde el último mensaje del cliente.
  //   POST {canal}/contacts/send
  //   WhatsApp:  { contact_id, message: { type: 'text', text: { body } } }
  //   Instagram: { contact_id, messages: [{ type: 'text', message: { text } }] }
  // Formato tomado de un cliente de terceros: validarlo en el piloto.
  enviarTexto(contactId: string, texto: string, canal?: CanalSendPulse): Promise<ResultadoAviso>
  // Plantilla aprobada por Meta a un teléfono (crea el contacto si no existe). Se puede mandar fuera de las 24 h.
  //   POST whatsapp/contacts/sendTemplateByPhone  { bot_id, phone, template: { name, language: { code } } }
  // Cada envío lo cobra Meta (mensaje de marketing): se descuenta del saldo de SendPulse.
  enviarPlantillaPorTelefono(botId: string, telefono: string, plantilla: string, idioma: string): Promise<ResultadoAviso>
  // Texto libre a un teléfono (crea el contacto si no existe). Solo llega dentro de las 24 h desde el último mensaje de esa persona.
  //   POST whatsapp/contacts/sendByPhone  { bot_id, phone, message: { type: 'text', text: { body } } }
  enviarTextoPorTelefono(botId: string, telefono: string, texto: string): Promise<ResultadoAviso>
  // Mensaje con botones de respuesta (formato de WhatsApp Cloud: interactive / button). Mismas reglas de 24 h.
  enviarBotonesPorTelefono(botId: string, telefono: string, texto: string, botones: { id: string; titulo: string }[]): Promise<ResultadoAviso>
  guardarVariable(contactId: string, nombre: string, valor: string, canal?: CanalSendPulse): Promise<ResultadoAviso>
  // Pausa las respuestas automáticas (Valen) para ese contacto.
  pausarBot(contactId: string, minutos: number): Promise<ResultadoAviso>
}

interface Dependencias {
  fetch: typeof fetch
  sleep: (ms: number) => Promise<void>
  now: () => number
}

class ErrorSendPulse extends Error {
  constructor(message: string, readonly reintentable: boolean) {
    super(message)
  }
}

// Los errores se guardan y se muestran: nunca con números largos (DNI, teléfonos).
export function sanitizarError(texto: unknown): string {
  return String(texto ?? '')
    .replace(/\d{7,}/g, '***')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
}

function describirRespuesta(status: number, cuerpo: unknown): string {
  let detalle = ''
  if (cuerpo && typeof cuerpo === 'object') {
    const c = cuerpo as Record<string, unknown>
    detalle = String(c.message ?? c.error_description ?? c.error ?? JSON.stringify(c))
  } else if (typeof cuerpo === 'string') {
    detalle = cuerpo
  }
  return `SendPulse respondió HTTP ${status}${detalle ? `: ${detalle}` : ''}`
}

async function leerCuerpo(res: Response): Promise<unknown> {
  const texto = await res.text()
  if (!texto) return null
  try {
    return JSON.parse(texto)
  } catch {
    return texto
  }
}

export function crearClienteSendPulse(cfg: ConfigSendPulse, deps: Partial<Dependencias> = {}): ClienteSendPulse {
  const d: Dependencias = {
    fetch: deps.fetch ?? fetch,
    sleep: deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    now: deps.now ?? (() => Date.now()),
  }
  const base = cfg.apiUrl.replace(/\/+$/, '')
  const timeoutMs = cfg.timeoutMs ?? 20000
  const esperas = cfg.esperasMs ?? [500, 1500]
  let token: { valor: string; vence: number } | null = null

  async function pedir(url: string, init: RequestInit): Promise<Response> {
    const control = new AbortController()
    const reloj = setTimeout(() => control.abort(), timeoutMs)
    try {
      return await d.fetch(url, { ...init, signal: control.signal })
    } catch {
      // Si se cortó por tiempo, SendPulse pudo haber recibido el pedido y mandado el mensaje: reintentar lo
      // duplicaría (pasó el 17/11). Solo se reintenta cuando la conexión falló antes de llegar.
      if (control.signal.aborted) throw new ErrorSendPulse('SendPulse no respondió a tiempo (no se reintenta para no duplicar el mensaje)', false)
      throw new ErrorSendPulse('Sin respuesta de SendPulse (red)', true)
    } finally {
      clearTimeout(reloj)
    }
  }

  async function obtenerToken(): Promise<string> {
    if (token && token.vence > d.now()) return token.valor
    const res = await pedir(`${base}/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ grant_type: 'client_credentials', client_id: cfg.clientId, client_secret: cfg.clientSecret }),
    })
    const cuerpo = await leerCuerpo(res) as Record<string, unknown> | null
    if (!res.ok || !cuerpo || typeof cuerpo.access_token !== 'string') {
      throw new ErrorSendPulse(`No se pudo obtener el token de SendPulse (HTTP ${res.status})`, res.status === 429 || res.status >= 500)
    }
    const segundos = Number(cuerpo.expires_in) || 3600
    token = { valor: cuerpo.access_token, vence: d.now() + Math.max(segundos - 60, 30) * 1000 }
    return token.valor
  }

  function ejecutarFlujo(contactId: string, flowId: string, canal: CanalSendPulse = 'whatsapp'): Promise<ResultadoAviso> {
    const ruta = canal === 'instagram' ? 'instagram' : 'whatsapp'
    return postConReintentos(`${ruta}/flows/run`, { contact_id: contactId, flow_id: flowId })
  }

  function enviarTexto(contactId: string, texto: string, canal: CanalSendPulse = 'whatsapp'): Promise<ResultadoAviso> {
    const body = canal === 'instagram'
      ? { contact_id: contactId, messages: [{ type: 'text', message: { text: texto } }] }
      : { contact_id: contactId, message: { type: 'text', text: { body: texto } } }
    return postConReintentos(`${canal === 'instagram' ? 'instagram' : 'whatsapp'}/contacts/send`, body)
  }

  function enviarPlantillaPorTelefono(botId: string, telefono: string, plantilla: string, idioma: string): Promise<ResultadoAviso> {
    return postConReintentos('whatsapp/contacts/sendTemplateByPhone', {
      bot_id: botId, phone: telefono, template: { name: plantilla, language: { code: idioma } },
    })
  }

  function enviarTextoPorTelefono(botId: string, telefono: string, texto: string): Promise<ResultadoAviso> {
    return postConReintentos('whatsapp/contacts/sendByPhone', { bot_id: botId, phone: telefono, message: { type: 'text', text: { body: texto } } })
  }

  function enviarBotonesPorTelefono(botId: string, telefono: string, texto: string, botones: { id: string; titulo: string }[]): Promise<ResultadoAviso> {
    return postConReintentos('whatsapp/contacts/sendByPhone', {
      bot_id: botId,
      phone: telefono,
      message: {
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: texto },
          action: { buttons: botones.map((b) => ({ type: 'reply', reply: { id: b.id, title: b.titulo.slice(0, 20) } })) },
        },
      },
    })
  }

  function guardarVariable(contactId: string, nombre: string, valor: string, canal: CanalSendPulse = 'whatsapp'): Promise<ResultadoAviso> {
    return postConReintentos(`${canal === 'instagram' ? 'instagram' : 'whatsapp'}/contacts/setVariable`, { contact_id: contactId, variable_name: nombre, variable_value: valor })
  }

  function pausarBot(contactId: string, minutos: number): Promise<ResultadoAviso> {
    return postConReintentos('whatsapp/contacts/setPauseAutomation', { contact_id: contactId, minutes: minutos })
  }

  async function postConReintentos(ruta: string, cuerpoPedido: Record<string, unknown>): Promise<ResultadoAviso> {
    const maxIntentos = esperas.length + 1
    let intento = 0
    let tokenRenovado = false
    let ultimoError = ''

    while (intento < maxIntentos) {
      intento++
      try {
        const valor = await obtenerToken()
        const res = await pedir(`${base}/${ruta}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${valor}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(cuerpoPedido),
        })
        // Token vencido antes de tiempo: se pide uno nuevo una sola vez, sin contar como intento.
        if (res.status === 401 && !tokenRenovado) {
          token = null
          tokenRenovado = true
          intento--
          continue
        }
        const cuerpo = await leerCuerpo(res)
        const exito = res.ok && !(cuerpo && typeof cuerpo === 'object' && (cuerpo as Record<string, unknown>).success === false)
        if (exito) return { ok: true, intentos: intento }

        ultimoError = describirRespuesta(res.status, cuerpo)
        if (!(res.status === 429 || res.status >= 500)) {
          return { ok: false, intentos: intento, error: sanitizarError(ultimoError) }
        }
      } catch (e) {
        ultimoError = e instanceof Error ? e.message : String(e)
        if (e instanceof ErrorSendPulse && !e.reintentable) {
          return { ok: false, intentos: intento, error: sanitizarError(ultimoError) }
        }
      }
      if (intento < maxIntentos) await d.sleep(esperas[intento - 1])
    }
    return { ok: false, intentos: maxIntentos, error: sanitizarError(ultimoError) }
  }

  return { ejecutarFlujo, enviarTexto, enviarPlantillaPorTelefono, enviarTextoPorTelefono, enviarBotonesPorTelefono, guardarVariable, pausarBot }
}
