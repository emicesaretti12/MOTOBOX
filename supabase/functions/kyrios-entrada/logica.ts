// Lógica de kyrios-entrada sin dependencias de Deno (se testea con Vitest).
// Webhook de entrada de leads de cualquier concesionaria: lo llama el flujo de plantilla de SendPulse
// (nodo "Solicitud API") o cualquier formulario. La cuenta sale de la clave de la URL (?k=) o del bot.

export type Origen = 'instagram' | 'facebook' | 'whatsapp' | 'otro'

const ORIGENES: Record<string, Origen> = {
  instagram: 'instagram', ig: 'instagram',
  facebook: 'facebook', fb: 'facebook', messenger: 'facebook',
  whatsapp: 'whatsapp', wa: 'whatsapp',
  web: 'otro', formulario: 'otro', otro: 'otro',
}
const ETIQUETAS: Record<Origen, string> = { instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', otro: 'la web' }
const FORMAS_PAGO: Record<string, string> = {
  contado: 'contado', efectivo: 'contado', transferencia: 'contado',
  tarjeta: 'tarjeta', 'tarjeta de credito': 'tarjeta', 'tarjeta de crédito': 'tarjeta',
  cuotas: 'cuotas', financiado: 'cuotas', financiacion: 'cuotas', 'financiación': 'cuotas', credito: 'cuotas', 'crédito': 'cuotas',
  anticipo: 'anticipo_cuotas', 'anticipo y cuotas': 'anticipo_cuotas', anticipo_cuotas: 'anticipo_cuotas',
}

// SendPulse manda "" cuando una variable nunca se completó y deja el {{placeholder}} si no existe.
const invalido = (t: string) => t === '' || t === '-' || t.startsWith('{{')

export function tomar(body: Record<string, unknown>, claves: string[], max = 200): string | undefined {
  for (const k of claves) {
    const v = body[k]
    if (typeof v === 'string' || typeof v === 'number') {
      const t = String(v).trim()
      if (!invalido(t)) return t.slice(0, max)
    }
  }
  return undefined
}

// Algunos bots mandan los datos anidados ({ contact: { name, phone, variables: {...} } }).
export function aplanar(body: Record<string, unknown>): Record<string, unknown> {
  const plano: Record<string, unknown> = { ...body }
  const contacto = (body.contact ?? body.contacto) as Record<string, unknown> | undefined
  if (contacto && typeof contacto === 'object') {
    for (const [k, v] of Object.entries(contacto)) if (plano[k] === undefined) plano[k] = v
    const vars = contacto.variables as Record<string, unknown> | undefined
    if (vars && typeof vars === 'object') for (const [k, v] of Object.entries(vars)) if (plano[k] === undefined) plano[k] = v
    if (plano.contact_id === undefined && contacto.id !== undefined) plano.contact_id = contacto.id
  }
  const bot = body.bot as Record<string, unknown> | undefined
  if (bot && typeof bot === 'object' && plano.bot_id === undefined) plano.bot_id = bot.id
  return plano
}

export interface LeadEntrante {
  nombre: string
  telefono?: string
  email?: string
  modelo_interes?: string
  forma_pago?: string
  origen: Origen
  contact_id?: string
  bot_id?: string
  nota: string
}

export type Resultado = { ok: true; lead: LeadEntrante } | { ok: false; error: string }

export function leerLead(entrada: Record<string, unknown>, ahora = new Date()): Resultado {
  const body = aplanar(entrada)
  const telefono = tomar(body, ['telefono', 'phone', 'whatsapp', 'phone_number', 'celular'], 30)
  const email = tomar(body, ['email', 'mail', 'correo'], 120)
  const nombre = tomar(body, ['nombre', 'name', 'full_name', 'first_name'], 80) ?? (telefono ? 'Sin nombre' : undefined)
  if (!nombre || (!telefono && !email)) return { ok: false, error: 'Se necesita al menos un teléfono o un email' }
  if (telefono && telefono.replace(/\D/g, '').length < 7) return { ok: false, error: 'El teléfono no es válido' }

  const canal = tomar(body, ['origen', 'canal', 'plataforma', 'platform', 'channel', 'source'])?.toLowerCase()
  const origen = (canal && ORIGENES[canal]) || (telefono && !email ? 'whatsapp' : 'otro')
  const pago = tomar(body, ['forma_pago', 'pago', 'como_paga', 'payment'])?.toLowerCase()
  const campana = tomar(body, ['campana', 'campaign', 'campaign_name', 'ad_name', 'anuncio'])
  const mensaje = tomar(body, ['notas', 'message', 'mensaje', 'comentario'], 500)
  const fecha = ahora.toISOString().slice(0, 16).replace('T', ' ')
  const nota = `[${fecha}] ${campana ? `Campaña ${ETIQUETAS[origen]}: ${campana}` : `Nuevo contacto vía ${ETIQUETAS[origen]}`}${mensaje ? ` — ${mensaje}` : ''}`

  return {
    ok: true,
    lead: {
      nombre,
      telefono,
      email,
      modelo_interes: tomar(body, ['modelo_interes', 'modelo', 'producto', 'interest', 'model'], 120),
      forma_pago: pago ? FORMAS_PAGO[pago] : undefined,
      origen,
      contact_id: tomar(body, ['contact_id', 'sendpulse_contact_id'], 64),
      bot_id: tomar(body, ['bot_id'], 64),
      nota,
    },
  }
}

// Campos que se escriben en un lead existente: solo lo que llegó, sin pisar con vacíos.
export function cambiosLeadExistente(lead: LeadEntrante, notasPrevias: string | null) {
  const cambios: Record<string, unknown> = { notas: [notasPrevias, lead.nota].filter(Boolean).join('\n') }
  if (lead.modelo_interes) cambios.modelo_interes = lead.modelo_interes
  if (lead.forma_pago) cambios.forma_pago = lead.forma_pago
  if (lead.contact_id) cambios.sendpulse_contact_id = lead.contact_id
  if (lead.email) cambios.email = lead.email
  return cambios
}

export function leadNuevo(lead: LeadEntrante, cuenta: string) {
  return {
    cuenta_id: cuenta,
    nombre: lead.nombre,
    telefono: lead.telefono ?? null,
    email: lead.email ?? null,
    modelo_interes: lead.modelo_interes ?? null,
    forma_pago: lead.forma_pago ?? null,
    origen: lead.origen,
    estado: 'nuevo',
    sendpulse_contact_id: lead.contact_id ?? null,
    notas: lead.nota,
  }
}

export function claveValida(clave: string | null): clave is string {
  return typeof clave === 'string' && /^[0-9a-f]{32,128}$/.test(clave)
}
