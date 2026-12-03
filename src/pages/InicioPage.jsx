import { Link, useNavigate } from 'react-router-dom'
import { Plus, ArrowRight, Users, Flame, DollarSign, Package, ChevronRight, BadgeCheck, CalendarDays, ShieldCheck, Clock, Snowflake } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useCrmConfig } from '../hooks/useCrmConfig'
import { useInicio } from '../hooks/useInicio'
import { puedeVerificar } from '../lib/verificacion'
import { modulosPrincipales, herramientas, saludo, primerNombre } from '../lib/modulos'
import { asunto, comoPaga } from '../lib/hoy'
import { nombreVisible } from '../lib/calientes'
import { NOMBRE_CUENTA } from '../lib/cuenta'

const fechaHoy = () => { const t = new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }); return t.charAt(0).toUpperCase() + t.slice(1) }

function Indicador({ Icono, tono, titulo, valor, sub, to }) {
  return (
    <Link to={to} className="k-kpi">
      <span className={`k-kpi-icono tono-${tono}`}><Icono size={22} /></span>
      <span className="k-kpi-textos">
        <span className="k-kpi-titulo">{titulo}</span>
        <span className="k-kpi-valor">{valor ?? '—'}</span>
        {sub && <span className="k-kpi-sub">{sub}</span>}
      </span>
    </Link>
  )
}

export default function InicioPage() {
  const { profile, isAdmin } = useAuth()
  const crm = useCrmConfig()
  const navigate = useNavigate()
  const { datos } = useInicio()
  const n = datos?.numeros
  const badge = { hoy: n?.total, chats: null, stock: datos?.stock }
  const extras = herramientas({ isAdmin, verVerificacion: !!crm?.colaDniActiva && puedeVerificar(profile), verMetricas: !!crm?.disponible })

  const estados = [
    { Icono: CalendarDays, titulo: 'Citas de hoy', valor: n?.citas, tono: 'violeta' },
    { Icono: Flame, titulo: 'Listos para comprar', valor: n?.listos, tono: 'azul' },
    { Icono: BadgeCheck, titulo: 'Crédito aprobado', valor: n?.aprobados, tono: 'verde' },
    { Icono: ShieldCheck, titulo: 'DNI en verificación', valor: n?.verificando, tono: 'celeste' },
    { Icono: Clock, titulo: 'Seguimientos de hoy', valor: n?.seguimientos, tono: 'navy' },
    { Icono: Snowflake, titulo: 'Se enfrían', valor: n?.enfriando, tono: 'ambar' },
  ]
  const maxEstado = Math.max(1, ...estados.map((e) => e.valor || 0))

  return (
    <div className="k-inicio">
      <section className="k-hero">
        <div>
          <h1>{saludo()}, {primerNombre(profile?.full_name) || 'equipo'} 👋</h1>
          <p>Esto es lo que pasa hoy en {NOMBRE_CUENTA} · {fechaHoy()}</p>
        </div>
        <button className="btn btn-primary" onClick={() => { navigate('/leads'); setTimeout(() => window.dispatchEvent(new CustomEvent('open-new-lead')), 150) }}>
          <Plus size={16} /> Nuevo lead
        </button>
      </section>

      <section className="k-kpis">
        <Indicador Icono={Users} tono="azul" titulo="Entraron hoy" valor={datos?.entraronHoy} sub="Leads nuevos" to="/leads" />
        <Indicador Icono={Flame} tono="celeste" titulo="Para atender" valor={n?.total} sub={n ? `${n.listos} listos para comprar` : ' '} to="/hoy" />
        <Indicador Icono={DollarSign} tono="verde" titulo="Ventas del mes" valor={datos?.ventasMes} sub="Motos entregadas" to="/ventas" />
        <Indicador Icono={Package} tono="navy" titulo="En stock" valor={datos?.stock} sub="Unidades disponibles" to="/inventario" />
      </section>

      <section className="k-card k-botonera-card">
        <div className="k-card-cabeza">
          <div>
            <h2>¿Qué querés hacer?</h2>
            <p>Entrá directo a cada módulo</p>
          </div>
        </div>
        <div className="k-botonera">
          {modulosPrincipales().map((m) => (
            <Link key={m.to} to={m.to} className="k-boton-modulo">
              <span className={`k-boton-icono tono-${m.tono}`}><m.Icono size={26} /></span>
              <span className="k-boton-titulo">{m.titulo}</span>
              <span className="k-boton-desc">{m.desc}</span>
              {badge[m.clave] > 0 && <span className="k-boton-badge">{badge[m.clave] > 99 ? '99+' : badge[m.clave]}</span>}
            </Link>
          ))}
        </div>
      </section>

      <div className="k-dos-columnas">
        <section className="k-card">
          <div className="k-card-cabeza">
            <div>
              <h2>Atendé primero</h2>
              <p>Los que más chances tienen de comprar hoy</p>
            </div>
            <Link to="/hoy" className="k-link">Ver todos <ArrowRight size={14} /></Link>
          </div>
          {!datos ? <div className="k-vacio">Cargando…</div>
            : datos.primeros.length === 0 ? <div className="k-vacio">No tenés a nadie pendiente 🙌</div>
            : (
              <ul className="k-lista">
                {datos.primeros.map(({ lead: l, grupo }) => (
                  <li key={l.id}>
                    <Link to={`/leads/${l.id}`} className="k-lista-fila">
                      <span className="k-avatar">{nombreVisible(l).slice(0, 1).toUpperCase()}</span>
                      <span className="k-lista-textos">
                        <span className="k-lista-titulo">{nombreVisible(l)}</span>
                        <span className="k-lista-sub">{asunto(l)}</span>
                      </span>
                      <span className="k-chip">{grupo}</span>
                      <span className={`k-chip suave tono-${comoPaga(l).tono}`}>{comoPaga(l).texto}</span>
                      <ChevronRight size={16} className="k-lista-chevron" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
        </section>

        <section className="k-card">
          <div className="k-card-cabeza">
            <div>
              <h2>Cómo viene el día</h2>
              <p>Tu cola de trabajo</p>
            </div>
            <Link to="/hoy" className="k-link">Abrir <ArrowRight size={14} /></Link>
          </div>
          <ul className="k-estados">
            {estados.map((e) => (
              <li key={e.titulo}>
                <span className={`k-estado-icono tono-${e.tono}`}><e.Icono size={16} /></span>
                <span className="k-estado-titulo">{e.titulo}</span>
                <span className="k-estado-barra"><span className={`tono-${e.tono}`} style={{ width: `${((e.valor || 0) / maxEstado) * 100}%` }} /></span>
                <b>{e.valor ?? '—'}</b>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {extras.length > 0 && (
        <section className="k-card">
          <div className="k-card-cabeza"><div><h2>Más herramientas</h2></div></div>
          <div className="k-herramientas">
            {extras.map((h) => (
              <Link key={h.to} to={h.to} className="k-herramienta"><h.Icono size={18} />{h.titulo}</Link>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
