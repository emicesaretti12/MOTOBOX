// Cuenta (concesionaria) con la que trabaja el usuario. Kyrios es un sistema con muchas cuentas:
// el nombre, los módulos y el estado del alta salen de la tabla `cuentas` (migración 038).
export const NOMBRE_PRODUCTO = 'Kyrios'
// Antes de la migración multicuenta no hay tabla de cuentas: se muestra Motobox como siempre.
export const NOMBRE_CUENTA = 'Motobox'

export const nombreCuenta = (cuenta) => cuenta?.nombre || NOMBRE_CUENTA

// Sin cuenta cargada (esquema viejo) todo queda visible, como hasta ahora.
export function tieneModulo(cuenta, clave) {
  if (!cuenta || !Array.isArray(cuenta.modulos)) return true
  return cuenta.modulos.includes(clave)
}

export const RUBROS = [
  { valor: 'motos', texto: 'Motos' },
  { valor: 'autos', texto: 'Autos' },
  { valor: 'motos_y_autos', texto: 'Motos y autos' },
]

// Pasos del asistente de alta, en orden.
export const PASOS_ALTA = [
  { clave: 'datos', titulo: 'Tu concesionaria', corto: 'Datos' },
  { clave: 'meta', titulo: 'Facebook e Instagram', corto: 'Meta' },
  { clave: 'sendpulse', titulo: 'WhatsApp con SendPulse', corto: 'SendPulse' },
  { clave: 'plantilla', titulo: 'Plantilla lista', corto: 'Plantilla' },
]

export function pasoActual(cuenta) {
  const hechos = cuenta?.pasos ?? {}
  const i = PASOS_ALTA.findIndex((p) => !hechos[p.clave])
  return i === -1 ? PASOS_ALTA.length - 1 : i
}

// El asistente se muestra mientras la cuenta está "configurando" (o el usuario todavía no tiene cuenta).
export function necesitaAlta({ user, profile, cuenta }) {
  if (!user) return false
  if (!profile) return true
  return cuenta?.estado === 'configurando'
}

// A dónde va alguien con sesión. Clave: mientras el perfil se está leyendo, o si la lectura falló,
// NO es un usuario nuevo. Antes un perfil sin leer (recién logueado, red lenta, token renovándose)
// se tomaba como "no tiene concesionaria" y mandaba a usuarios activos al alta para empezar de cero.
export function destinoSesion({ loading, user, profile, cuenta, perfilError }) {
  if (loading) return 'cargando'
  if (!user) return 'login'
  if (!profile) return perfilError ? 'error' : 'alta'
  if (profile.role === 'admin' && cuenta?.estado === 'configurando') return 'alta'
  return 'app'
}

// El asistente (/bienvenida) solo se queda abierto para quien de verdad lo necesita, o para el admin
// que entra a propósito a una sección (?paso=meta desde "Conexiones").
export function quedarseEnAlta({ profile, cuenta, pasoPedido }) {
  if (!profile) return true
  if (profile.role !== 'admin') return false
  if (cuenta?.estado === 'configurando') return true
  return Boolean(cuenta) && PASOS_ALTA.some((p) => p.clave === pasoPedido)
}

// Login: el dueño entra con su email; los vendedores, con el DNI de siempre.
export function emailDeUsuario(texto) {
  const t = String(texto ?? '').trim()
  if (t.includes('@')) return t.toLowerCase()
  const dni = t.replace(/\D/g, '')
  return dni ? `${dni}@motobox-internal.local` : ''
}

export function validarRegistro({ nombre, email, password }) {
  if (String(nombre ?? '').trim().length < 2) return 'Escribí tu nombre'
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(String(email ?? '').trim())) return 'Revisá el email'
  if (String(password ?? '').length < 8) return 'La contraseña tiene que tener al menos 8 caracteres'
  return null
}

export function validarDatosCuenta({ nombre, rubro }) {
  const n = String(nombre ?? '').trim()
  if (n.length < 2 || n.length > 80) return 'Escribí el nombre de la concesionaria'
  if (!RUBROS.some((r) => r.valor === rubro)) return 'Elegí qué vendés'
  return null
}

// ----- Meta: Facebook Login for Business por redirección (sin SDK: el CRM no carga scripts de terceros).
export function urlLoginMeta({ appId, configId, redirectUri, state, version = 'v23.0' }) {
  const u = new URL(`https://www.facebook.com/${version}/dialog/oauth`)
  u.searchParams.set('client_id', appId)
  u.searchParams.set('config_id', configId)
  u.searchParams.set('redirect_uri', redirectUri)
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('override_default_response_type', 'true')
  u.searchParams.set('state', state)
  return u.toString()
}

export function nuevoEstadoOAuth(aleatorio = () => crypto.getRandomValues(new Uint8Array(16))) {
  return Array.from(aleatorio(), (b) => b.toString(16).padStart(2, '0')).join('')
}

// Vuelta de Facebook: ?code=...&state=... (o ?error=... si el usuario canceló).
export function leerVueltaMeta(search, estadoGuardado) {
  const p = new URLSearchParams(search)
  if (p.get('error')) return { ok: false, error: p.get('error_reason') === 'user_denied' ? 'Cancelaste la conexión con Facebook' : 'Facebook no completó la conexión' }
  const codigo = p.get('code')
  if (!codigo) return { ok: false, error: 'Facebook no devolvió el permiso' }
  if (!estadoGuardado || p.get('state') !== estadoGuardado) return { ok: false, error: 'La conexión venció. Probá de nuevo.' }
  return { ok: true, codigo }
}

export function urlEntrada(supabaseUrl, clave) {
  if (!supabaseUrl || !clave) return ''
  return `${String(supabaseUrl).replace(/\/$/, '')}/functions/v1/kyrios-entrada?k=${encodeURIComponent(clave)}`
}

export const CANALES_BOT = { whatsapp: 'WhatsApp', instagram: 'Instagram', messenger: 'Messenger', telegram: 'Telegram' }

// Presupuesto en pesos: acepta "10.000", "10000", "$ 10.000".
export function leerPresupuesto(texto) {
  const n = Number(String(texto ?? '').replace(/[^\d]/g, ''))
  return Number.isFinite(n) && n > 0 ? n : null
}
