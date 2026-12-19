import { Link } from 'react-router-dom'
import { ArrowRight, Settings, LayoutGrid } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useCrmConfig } from '../hooks/useCrmConfig'
import { useInicio } from '../hooks/useInicio'
import { puedeVerificar } from '../lib/verificacion'
import { modulosPrincipales, herramientas, saludo, primerNombre } from '../lib/modulos'
import { nombreVisible } from '../lib/calientes'
import { nombreCuenta } from '../lib/cuenta'
import { LogoIcono } from '../components/Logo'
import { Pantalla, Avatar, Seccion, Fila } from './ui'

// Inicio del celular: resumen del día arriba, botonera de módulos en el medio y a quién atender primero.
export default function InicioMovil() {
  const { profile, cuenta, isAdmin } = useAuth()
  const crm = useCrmConfig()
  const { datos, recargar } = useInicio()
  const hoyTexto = (() => { const t = new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }); return t.charAt(0).toUpperCase() + t.slice(1) })()
  const num = (v) => (datos ? (v ?? 0) : <span className="mv-k-esq" />)
  const n = datos?.numeros
  const badge = { hoy: n?.total }
  const extras = herramientas({ isAdmin, cuenta, verVerificacion: !!crm?.colaDniActiva && puedeVerificar(profile), verMetricas: !!crm?.disponible })

  return (
    <Pantalla
      titulo="Inicio"
      subtitulo={hoyTexto}
      onRefrescar={recargar}
      accion={<Link to="/mas" className="mv-k-yo" aria-label="Mi cuenta y ajustes"><Avatar nombre={profile?.full_name} tam={34} /></Link>}
    >
      <div className="mv-k-hero">
        <div className="mv-k-hero-marca"><LogoIcono tam={24} /> <span>Kyrios</span> <small>{nombreCuenta(cuenta)}</small></div>
        <h1>{saludo()}, {primerNombre(profile?.full_name) || 'equipo'}</h1>
        <div className="mv-k-hero-numeros">
          <Link to="/leads?contacto=hablar_hoy"><b>{num(n?.total)}</b><span>para atender</span></Link>
          <Link to="/leads"><b>{num(datos?.entraronHoy)}</b><span>entraron hoy</span></Link>
          <Link to="/ventas"><b>{num(datos?.ventasMes)}</b><span>ventas del mes</span></Link>
        </div>
        <Link to="/leads?contacto=hablar_hoy" className="mv-k-hero-boton">Empezar a vender <ArrowRight size={18} /></Link>
      </div>

      <div className="mv-seccion-titulo"><span>Módulos</span></div>
      <div className="mv-k-botonera">
        {modulosPrincipales(cuenta).map((m) => (
          <Link key={m.to} to={m.to} className={`mv-k-modulo${m.clave === 'hoy' ? ' principal' : ''}`} aria-label={m.titulo}>
            {badge[m.clave] > 0 && <b className="mv-k-modulo-badge">{badge[m.clave] > 99 ? '99+' : badge[m.clave]}</b>}
            <span className={`mv-k-modulo-icono tono-${m.tono}`}><m.Icono size={24} strokeWidth={1.9} /></span>
            <span className="mv-k-modulo-nombre">{m.corto || m.titulo}</span>
          </Link>
        ))}
        <Link to="/mas" className="mv-k-modulo" aria-label="Más herramientas y ajustes">
          <span className="mv-k-modulo-icono tono-gris"><LayoutGrid size={24} strokeWidth={1.9} /></span>
          <span className="mv-k-modulo-nombre">Más</span>
        </Link>
      </div>

      {!datos && <div className="mv-grupo mv-k-esq-grupo">{[0, 1, 2].map((i) => <span key={i} className="mv-k-esq fila" />)}</div>}
      {datos?.primeros?.length > 0 && (
        <Seccion titulo="Atendé primero" accion={<Link to="/leads?contacto=hablar_hoy" className="mv-k-ver">Ver todos</Link>}>
          {datos.primeros.slice(0, 5).map(({ lead: l, grupo }) => (
            <Fila key={l.id} to={`/leads/${l.id}`} izq={<Avatar nombre={nombreVisible(l)} tam={38} />} titulo={nombreVisible(l)} sub={`${grupo} · ${l.modelo_interes || 'sin modelo'}`} chevron />
          ))}
        </Seccion>
      )}

      <Seccion titulo="Más herramientas">
        {extras.map((h) => (
          <Fila key={h.to} to={h.to} izq={<span className="mv-k-mini"><h.Icono size={17} /></span>} titulo={h.titulo} chevron />
        ))}
        <Fila to="/mas" izq={<span className="mv-k-mini"><Settings size={17} /></span>} titulo="Mi cuenta y ajustes" chevron />
      </Seccion>
      <p className="mv-pie-lista">Kyrios · by SEN</p>
    </Pantalla>
  )
}
