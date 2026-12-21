// Lógica del agente Valen en código: qué mensajes contesta, cómo arma el historial para Claude, las herramientas
// y el ciclo de llamadas. Sin dependencias de Deno ni del SDK (los tipos de abajo son la forma de la API de
// mensajes), así se prueba con Vitest inyectando un Claude falso.

// ---------- Configuración (crm_config) ----------

export type Modo = 'apagado' | 'prueba' | 'activo'
export type Canal = 'whatsapp' | 'instagram'

export type Config = {
  modo: Modo
  // Modo prueba: solo contesta a estos teléfonos (últimos 10 dígitos) o contact_id de SendPulse.
  probadores: string[]
  canales: Canal[]
  // Si una persona del local escribió en el chat hace menos de esto, Valen no contesta.
  pausaHumanoMin: number
  // Espera antes de contestar, por si el cliente manda varios mensajes seguidos.
  esperaMs: number
}

const soloDigitos = (s: string) => s.replace(/\D/g, '')
export const claveTelefono = (s: string) => soloDigitos(s).slice(-10)

export function leerConfig(filas: { clave: string; valor: unknown }[]): Config {
  const v = Object.fromEntries(filas.map((f) => [f.clave, String(f.valor ?? '').trim()]))
  const modo = (['apagado', 'prueba', 'activo'] as const).find((m) => m === v.valen_codigo_modo) ?? 'apagado'
  const probadores = (v.valen_codigo_probadores ?? '').split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)
    .map((x) => (/^[\d+()\-.\s]+$/.test(x) ? claveTelefono(x) : x))
  const canales = (v.valen_codigo_canales || 'whatsapp,instagram').split(/[,;\s]+/)
    .filter((c): c is Canal => c === 'whatsapp' || c === 'instagram')
  const num = (x: string | undefined, porDefecto: number) => (x !== undefined && x !== '' && Number.isFinite(Number(x)) ? Number(x) : porDefecto)
  return {
    modo,
    probadores,
    canales,
    pausaHumanoMin: num(v.valen_codigo_pausa_humano_min, 60),
    esperaMs: num(v.valen_codigo_espera_seg, 8) * 1000,
  }
}

export function atiendeContacto(cfg: Config, canal: string | null, contactId: string, telefono: string | null): boolean {
  if (cfg.modo === 'apagado') return false
  if (canal !== 'whatsapp' && canal !== 'instagram') return false
  if (!cfg.canales.includes(canal)) return false
  if (cfg.modo === 'activo') return true
  const tel = telefono ? claveTelefono(telefono) : ''
  return cfg.probadores.some((p) => p === contactId || (tel.length >= 8 && p === tel))
}

// ---------- Historial ----------

export type EventoChat = {
  id: number
  created_at: string
  tipo: string // mensaje_entrante | mensaje_saliente
  autor: string | null // cliente | agente | humano
  texto: string | null
}

export type Decision = { responder: true } | { responder: false; motivo: string }

// Se contesta solo si el mensaje que disparó es el último del cliente y nadie le respondió después.
// `eventos` viene del más nuevo al más viejo.
export function decidir(eventos: EventoChat[], eventoId: number, cfg: Config, ahora: Date, yaRespondido: boolean): Decision {
  if (yaRespondido) return { responder: false, motivo: 'ya respondido' }
  const ultimo = eventos[0]
  if (!ultimo) return { responder: false, motivo: 'sin mensajes' }
  if (ultimo.tipo !== 'mensaje_entrante') return { responder: false, motivo: 'ya le contestaron' }
  if (ultimo.id !== eventoId) return { responder: false, motivo: 'llegó un mensaje más nuevo' }
  const humano = eventos.find((e) => e.tipo === 'mensaje_saliente' && e.autor === 'humano')
  if (humano && ahora.getTime() - Date.parse(humano.created_at) < cfg.pausaHumanoMin * 60_000) {
    return { responder: false, motivo: 'un asesor está atendiendo el chat' }
  }
  return { responder: true }
}

export type MensajeParam = { role: 'user' | 'assistant'; content: string | BloqueContenido[] }
export type BloqueContenido = Record<string, unknown> & { type: string }

export const MAX_MENSAJES_HISTORIAL = 40
export const DIAS_HISTORIAL = 14

// Eventos (del más nuevo al más viejo) -> mensajes para Claude: en orden, alternando cliente / Valen, empezando
// por el cliente. Los mensajes seguidos del mismo lado se juntan en uno.
export function historialParaClaude(eventos: EventoChat[], ahora: Date): MensajeParam[] {
  const desde = ahora.getTime() - DIAS_HISTORIAL * 86_400_000
  const utiles = eventos
    .filter((e) => (e.tipo === 'mensaje_entrante' || e.tipo === 'mensaje_saliente') && (e.texto ?? '').trim())
    .filter((e) => Date.parse(e.created_at) >= desde)
    .slice(0, MAX_MENSAJES_HISTORIAL)
    .reverse()
  const mensajes: { role: 'user' | 'assistant'; partes: string[] }[] = []
  for (const e of utiles) {
    const role = e.tipo === 'mensaje_entrante' ? 'user' : 'assistant'
    const texto = (e.autor === 'humano' ? '[asesor] ' : '') + e.texto!.trim()
    const previo = mensajes[mensajes.length - 1]
    if (previo && previo.role === role) previo.partes.push(texto)
    else mensajes.push({ role, partes: [texto] })
  }
  while (mensajes.length && mensajes[0].role !== 'user') mensajes.shift()
  return mensajes.map((m) => ({ role: m.role, content: m.partes.join('\n') }))
}

// ---------- Herramientas ----------

export const HERRAMIENTAS = [
  {
    name: 'registrar_calificacion',
    description: 'Guarda en el CRM cómo va a pagar el cliente y sus datos. Llamala apenas tengas el dato de salida: el modelo (contado o tarjeta) o el DNI (cuotas). Si registrás un DNI, devuelve el resultado de la precalificación.',
    input_schema: {
      type: 'object',
      properties: {
        forma_pago: { type: 'string', enum: ['contado', 'tarjeta', 'anticipo_tarjeta', 'cuotas', 'anticipo_cuotas'], description: 'anticipo_tarjeta = anticipo en efectivo + el resto con tarjeta.' },
        nombre: { type: 'string', description: 'Nombre que escribió el cliente. Vacío si no lo dijo.' },
        modelo: { type: 'string', description: 'Moto que le interesa, como la nombró.' },
        dni: { type: 'string', description: 'Solo números, 7 u 8 dígitos.' },
        relacion: { type: 'string', enum: ['titular', 'familiar'], description: 'De quién es el DNI.' },
        anticipo: { type: 'string', description: 'Lo que dijo que tiene de anticipo.' },
        telefono: { type: 'string', description: 'WhatsApp con característica (solo si lo dio por Instagram).' },
      },
      required: ['forma_pago'],
      additionalProperties: false,
    },
  },
  {
    name: 'derivar_asesor',
    description: 'Avisa a un asesor que tiene que escribirle a este cliente ya (pidió hablar con una persona, quiere comprar, está molesto o pregunta algo que no podés responder).',
    input_schema: {
      type: 'object',
      properties: { motivo: { type: 'string', description: 'Qué quiere el cliente, en una línea.' } },
      required: ['motivo'],
      additionalProperties: false,
    },
  },
  {
    name: 'agendar_visita',
    description: 'Agenda la visita del cliente al local cuando aceptó un día y una hora.',
    input_schema: {
      type: 'object',
      properties: {
        cuando: { type: 'string', description: 'Día y hora acordados, con el nombre del día, la fecha y la hora. Ej: "sábado 21/12 a las 10:30".' },
        detalle: { type: 'string', description: 'Qué moto quiere ver y cualquier dato útil para el asesor.' },
      },
      required: ['cuando'],
      additionalProperties: false,
    },
  },
  {
    name: 'dar_baja',
    description: 'Marca que el cliente no está interesado o pidió que no le escriban más.',
    input_schema: {
      type: 'object',
      properties: { motivo: { type: 'string' } },
      required: [],
      additionalProperties: false,
    },
  },
]

export type Contexto = { contactId: string; canal: Canal; telefono: string | null; nombrePerfil: string | null }

const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)

// Cada herramienta se traduce al mismo pedido que hoy hace el flujo de SendPulse a sendpulse-whatsapp-webhook:
// así se reusa todo lo que ya existe (precalificación BCRA, notas, prioridad, visita, aviso al vendedor).
export function pedidoWebhook(nombre: string, input: Record<string, unknown>, ctx: Contexto): Record<string, unknown> | null {
  const base = {
    contact_id: ctx.contactId,
    origen: ctx.canal,
    telefono: texto(input.telefono) ?? ctx.telefono ?? undefined,
    nombre: texto(input.nombre),
    full_name: ctx.nombrePerfil ?? undefined,
    detalle_canal: 'Valen (código)',
  }
  if (nombre === 'registrar_calificacion') {
    const forma = String(input.forma_pago ?? '')
    const dni = texto(input.dni) ? soloDigitos(String(input.dni)) : undefined
    const comun = { ...base, modelo: texto(input.modelo), anticipo: texto(input.anticipo), dni, relacion: texto(input.relacion) }
    // Anticipo + tarjeta no necesita aprobación: el CRM lo trata como tarjeta (igual que el flujo de SendPulse).
    if (forma === 'contado' || forma === 'tarjeta' || forma === 'anticipo_tarjeta') {
      return { ...comun, accion: 'contado', forma_pago: forma === 'contado' ? 'contado' : 'tarjeta' }
    }
    if (forma === 'cuotas' || forma === 'anticipo_cuotas') {
      return { ...comun, accion: 'financia', forma_pago: forma === 'cuotas' ? 'cuotas' : 'anticipo' }
    }
    return null
  }
  if (nombre === 'derivar_asesor') return { ...base, accion: 'derivar', motivo: texto(input.motivo) }
  if (nombre === 'agendar_visita') {
    const resumen = [texto(input.cuando), texto(input.detalle)].filter(Boolean).join(' — ')
    return { ...base, accion: 'visita', visita: resumen }
  }
  if (nombre === 'dar_baja') return { ...base, accion: 'baja', motivo: texto(input.motivo) }
  return null
}

// Lo que vuelve del webhook, recortado a lo que le sirve a Claude (sin ids internos).
export function resultadoParaClaude(status: number, cuerpo: Record<string, unknown> | null): string {
  if (status >= 400 || !cuerpo) return JSON.stringify({ ok: false, error: 'No se pudo guardar. Seguí la charla normalmente; el asesor lo revisa.' })
  const util: Record<string, unknown> = { ok: true }
  for (const k of ['precalificacion', 'pedir_otro_dni', 'intentos_restantes', 'mensaje_bot', 'alerta_dni', 'fecha_visita']) {
    if (cuerpo[k] !== undefined && cuerpo[k] !== '') util[k] = cuerpo[k]
  }
  return JSON.stringify(util)
}

// ---------- Ciclo con Claude ----------

export type RespuestaClaude = {
  content: BloqueContenido[]
  stop_reason: string | null
  usage?: Record<string, unknown>
}

export type Dependencias = {
  crear: (mensajes: MensajeParam[]) => Promise<RespuestaClaude>
  herramienta: (nombre: string, input: Record<string, unknown>) => Promise<string>
}

export type Resultado = {
  texto: string | null
  herramientas: { nombre: string; input: Record<string, unknown>; resultado: string }[]
  stop_reason: string | null
  vueltas: number
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number }
}

export const MAX_VUELTAS = 5

function textosDe(content: BloqueContenido[]): string {
  return content.filter((b) => b.type === 'text').map((b) => String(b.text ?? '')).join('\n').trim()
}

export async function ejecutarAgente(historial: MensajeParam[], deps: Dependencias): Promise<Resultado> {
  const mensajes = [...historial]
  const herramientas: Resultado['herramientas'] = []
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0 }
  let textoPrevio = ''
  let ultima: RespuestaClaude | null = null
  let vueltas = 0

  while (vueltas < MAX_VUELTAS) {
    vueltas++
    const r = await deps.crear(mensajes)
    ultima = r
    for (const k of Object.keys(usage) as (keyof typeof usage)[]) usage[k] += Number(r.usage?.[k] ?? 0) || 0
    if (r.stop_reason !== 'tool_use') break

    // Se devuelve el contenido entero (también los bloques de thinking): la API lo exige así.
    mensajes.push({ role: 'assistant', content: r.content })
    textoPrevio = [textoPrevio, textosDe(r.content)].filter(Boolean).join('\n')
    const usos = r.content.filter((b) => b.type === 'tool_use')
    // Todos los resultados en un solo mensaje, en el mismo orden.
    const resultados = await Promise.all(usos.map(async (u) => {
      const input = (u.input && typeof u.input === 'object' ? u.input : {}) as Record<string, unknown>
      let res: string
      let error = false
      try { res = await deps.herramienta(String(u.name), input) } catch (e) {
        res = JSON.stringify({ ok: false, error: e instanceof Error ? e.message : String(e) })
        error = true
      }
      herramientas.push({ nombre: String(u.name), input, resultado: res })
      return { type: 'tool_result', tool_use_id: u.id, content: res, ...(error ? { is_error: true } : {}) }
    }))
    mensajes.push({ role: 'user', content: resultados })
  }

  const final = ultima && ultima.stop_reason !== 'refusal' && ultima.stop_reason !== 'tool_use' ? textosDe(ultima.content) : ''
  return {
    texto: limpiarTexto(final || textoPrevio) || null,
    herramientas,
    stop_reason: ultima?.stop_reason ?? null,
    vueltas,
    usage,
  }
}

export const LARGO_MAXIMO = 1000

// El chat no muestra Markdown: se sacan negritas, títulos y viñetas por si se le escapan.
export function limpiarTexto(t: string): string {
  let s = (t ?? '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-•*]\s+/gm, '')
    .replace(/^\[asesor\]\s*/i, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  if (s.length > LARGO_MAXIMO) {
    const corte = s.lastIndexOf('.', LARGO_MAXIMO)
    s = s.slice(0, corte > LARGO_MAXIMO / 2 ? corte + 1 : LARGO_MAXIMO).trim()
  }
  return s
}
