// Lógica de kyrios-conectar sin dependencias de Deno (se testea con Vitest).
// Conecta la cuenta publicitaria de Meta (Facebook Login for Business) y SendPulse de cada concesionaria,
// y arma la campaña de plantilla. Todo lo que se guarda para mostrar va en cuenta_conexiones.datos;
// los tokens van aparte (cuenta_secretos) y nunca vuelven al navegador.

type Fetch = typeof fetch

export interface ConfigMeta {
  appId: string
  appSecret: string
  version: string // p. ej. 'v23.0'
}

export class ErrorConexion extends Error {
  constructor(readonly codigo: string, mensaje: string, readonly status = 400) {
    super(mensaje)
  }
}

// Nunca se guardan ni se muestran tokens, teléfonos ni DNI completos en un error.
export function limpiarError(texto: unknown): string {
  return String(texto ?? '')
    .replace(/(access_token|client_secret|token)=[^&\s"]+/gi, '$1=***')
    .replace(/EAA[A-Za-z0-9]{20,}/g, '***')
    .replace(/\d{7,}/g, '***')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
}

async function leerJson(r: Response): Promise<Record<string, any>> {
  try { return await r.json() } catch { return {} }
}

// ---------------------------------------------------------------- Meta
export async function graph(fetchFn: Fetch, cfg: ConfigMeta, ruta: string, token: string, params: Record<string, string> = {}) {
  const url = new URL(`https://graph.facebook.com/${cfg.version}/${ruta.replace(/^\//, '')}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  url.searchParams.set('access_token', token)
  const r = await fetchFn(url.toString())
  const cuerpo = await leerJson(r)
  if (!r.ok || cuerpo.error) {
    throw new ErrorConexion('META_ERROR', limpiarError(cuerpo.error?.error_user_msg ?? cuerpo.error?.message ?? `Meta respondió ${r.status}`), 502)
  }
  return cuerpo
}

export async function graphPost(fetchFn: Fetch, cfg: ConfigMeta, ruta: string, token: string, campos: Record<string, unknown>) {
  const cuerpo = new URLSearchParams()
  for (const [k, v] of Object.entries(campos)) {
    if (v === undefined || v === null) continue
    cuerpo.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v))
  }
  cuerpo.set('access_token', token)
  const r = await fetchFn(`https://graph.facebook.com/${cfg.version}/${ruta.replace(/^\//, '')}`, { method: 'POST', body: cuerpo })
  const json = await leerJson(r)
  if (!r.ok || json.error) {
    throw new ErrorConexion('META_ERROR', limpiarError(json.error?.error_user_msg ?? json.error?.message ?? `Meta respondió ${r.status}`), 502)
  }
  return json
}

// El código que devuelve Facebook Login for Business (configuración con token de usuario del sistema)
// se cambia por un token de la integración: no vence a los 60 días como el de un usuario común.
export async function cambiarCodigoMeta(fetchFn: Fetch, cfg: ConfigMeta, codigo: string, redirectUri: string) {
  if (!/^[A-Za-z0-9_\-#.]{20,}$/.test(codigo)) throw new ErrorConexion('CODIGO_INVALIDO', 'El código de Facebook no es válido')
  const url = new URL(`https://graph.facebook.com/${cfg.version}/oauth/access_token`)
  url.searchParams.set('client_id', cfg.appId)
  url.searchParams.set('client_secret', cfg.appSecret)
  url.searchParams.set('redirect_uri', redirectUri)
  url.searchParams.set('code', codigo)
  const r = await fetchFn(url.toString())
  const cuerpo = await leerJson(r)
  if (!r.ok || !cuerpo.access_token) {
    throw new ErrorConexion('META_LOGIN', limpiarError(cuerpo.error?.message ?? 'Facebook no aceptó el código. Probá conectar de nuevo.'), 400)
  }
  const expira = Number(cuerpo.expires_in) > 0 ? new Date(Date.now() + Number(cuerpo.expires_in) * 1000).toISOString() : null
  return { token: String(cuerpo.access_token), expira }
}

export interface ActivosMeta {
  usuario: { id: string; nombre: string }
  cuentas_publicitarias: { id: string; nombre: string; moneda: string; activa: boolean }[]
  paginas: { id: string; nombre: string; instagram?: { id: string; usuario: string } | null }[]
}

export async function leerActivosMeta(fetchFn: Fetch, cfg: ConfigMeta, token: string): Promise<ActivosMeta> {
  const [yo, cuentas, paginas] = await Promise.all([
    graph(fetchFn, cfg, 'me', token, { fields: 'id,name' }),
    graph(fetchFn, cfg, 'me/adaccounts', token, { fields: 'id,name,currency,account_status', limit: '100' }),
    graph(fetchFn, cfg, 'me/accounts', token, { fields: 'id,name,instagram_business_account{id,username}', limit: '100' }),
  ])
  return {
    usuario: { id: String(yo.id ?? ''), nombre: String(yo.name ?? '') },
    cuentas_publicitarias: (cuentas.data ?? []).map((c: any) => ({
      id: String(c.id), nombre: String(c.name ?? c.id), moneda: String(c.currency ?? 'ARS'), activa: Number(c.account_status) === 1,
    })),
    paginas: (paginas.data ?? []).map((p: any) => ({
      id: String(p.id), nombre: String(p.name ?? p.id),
      instagram: p.instagram_business_account ? { id: String(p.instagram_business_account.id), usuario: String(p.instagram_business_account.username ?? '') } : null,
    })),
  }
}

export interface EleccionMeta { cuenta_publicitaria: string; pagina: string; instagram?: string | null }

// Solo se puede elegir lo que Meta devolvió para ese token.
export function validarEleccionMeta(activos: ActivosMeta, e: Partial<EleccionMeta>): EleccionMeta {
  const cuenta = activos.cuentas_publicitarias.find((c) => c.id === e.cuenta_publicitaria)
  if (!cuenta) throw new ErrorConexion('ELECCION_INVALIDA', 'Elegí una cuenta publicitaria de la lista')
  const pagina = activos.paginas.find((p) => p.id === e.pagina)
  if (!pagina) throw new ErrorConexion('ELECCION_INVALIDA', 'Elegí una página de la lista')
  const instagram = e.instagram ? (pagina.instagram?.id === e.instagram ? e.instagram : null) : null
  if (e.instagram && !instagram) throw new ErrorConexion('ELECCION_INVALIDA', 'Esa cuenta de Instagram no está unida a la página elegida')
  return { cuenta_publicitaria: cuenta.id, pagina: pagina.id, instagram }
}

// ---------------------------------------------------------------- Campaña de plantilla
export interface CuentaCampana { nombre: string; rubro: string; ciudad: string | null }
export interface PlantillaCampana {
  objetivo: string
  destino: string
  presupuesto_diario_sugerido: number
  edad_min: number
  edad_max: number
  radio_km: number
  texto?: string
  titulo?: string
  categorias_especiales?: string[]
}

const SINGULAR: Record<string, string> = { motos: 'moto', autos: 'auto', motos_y_autos: 'moto o auto' }

export function completarTexto(texto: string, cuenta: CuentaCampana): string {
  return texto
    .replaceAll('{{rubro_singular}}', SINGULAR[cuenta.rubro] ?? 'vehículo')
    .replaceAll('{{ciudad}}', cuenta.ciudad || 'tu ciudad')
    .replaceAll('{{concesionaria}}', cuenta.nombre)
}

// Campaña + conjunto de anuncios, los dos PAUSADOS: el cliente los revisa y los prende él.
// El presupuesto de Meta va en la unidad mínima de la moneda (centavos): 10.000 ARS = 1.000.000.
export function armarCampana(p: PlantillaCampana, cuenta: CuentaCampana, eleccion: EleccionMeta,
                             opciones: { presupuestoDiario?: number; ciudadKey?: string | null; fecha?: Date } = {}) {
  const presupuesto = Math.round(opciones.presupuestoDiario ?? p.presupuesto_diario_sugerido)
  if (!(presupuesto >= 1000 && presupuesto <= 5_000_000)) throw new ErrorConexion('PRESUPUESTO_INVALIDO', 'El presupuesto diario tiene que estar entre $1.000 y $5.000.000')
  const fecha = (opciones.fecha ?? new Date()).toISOString().slice(0, 10)
  const whatsapp = p.destino === 'WHATSAPP'
  const nombre = `Kyrios · ${whatsapp ? 'Mensajes a WhatsApp' : 'Formulario'} · ${fecha}`
  const geo = opciones.ciudadKey
    ? { cities: [{ key: opciones.ciudadKey, radius: p.radio_km, distance_unit: 'kilometer' }] }
    : { countries: ['AR'] }
  return {
    campana: {
      name: nombre,
      objective: p.objetivo,
      status: 'PAUSED',
      special_ad_categories: p.categorias_especiales ?? [],
      buying_type: 'AUCTION',
    },
    conjunto: {
      name: `${nombre} · ${cuenta.ciudad || 'Argentina'}`,
      status: 'PAUSED',
      daily_budget: presupuesto * 100,
      billing_event: 'IMPRESSIONS',
      bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      optimization_goal: whatsapp ? 'CONVERSATIONS' : 'LEAD_GENERATION',
      destination_type: whatsapp ? 'WHATSAPP' : 'ON_AD',
      promoted_object: { page_id: eleccion.pagina },
      targeting: {
        geo_locations: geo,
        age_min: p.edad_min,
        age_max: p.edad_max,
        targeting_automation: { advantage_audience: 1 },
      },
    },
    texto: p.texto ? completarTexto(p.texto, cuenta) : null,
    titulo: p.titulo ? completarTexto(p.titulo, cuenta) : null,
  }
}

// ---------------------------------------------------------------- SendPulse
export async function tokenSendPulse(fetchFn: Fetch, apiUrl: string, id: string, secreto: string): Promise<string> {
  if (!/^[A-Za-z0-9]{10,80}$/.test(id) || !/^[A-Za-z0-9]{10,80}$/.test(secreto)) {
    throw new ErrorConexion('DATOS_INVALIDOS', 'El ID y el Secret se copian de SendPulse → Configuración de la cuenta → API')
  }
  const r = await fetchFn(`${apiUrl}/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'client_credentials', client_id: id, client_secret: secreto }),
  })
  const cuerpo = await leerJson(r)
  if (!r.ok || !cuerpo.access_token) throw new ErrorConexion('SENDPULSE_LOGIN', 'SendPulse no aceptó ese ID y Secret. Revisá que estén completos.')
  return String(cuerpo.access_token)
}

export type CanalBot = 'whatsapp' | 'instagram' | 'messenger' | 'telegram'
export interface BotSendPulse { id: string; nombre: string; canal: CanalBot; activo: boolean }

export async function botsSendPulse(fetchFn: Fetch, apiUrl: string, token: string): Promise<BotSendPulse[]> {
  const canales: CanalBot[] = ['whatsapp', 'instagram', 'messenger', 'telegram']
  const listas = await Promise.all(canales.map(async (canal) => {
    try {
      const r = await fetchFn(`${apiUrl}/${canal}/bots`, { headers: { Authorization: `Bearer ${token}` } })
      if (!r.ok) return []
      const cuerpo = await leerJson(r)
      const datos = Array.isArray(cuerpo.data) ? cuerpo.data : Array.isArray(cuerpo) ? cuerpo : []
      return datos.map((b: any) => ({
        id: String(b.id),
        nombre: String(b.channel_data?.name ?? b.name ?? b.channel_data?.phone ?? b.id),
        canal,
        activo: b.status === undefined ? true : Number(b.status) === 3 || b.status === 'active' || b.status === true,
      }))
    } catch {
      return []
    }
  }))
  return listas.flat()
}

export function validarBots(disponibles: BotSendPulse[], elegidos: unknown): string[] {
  if (!Array.isArray(elegidos) || elegidos.length === 0) throw new ErrorConexion('ELECCION_INVALIDA', 'Elegí al menos un bot')
  const ids = new Set(disponibles.map((b) => b.id))
  const validos = [...new Set(elegidos.map(String))].filter((id) => ids.has(id))
  if (validos.length !== new Set(elegidos.map(String)).size) throw new ErrorConexion('ELECCION_INVALIDA', 'Uno de los bots no es de esta cuenta de SendPulse')
  return validos
}

// URL del webhook de entrada de leads que se pega en el flujo de SendPulse.
export function urlEntrada(supabaseUrl: string, clave: string): string {
  return `${supabaseUrl.replace(/\/$/, '')}/functions/v1/kyrios-entrada?k=${encodeURIComponent(clave)}`
}
