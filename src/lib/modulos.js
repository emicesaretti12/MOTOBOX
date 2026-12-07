// Módulos del sistema: la botonera del inicio (computadora y celular) y el menú salen de esta lista.
// No se pierde ninguna sección: las principales van grandes en la botonera, el resto en "Más herramientas".
import {
  Target, MessagesSquare, Users, CalendarDays, DollarSign, Package, Briefcase, Calculator,
  LayoutDashboard, Activity, BarChart3, UserPlus, Ticket, Globe, Gauge, ShieldCheck, Plug,
} from 'lucide-react'

// tono: color del ícono (azul | celeste | navy | violeta | verde | ambar)
// corto: nombre para los botones cuadrados (si no tiene, se usa el título)
import { tieneModulo } from './cuenta'

export function modulosPrincipales(cuenta = null) {
  return [
    { to: '/hoy', titulo: 'Para vender hoy', corto: 'Vender hoy', desc: 'A quién hablarle primero', Icono: Target, tono: 'azul', clave: 'hoy' },
    { to: '/agente', titulo: 'Chats y agente', corto: 'Chats', desc: 'WhatsApp e Instagram en vivo', Icono: MessagesSquare, tono: 'celeste', clave: 'chats' },
    { to: '/leads', titulo: 'Leads', desc: 'Todos los interesados', Icono: Users, tono: 'navy', clave: 'leads' },
    { to: '/agenda', titulo: 'Agenda', desc: 'Visitas y seguimientos', Icono: CalendarDays, tono: 'violeta', clave: 'agenda' },
    { to: '/ventas', titulo: 'Ventas', desc: 'Registrar y ver ventas', Icono: DollarSign, tono: 'verde', clave: 'ventas' },
    { to: '/inventario', titulo: 'Inventario', desc: 'Unidades en stock', Icono: Package, tono: 'ambar', clave: 'stock' },
    { to: '/clientes', titulo: 'Clientes', desc: 'Los que ya compraron', Icono: Briefcase, tono: 'navy', clave: 'clientes' },
    { to: '/calculadora', titulo: 'Calculadora', desc: 'Contado, tarjeta y DNI', Icono: Calculator, tono: 'celeste', clave: 'calculadora' },
  ].filter((m) => tieneModulo(cuenta, m.clave))
}

export function herramientas({ isAdmin = false, verVerificacion = false, verMetricas = false, cuenta = null } = {}) {
  const m = (clave) => tieneModulo(cuenta, clave)
  return [
    m('dni') && verVerificacion && { to: '/verificacion', titulo: 'Verificación DNI', Icono: ShieldCheck },
    m('usados') && { to: '/usados', titulo: 'Usados', Icono: Gauge },
    { to: '/dashboard', titulo: 'Reportes', Icono: LayoutDashboard },
    isAdmin && { to: '/monitor', titulo: 'Monitor de vendedores', Icono: Activity },
    isAdmin && m('metricas') && verMetricas && { to: '/metricas', titulo: 'Métricas DNI', Icono: BarChart3 },
    isAdmin && { to: '/usuarios', titulo: 'Usuarios', Icono: UserPlus },
    isAdmin && cuenta && { to: '/bienvenida?paso=meta', titulo: 'Conexiones', Icono: Plug },
    isAdmin && m('web') && { to: '/web-config', titulo: 'Web pública', Icono: Globe },
    isAdmin && m('sorteo') && { to: '/sorteo', titulo: 'Sorteo', Icono: Ticket },
  ].filter(Boolean)
}

// Saludo según la hora de Argentina.
export function saludo(ahora = new Date()) {
  const h = Number(new Date(ahora).toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires', hour: 'numeric', hour12: false })) % 24
  return h < 6 ? 'Buenas noches' : h < 13 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches'
}

export const primerNombre = (n) => String(n ?? '').trim().split(/\s+/)[0] || ''

// Números del inicio a partir de la cola de "Para vender hoy" (src/lib/hoy.js).
export function numerosDelDia(cola) {
  const n = (clave) => cola?.grupos?.find((g) => g.clave === clave)?.leads.length ?? 0
  return {
    listos: n('calientes'),
    aprobados: cola?.grupos?.find((g) => g.clave === 'calientes')?.leads.filter((l) => l.estado_dni === 'aprobado').length ?? 0,
    nuevos: n('nuevos'),
    verificando: n('verificando'),
    citas: n('citas'),
    seguimientos: n('volver'),
    enfriando: n('enfriando'),
    otraOpcion: n('otra_opcion'),
    total: cola?.total ?? 0,
  }
}

// Los primeros a atender: en el orden de la cola (citas, listos, aprobados, seguimientos…), sin repetir.
export function atenderPrimero(cola, max = 6) {
  const orden = ['citas', 'calientes', 'nuevos', 'volver', 'enfriando']
  const r = []
  for (const clave of orden) {
    const g = cola?.grupos?.find((x) => x.clave === clave)
    for (const l of g?.leads ?? []) {
      if (r.length >= max) return r
      r.push({ lead: l, grupo: g.titulo, clave })
    }
  }
  return r
}

// ---------- Series para los gráficos del inicio ----------
const DIA_MS = 864e5
// Clave de día en hora de Argentina (UTC-3).
const claveDia = (f) => { const d = new Date(new Date(f).getTime() - 3 * 36e5); return d.toISOString().slice(0, 10) }

// Cantidad por día de los últimos `dias` días (el último es hoy).
export function serieDiaria(fechas, ahora = new Date(), dias = 14) {
  const cuenta = new Map()
  for (const f of fechas || []) { if (!f) continue; const k = claveDia(f); cuenta.set(k, (cuenta.get(k) || 0) + 1) }
  const r = []
  for (let i = dias - 1; i >= 0; i--) {
    const t = new Date(ahora).getTime() - i * DIA_MS
    const k = claveDia(t)
    r.push({ clave: k, dia: `${k.slice(8, 10)}/${k.slice(5, 7)}`, n: cuenta.get(k) || 0 })
  }
  return r
}

// Variación porcentual (null si no hay base para comparar).
export function variacion(actual, anterior) {
  if (!anterior) return actual > 0 ? null : 0
  return Math.round(((actual - anterior) / anterior) * 100)
}

// De dónde vienen los leads.
export function porOrigen(origenes) {
  const nombres = { whatsapp: 'WhatsApp', instagram: 'Instagram', facebook: 'Facebook', web: 'Web', presencial: 'Presencial', referido: 'Referido' }
  const cuenta = new Map()
  for (const o of origenes || []) { const k = nombres[o] ? o : 'otro'; cuenta.set(k, (cuenta.get(k) || 0) + 1) }
  const total = [...cuenta.values()].reduce((a, b) => a + b, 0)
  return [...cuenta.entries()].sort((a, b) => b[1] - a[1])
    .map(([k, n]) => ({ clave: k, nombre: nombres[k] || 'Otros', n, pct: total ? Math.round((n / total) * 100) : 0 }))
}

// Ventas de este mes hasta hoy y del mes pasado hasta el mismo día (para comparar parejo).
export function ventasComparadas(fechas, ahora = new Date()) {
  const hoy = new Date(ahora)
  const mes0 = new Date(hoy.getFullYear(), hoy.getMonth(), 1).getTime()
  const pasado0 = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1).getTime()
  const pasadoHasta = Math.min(new Date(hoy.getFullYear(), hoy.getMonth() - 1, hoy.getDate(), 23, 59, 59).getTime(), mes0 - 1)
  let este = 0; let pasado = 0
  for (const f of fechas || []) {
    const t = new Date(f).getTime()
    if (t >= mes0 && t <= hoy.getTime()) este++
    else if (t >= pasado0 && t <= pasadoHasta) pasado++
  }
  return { este, pasado }
}
