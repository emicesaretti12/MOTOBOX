// Módulos del sistema: la botonera del inicio (computadora y celular) y el menú salen de esta lista.
// No se pierde ninguna sección: las principales van grandes en la botonera, el resto en "Más herramientas".
import {
  Target, MessagesSquare, Users, CalendarDays, DollarSign, Package, Briefcase, Calculator,
  LayoutDashboard, Activity, BarChart3, UserPlus, Ticket, Globe, Gauge, ShieldCheck,
} from 'lucide-react'

// tono: color del ícono (azul | celeste | navy | violeta | verde | ambar)
export function modulosPrincipales() {
  return [
    { to: '/hoy', titulo: 'Para vender hoy', desc: 'A quién hablarle primero', Icono: Target, tono: 'azul', clave: 'hoy' },
    { to: '/agente', titulo: 'Chats y agente', desc: 'WhatsApp e Instagram en vivo', Icono: MessagesSquare, tono: 'celeste', clave: 'chats' },
    { to: '/leads', titulo: 'Leads', desc: 'Todos los interesados', Icono: Users, tono: 'navy', clave: 'leads' },
    { to: '/agenda', titulo: 'Agenda', desc: 'Visitas y seguimientos', Icono: CalendarDays, tono: 'violeta', clave: 'agenda' },
    { to: '/ventas', titulo: 'Ventas', desc: 'Registrar y ver ventas', Icono: DollarSign, tono: 'verde', clave: 'ventas' },
    { to: '/inventario', titulo: 'Inventario', desc: 'Unidades en stock', Icono: Package, tono: 'ambar', clave: 'stock' },
    { to: '/clientes', titulo: 'Clientes', desc: 'Los que ya compraron', Icono: Briefcase, tono: 'navy', clave: 'clientes' },
    { to: '/calculadora', titulo: 'Calculadora', desc: 'Contado, tarjeta y DNI', Icono: Calculator, tono: 'celeste', clave: 'calculadora' },
  ]
}

export function herramientas({ isAdmin = false, verVerificacion = false, verMetricas = false } = {}) {
  return [
    verVerificacion && { to: '/verificacion', titulo: 'Verificación DNI', Icono: ShieldCheck },
    { to: '/usados', titulo: 'Usados', Icono: Gauge },
    { to: '/dashboard', titulo: 'Reportes', Icono: LayoutDashboard },
    isAdmin && { to: '/monitor', titulo: 'Monitor de vendedores', Icono: Activity },
    isAdmin && verMetricas && { to: '/metricas', titulo: 'Métricas DNI', Icono: BarChart3 },
    isAdmin && { to: '/usuarios', titulo: 'Usuarios', Icono: UserPlus },
    isAdmin && { to: '/web-config', titulo: 'Web pública', Icono: Globe },
    isAdmin && { to: '/sorteo', titulo: 'Sorteo', Icono: Ticket },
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
    aprobados: n('aprobados'),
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
  const orden = ['citas', 'calientes', 'aprobados', 'volver', 'otra_opcion', 'enfriando']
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
