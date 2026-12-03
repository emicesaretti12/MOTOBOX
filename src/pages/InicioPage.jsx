import { Link, useNavigate } from 'react-router-dom'
import {
  Plus, ArrowRight, Users, Flame, DollarSign, Package, ChevronRight, BadgeCheck, CalendarDays, ShieldCheck, Clock,
  Snowflake, TrendingUp, TrendingDown, Search,
} from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell } from 'recharts'
import { useAuth } from '../contexts/AuthContext'
import { useCrmConfig } from '../hooks/useCrmConfig'
import { useInicio } from '../hooks/useInicio'
import { puedeVerificar } from '../lib/verificacion'
import { modulosPrincipales, herramientas, saludo, primerNombre } from '../lib/modulos'
import { asunto, comoPaga } from '../lib/hoy'
import { nombreVisible } from '../lib/calientes'
import { NOMBRE_CUENTA } from '../lib/cuenta'

const fechaHoy = () => { const t = new Date().toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' }); return t.charAt(0).toUpperCase() + t.slice(1) }
const COLOR_ORIGEN = { whatsapp: '#12B76A', instagram: '#E1306C', facebook: '#1F5BFF', web: '#22B5FF', presencial: '#12224A', referido: '#6D4CFF', otro: '#A4AFC4' }

function Cambio({ valor, texto }) {
  if (valor == null) return <span className="k-cambio neutro">{texto}</span>
  const sube = valor >= 0
  const Icono = sube ? TrendingUp : TrendingDown
  return <span className={`k-cambio ${valor === 0 ? 'neutro' : sube ? 'sube' : 'baja'}`}><Icono size={13} /> {sube && valor > 0 ? '+' : ''}{valor}% <i>{texto}</i></span>
}

function Indicador({ Icono, tono, titulo, valor, pie, to, cargando }) {
  return (
    <Link to={to} className="k-kpi">
      <span className="k-kpi-cabeza">
        <span className="k-kpi-titulo">{titulo}</span>
        <span className={`k-kpi-icono tono-${tono}`}><Icono size={18} /></span>
      </span>
      {cargando ? <span className="k-esqueleto k-esq-num" /> : <span className="k-kpi-valor">{valor ?? '—'}</span>}
      <span className="k-kpi-pie">{cargando ? <span className="k-esqueleto k-esq-linea" /> : pie}</span>
    </Link>
  )
}

function Esqueletos({ filas = 5 }) {
  return <div className="k-esq-lista">{Array.from({ length: filas }, (_, i) => <span key={i} className="k-esqueleto k-esq-fila" />)}</div>
}

function TooltipLeads({ active, payload }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return <div className="k-tooltip"><b>{d.n} {d.n === 1 ? 'lead' : 'leads'}</b><span>{d.dia}</span></div>
}

export default function InicioPage() {
  const { profile, isAdmin } = useAuth()
  const crm = useCrmConfig()
  const navigate = useNavigate()
  const { datos } = useInicio()
  const cargando = !datos
  const n = datos?.numeros
  const badge = { hoy: n?.total, stock: datos?.stock }
  const extras = herramientas({ isAdmin, verVerificacion: !!crm?.colaDniActiva && puedeVerificar(profile), verMetricas: !!crm?.disponible })
  const abrirBuscador = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))

  const estados = [
    { Icono: CalendarDays, titulo: 'Citas de hoy', valor: n?.citas, tono: 'violeta' },
    { Icono: Flame, titulo: 'Listos para comprar', valor: n?.listos, tono: 'azul' },
    { Icono: BadgeCheck, titulo: 'Nuevos por calificar', valor: n?.nuevos, tono: 'verde' },
    { Icono: ShieldCheck, titulo: 'DNI en verificación', valor: n?.verificando, tono: 'celeste' },
    { Icono: Clock, titulo: 'Seguimientos de hoy', valor: n?.seguimientos, tono: 'navy' },
    { Icono: Snowflake, titulo: 'Se enfrían', valor: n?.enfriando, tono: 'ambar' },
  ]
  const maxEstado = Math.max(1, ...estados.map((e) => e.valor || 0))

  return (
    <div className="k-inicio">
      <section className="k-hero">
        <div>
          <span className="k-hero-fecha">{fechaHoy()}</span>
          <h1>{saludo()}, {primerNombre(profile?.full_name) || 'equipo'}</h1>
          <p>Este es el resumen de {NOMBRE_CUENTA} para hoy.</p>
        </div>
        <div className="k-hero-acciones">
          <button className="btn btn-secondary" onClick={abrirBuscador}><Search size={16} /> Buscar <kbd>Ctrl K</kbd></button>
          <button className="btn btn-primary" onClick={() => { navigate('/leads'); setTimeout(() => window.dispatchEvent(new CustomEvent('open-new-lead')), 150) }}>
            <Plus size={16} /> Nuevo lead
          </button>
        </div>
      </section>

      <section className="k-kpis">
        <Indicador cargando={cargando} Icono={Users} tono="azul" titulo="Entraron hoy" valor={datos?.entraronHoy} to="/leads"
          pie={<Cambio valor={datos?.variacionHoy} texto={`vs ayer (${datos?.entraronAyer ?? 0})`} />} />
        <Indicador cargando={cargando} Icono={Flame} tono="celeste" titulo="Para atender hoy" valor={n?.total} to="/hoy"
          pie={<span className="k-cambio neutro">{n?.listos ?? 0} listos para comprar</span>} />
        <Indicador cargando={cargando} Icono={DollarSign} tono="verde" titulo="Ventas del mes" valor={datos?.ventasMes} to="/ventas"
          pie={<Cambio valor={datos?.variacionVentas} texto="vs mes pasado" />} />
        <Indicador cargando={cargando} Icono={Package} tono="navy" titulo="Unidades en stock" valor={datos?.stock} to="/inventario"
          pie={<span className="k-cambio neutro">Disponibles para vender</span>} />
      </section>

      <section className="k-card k-botonera-card">
        <div className="k-card-cabeza">
          <div>
            <h2>Módulos</h2>
            <p>Todo lo que necesitás para vender, a un clic</p>
          </div>
        </div>
        <div className="k-botonera">
          {modulosPrincipales().map((m) => (
            <Link key={m.to} to={m.to} className="k-boton-modulo">
              <span className={`k-boton-icono tono-${m.tono}`}><m.Icono size={22} /></span>
              <span className="k-boton-textos">
                <span className="k-boton-titulo">{m.titulo}</span>
                <span className="k-boton-desc">{m.desc}</span>
              </span>
              {badge[m.clave] > 0 ? <span className={`k-boton-badge ${m.clave === 'hoy' ? '' : 'neutro'}`}>{badge[m.clave] > 99 ? '99+' : badge[m.clave]}</span> : <ChevronRight size={16} className="k-boton-flecha" />}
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
          {cargando ? <Esqueletos filas={6} />
            : datos.primeros.length === 0 ? <div className="k-vacio">No tenés a nadie pendiente. Buen trabajo.</div>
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
          {cargando ? <Esqueletos filas={6} /> : (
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
          )}
        </section>
      </div>

      <div className="k-dos-columnas">
        <section className="k-card">
          <div className="k-card-cabeza">
            <div>
              <h2>Leads de los últimos 14 días</h2>
              <p>{cargando ? ' ' : `${datos.leads14} en total`}</p>
            </div>
            <Link to="/dashboard" className="k-link">Reportes <ArrowRight size={14} /></Link>
          </div>
          {cargando ? <span className="k-esqueleto k-esq-grafico" /> : (
            <div className="k-grafico">
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={datos.serie} margin={{ top: 8, right: 4, left: -22, bottom: 0 }}>
                  <defs>
                    <linearGradient id="k-barra" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0" stopColor="#2EC4FF" />
                      <stop offset="1" stopColor="#1A4DFF" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="#EDF1F7" />
                  <XAxis dataKey="dia" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#8A96AD' }} interval={1} />
                  <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#8A96AD' }} />
                  <Tooltip cursor={{ fill: 'rgba(31, 91, 255, 0.06)' }} content={<TooltipLeads />} />
                  <Bar dataKey="n" radius={[6, 6, 0, 0]} maxBarSize={28}>
                    {datos.serie.map((d, i) => <Cell key={d.clave} fill={i === datos.serie.length - 1 ? 'url(#k-barra)' : '#C9D7FF'} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="k-card">
          <div className="k-card-cabeza">
            <div>
              <h2>De dónde vienen</h2>
              <p>Canal de los leads (14 días)</p>
            </div>
          </div>
          {cargando ? <Esqueletos filas={4} /> : datos.origenes.length === 0 ? <div className="k-vacio">Sin leads en estos días.</div> : (
            <>
              <div className="k-origen-barra">
                {datos.origenes.map((o) => <span key={o.clave} title={`${o.nombre}: ${o.n}`} style={{ flex: o.n, background: COLOR_ORIGEN[o.clave] }} />)}
              </div>
              <ul className="k-origenes">
                {datos.origenes.map((o) => (
                  <li key={o.clave}>
                    <i style={{ background: COLOR_ORIGEN[o.clave] }} />
                    <span>{o.nombre}</span>
                    <b>{o.n}</b>
                    <small>{o.pct}%</small>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      {extras.length > 0 && (
        <section className="k-card">
          <div className="k-card-cabeza"><div><h2>Más herramientas</h2></div></div>
          <div className="k-herramientas">
            {extras.map((h) => (
              <Link key={h.to} to={h.to} className="k-herramienta"><h.Icono size={17} />{h.titulo}</Link>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
