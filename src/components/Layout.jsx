import { NavLink, Outlet, useLocation, useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useEffect, useState } from 'react'
import { useCrmConfig } from '../hooks/useCrmConfig'
import { puedeVerificar } from '../lib/verificacion'
import InstalarApp from './InstalarApp'
import AlertaCalientes from './AlertaCalientes'
import Logo from './Logo'
import Paleta from './Paleta'
import { nombreCuenta, tieneModulo } from '../lib/cuenta'
import { Plug,
  LayoutDashboard,
  Users as UsersIcon,
  UserPlus,
  LogOut,
  Menu,
  X,
  Plus,
  Ticket,
  Calendar,
  Activity,
  Package,
  Gauge,
  DollarSign,
  Briefcase,
  ShieldCheck,
  BarChart3,
  Target,
  Bot,
  MoreHorizontal,
  Calculator,
  Home,
  Search,
  Bell,
  MessagesSquare,
  Globe,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react'

export default function Layout() {
  const { profile, cuenta, logout, isAdmin } = useAuth()
  const m = (clave) => tieneModulo(cuenta, clave)
  const location = useLocation()
  const navigate = useNavigate()
  const [paleta, setPaleta] = useState(false)
  // Barra lateral plegada (solo íconos). Se recuerda en este navegador.
  const [plegado, setPlegado] = useState(() => { try { return localStorage.getItem('k-plegado') === '1' } catch { return false } })
  function plegar() {
    setPlegado((v) => { try { localStorage.setItem('k-plegado', v ? '0' : '1') } catch { /* sin almacenamiento */ } return !v })
  }
  // Ctrl+K / ⌘K abre el buscador rápido desde cualquier pantalla.
  useEffect(() => {
    const h = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaleta((v) => !v) } }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [])
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [calientes, setCalientes] = useState(0)
  useEffect(() => {
    const h = (e) => setCalientes(Number(e.detail) || 0)
    window.addEventListener('calientes-pendientes', h)
    return () => window.removeEventListener('calientes-pendientes', h)
  }, [])
  const crmConfig = useCrmConfig()
  const verVerificacion = !!crmConfig?.colaDniActiva && puedeVerificar(profile)

  function getPageTitle() {
    const path = location.pathname
    if (path === '/') return 'Inicio'
    if (path === '/dashboard') return 'Reportes'
    if (path === '/hoy') return 'Para vender hoy'
    if (path === '/agente') return 'Chats y agente'
    if (path === '/leads') return 'Leads'
    if (path.startsWith('/leads/')) return 'Ficha del lead'
    if (path === '/agenda') return 'Agenda'
    if (path === '/calculadora') return 'Calculadora de precios'
    if (path === '/monitor') return 'Monitor de vendedores'
    if (path === '/usuarios') return 'Usuarios'
    if (path === '/perfil') return 'Mi perfil'
    if (path === '/inventario') return 'Inventario'
    if (path === '/usados') return 'Usados'
    if (path === '/ventas') return 'Ventas'
    if (path === '/clientes') return 'Clientes'
    if (path === '/web-config') return 'Web pública'
    if (path === '/sorteo') return 'Sorteo'
    if (path === '/verificacion') return 'Verificación DNI'
    if (path === '/metricas') return 'Métricas DNI'
    return 'Kyrios'
  }

  function getPageActions() {
    const path = location.pathname
    if (path === '/leads') {
      return (
        <button
          className="btn btn-primary btn-sm"
          onClick={() => window.dispatchEvent(new CustomEvent('open-new-lead'))}
        >
          <Plus size={16} /> Nuevo lead
        </button>
      )
    }
    if (path === '/usuarios' && isAdmin) {
      return (
        <button
          className="btn btn-primary btn-sm"
          onClick={() => window.dispatchEvent(new CustomEvent('open-new-user'))}
        >
          <UserPlus size={16} /> Nuevo usuario
        </button>
      )
    }
    return null
  }

  // Menú ordenado por tarea: primero vender, después el negocio, al final la administración.
  const secciones = [
    { titulo: '', links: [{ to: '/', texto: 'Inicio', Icono: Home, end: true }] },
    { titulo: 'Vender', links: [
      { to: '/hoy', texto: 'Para vender hoy', Icono: Target, badge: calientes },
      { to: '/agente', texto: 'Chats y agente', Icono: MessagesSquare },
      { to: '/leads', texto: 'Leads', Icono: UsersIcon },
      { to: '/agenda', texto: 'Agenda', Icono: Calendar },
      m('calculadora') && { to: '/calculadora', texto: 'Calculadora', Icono: Calculator },
      m('dni') && verVerificacion && { to: '/verificacion', texto: 'Verificación DNI', Icono: ShieldCheck },
    ] },
    { titulo: 'Negocio', links: [
      { to: '/ventas', texto: 'Ventas', Icono: DollarSign },
      { to: '/clientes', texto: 'Clientes', Icono: Briefcase },
      { to: '/inventario', texto: 'Inventario', Icono: Package },
      m('usados') && { to: '/usados', texto: 'Usados', Icono: Gauge },
    ] },
    { titulo: 'Resultados', links: [
      { to: '/dashboard', texto: 'Reportes', Icono: LayoutDashboard },
      isAdmin && { to: '/monitor', texto: 'Monitor de vendedores', Icono: Activity },
      isAdmin && m('metricas') && crmConfig?.disponible && { to: '/metricas', texto: 'Métricas DNI', Icono: BarChart3 },
    ] },
    isAdmin && { titulo: 'Administración', links: [
      { to: '/usuarios', texto: 'Usuarios', Icono: UserPlus },
      cuenta && { to: '/bienvenida?paso=meta', texto: 'Conexiones', Icono: Plug },
      m('web') && { to: '/web-config', texto: 'Web pública', Icono: Globe },
      m('sorteo') && { to: '/sorteo', texto: 'Sorteo', Icono: Ticket },
    ] },
  ].filter(Boolean).map((sec) => ({ ...sec, links: sec.links.filter(Boolean) }))

  function nuevoLead() {
    if (location.pathname !== '/leads') navigate('/leads')
    setTimeout(() => window.dispatchEvent(new CustomEvent('open-new-lead')), location.pathname === '/leads' ? 0 : 150)
  }

  const accionPagina = getPageActions()

  const initials = profile?.full_name
    ? profile.full_name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
    : '??'

  return (
    <div className={`app-layout ${plegado ? 'plegado' : ''}`}>
      <div
        className={`sidebar-overlay ${sidebarOpen ? 'show' : ''}`}
        onClick={() => setSidebarOpen(false)}
      />

      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-grabber" aria-hidden="true" />
        <div className="sidebar-brand">
          <Link to="/" onClick={() => setSidebarOpen(false)}><Logo tam={36} cuenta={nombreCuenta(cuenta)} /></Link>
        </div>

        <nav className="sidebar-nav">
          {secciones.map((sec) => (
            <div key={sec.titulo || 'inicio'} className="sidebar-seccion">
              {sec.titulo && <span className="sidebar-section-label">{sec.titulo}</span>}
              {sec.links.map(({ to, texto, Icono, end, badge }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={end}
                  className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
                  onClick={() => setSidebarOpen(false)}
                  title={plegado ? texto : undefined}
                >
                  <Icono size={18} />
                  <span className="sidebar-link-texto">{texto}</span>
                  {badge > 0 && <span className="sidebar-badge">{badge > 99 ? '99+' : badge}</span>}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <Link to="/perfil" className="sidebar-user" onClick={() => setSidebarOpen(false)}>
            <div className="sidebar-user-avatar">{initials}</div>
            <div>
              <div className="sidebar-user-name">{profile?.full_name}</div>
              <div className="sidebar-user-role">
                {profile?.role === 'admin' ? 'Administrador' : 'Vendedor'}
              </div>
            </div>
          </Link>
          <InstalarApp />
          <button className="sidebar-link" onClick={logout} title={plegado ? 'Cerrar sesión' : undefined}>
            <LogOut size={18} />
            <span className="sidebar-link-texto">Cerrar sesión</span>
          </button>
          <button className="sidebar-link sidebar-plegar" onClick={plegar} title={plegado ? 'Mostrar el menú' : 'Achicar el menú'}>
            {plegado ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            <span className="sidebar-link-texto">Achicar el menú</span>
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="topbar-title">
            <button className="mobile-toggle" onClick={() => setSidebarOpen(!sidebarOpen)}>
              {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
            {getPageTitle()}
          </div>
          <button type="button" className="topbar-busqueda" onClick={() => setPaleta(true)} aria-label="Abrir el buscador rápido">
            <Search size={16} />
            <span>Buscar leads, teléfonos o módulos…</span>
            <kbd>Ctrl K</kbd>
          </button>
          <div className="topbar-actions">
            {accionPagina}
            {/* Con una acción propia de la página (ej. Nuevo usuario) el "+" de nuevo lead queda discreto: un solo botón azul por pantalla. */}
            {location.pathname !== '/leads' && <button type="button" className={`topbar-icono ${accionPagina ? '' : 'principal'}`} title="Nuevo lead" aria-label="Nuevo lead" onClick={nuevoLead}><Plus size={18} /></button>}
            <Link to="/hoy" className="topbar-icono" title="Para vender hoy" aria-label="Pendientes para vender hoy">
              <Bell size={18} />
              {calientes > 0 && <span className="topbar-badge">{calientes > 99 ? '99+' : calientes}</span>}
            </Link>
            <Link to="/perfil" className="topbar-usuario" title="Mi perfil">
              <span className="sidebar-user-avatar">{initials}</span>
              <span className="topbar-usuario-textos">
                <b>{profile?.full_name}</b>
                <small>{profile?.role === 'admin' ? 'Administrador' : 'Vendedor'}</small>
              </span>
            </Link>
          </div>
        </header>

        <div className="page-content">
          <AlertaCalientes />
          <div className="k-pagina" key={location.pathname}><Outlet /></div>
        </div>
        <Paleta abierta={paleta} onCerrar={() => setPaleta(false)} extras={{ isAdmin, verVerificacion, verMetricas: !!crmConfig?.disponible }} />
      </main>

      {/* Barra de pestañas de la app en el celular (en escritorio no se muestra). */}
      <nav className="tabbar" aria-label="Navegación principal">
        {[
          { to: '/hoy', texto: 'Hoy', Icono: Target, badge: calientes },
          { to: '/leads', texto: 'Leads', Icono: UsersIcon },
          { to: '/agente', texto: 'Chats', Icono: Bot },
          { to: '/agenda', texto: 'Agenda', Icono: Calendar },
        ].map(({ to, texto, Icono, badge }) => (
          <NavLink key={to} to={to} className={({ isActive }) => `tabbar-item ${isActive && !sidebarOpen ? 'active' : ''}`} onClick={() => setSidebarOpen(false)}>
            <span className="tabbar-icono">
              <Icono size={22} strokeWidth={2} />
              {badge > 0 && <span className="tabbar-badge">{badge > 99 ? '99+' : badge}</span>}
            </span>
            <span>{texto}</span>
          </NavLink>
        ))}
        <button type="button" className={`tabbar-item ${sidebarOpen ? 'active' : ''}`} onClick={() => setSidebarOpen(!sidebarOpen)}>
          <MoreHorizontal size={22} strokeWidth={2} />
          <span>Más</span>
        </button>
      </nav>
    </div>
  )
}
