import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Check, Copy, ExternalLink, Facebook, MessageCircle, Megaphone, Store, LogOut, ChevronRight } from 'lucide-react'
import { LogoIcono } from '../components/Logo'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { supabase } from '../lib/supabase'
import {
  PASOS_ALTA, RUBROS, CANALES_BOT, pasoActual, validarDatosCuenta, urlLoginMeta, nuevoEstadoOAuth, urlEntrada, leerPresupuesto,
} from '../lib/cuenta'
import { conectar, metaHabilitado, META_APP_ID, META_CONFIG_ID, guardarEstadoMeta } from '../lib/conectar'
import '../alta.css'

const ICONOS = { datos: Store, meta: Facebook, sendpulse: MessageCircle, plantilla: Megaphone }
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? ''

function Copiable({ texto, etiqueta }) {
  const { addToast } = useToast()
  return (
    <div className="alta-copiable">
      <code title={texto}>{texto || '—'}</code>
      <button type="button" className="alta-btn alta-btn-chico" disabled={!texto}
        onClick={() => navigator.clipboard?.writeText(texto).then(() => addToast(`${etiqueta} copiada`, 'success'))}>
        <Copy size={14} /> Copiar
      </button>
    </div>
  )
}

// ---------------------------------------------------------------- Paso 1
function PasoDatos({ cuenta, profile, user, alTerminar }) {
  const [f, setF] = useState({
    nombre: cuenta?.nombre ?? '', rubro: cuenta?.rubro ?? 'motos', ciudad: cuenta?.ciudad ?? '', telefono: cuenta?.telefono ?? '',
    tuNombre: profile?.full_name ?? user?.user_metadata?.full_name ?? '',
  })
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const cambiar = (k) => (e) => setF({ ...f, [k]: e.target.value })

  async function guardar(e) {
    e.preventDefault()
    const problema = validarDatosCuenta(f)
    if (problema) { setError(problema); return }
    setError('')
    setGuardando(true)
    try {
      if (!profile) {
        const { error: err } = await supabase.rpc('crear_cuenta', {
          p_nombre: f.nombre.trim(), p_rubro: f.rubro, p_ciudad: f.ciudad.trim() || null, p_telefono: f.telefono.trim() || null, p_tu_nombre: f.tuNombre.trim() || null,
        })
        if (err) throw err
      } else {
        const { error: err } = await supabase.from('cuentas').update({
          nombre: f.nombre.trim(), rubro: f.rubro, ciudad: f.ciudad.trim() || null, telefono: f.telefono.trim() || null,
          pasos: { ...(cuenta?.pasos ?? {}), datos: new Date().toISOString() }, updated_at: new Date().toISOString(),
        }).eq('id', cuenta.id)
        if (err) throw err
      }
      await alTerminar()
    } catch (err) {
      setError(/YA_TIENE_CUENTA/.test(err.message) ? 'Tu usuario ya tiene una concesionaria.' : 'No se pudo guardar. Probá de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form onSubmit={guardar} className="alta-form" noValidate>
      {error && <div className="alta-error" role="alert">{error}</div>}
      <label className="alta-campo">
        <span>Nombre de la concesionaria</span>
        <input value={f.nombre} onChange={cambiar('nombre')} placeholder="Autos del Sur" autoFocus />
      </label>
      <div className="alta-campo">
        <span>¿Qué vendés?</span>
        <div className="alta-chips" role="radiogroup">
          {RUBROS.map((r) => (
            <button type="button" key={r.valor} role="radio" aria-checked={f.rubro === r.valor}
              className={`alta-chip${f.rubro === r.valor ? ' activa' : ''}`} onClick={() => setF({ ...f, rubro: r.valor })}>{r.texto}</button>
          ))}
        </div>
      </div>
      <div className="alta-fila">
        <label className="alta-campo">
          <span>Ciudad</span>
          <input value={f.ciudad} onChange={cambiar('ciudad')} placeholder="Río Cuarto" />
          <small>Se usa para apuntar las campañas a tu zona.</small>
        </label>
        <label className="alta-campo">
          <span>WhatsApp de ventas</span>
          <input value={f.telefono} onChange={cambiar('telefono')} inputMode="tel" placeholder="358 444 1234" />
        </label>
      </div>
      {!profile && (
        <label className="alta-campo">
          <span>Tu nombre</span>
          <input value={f.tuNombre} onChange={cambiar('tuNombre')} placeholder="Laura Gómez" />
          <small>Vas a ser el administrador. Los vendedores los sumás después.</small>
        </label>
      )}
      <div className="alta-acciones">
        <button className="alta-btn alta-btn-primario" disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar y seguir'} <ChevronRight size={16} /></button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------- Paso 2
function PasoMeta({ conexion, alRecargar, alTerminar, alSaltar }) {
  const datos = conexion?.estado === 'conectada' ? conexion.datos ?? {} : {}
  const cuentas = datos.cuentas_publicitarias ?? []
  const paginas = datos.paginas ?? []
  const [e, setE] = useState(() => ({
    cuenta_publicitaria: datos.eleccion?.cuenta_publicitaria ?? cuentas.find((c) => c.activa)?.id ?? cuentas[0]?.id ?? '',
    pagina: datos.eleccion?.pagina ?? paginas[0]?.id ?? '',
  }))
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const pagina = paginas.find((p) => p.id === e.pagina)

  function irAFacebook() {
    const estado = nuevoEstadoOAuth()
    guardarEstadoMeta(estado)
    window.location.assign(urlLoginMeta({ appId: META_APP_ID, configId: META_CONFIG_ID, redirectUri: `${window.location.origin}/conectar/meta`, state: estado }))
  }

  async function guardar() {
    setGuardando(true)
    setError('')
    try {
      await conectar('meta_elegir', { ...e, instagram: pagina?.instagram?.id ?? null })
      await alTerminar()
    } catch (err) {
      setError(err.message)
    } finally {
      setGuardando(false)
    }
  }

  if (!cuentas.length) {
    return (
      <div className="alta-bloque">
        <ul className="alta-lista-check">
          <li><Check size={16} /> Tu cuenta publicitaria, para crear las campañas de la plantilla.</li>
          <li><Check size={16} /> Tu página de Facebook y tu Instagram, para responder y medir de qué anuncio llega cada cliente.</li>
          <li><Check size={16} /> Kyrios no publica ni gasta nada sin que vos lo prendas.</li>
        </ul>
        {metaHabilitado() ? (
          <button type="button" className="alta-btn alta-btn-meta" onClick={irAFacebook}><Facebook size={18} /> Conectar con Facebook</button>
        ) : (
          <div className="alta-aviso">La conexión directa con Meta se está habilitando. Podés seguir y conectarla después desde Conexiones, en el menú de Administración.</div>
        )}
        <div className="alta-acciones">
          <button type="button" className="alta-btn alta-btn-texto" onClick={alSaltar}>Lo hago después</button>
        </div>
      </div>
    )
  }

  return (
    <div className="alta-bloque">
      <div className="alta-conectado"><Check size={16} /> Conectado como <b>{datos.usuario?.nombre || 'tu usuario'}</b></div>
      {error && <div className="alta-error" role="alert">{error}</div>}
      <label className="alta-campo">
        <span>Cuenta publicitaria</span>
        <select value={e.cuenta_publicitaria} onChange={(ev) => setE({ ...e, cuenta_publicitaria: ev.target.value })}>
          {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre} · {c.moneda}{c.activa ? '' : ' (inactiva)'}</option>)}
        </select>
      </label>
      <label className="alta-campo">
        <span>Página de Facebook</span>
        <select value={e.pagina} onChange={(ev) => setE({ ...e, pagina: ev.target.value })}>
          {paginas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
        <small>{pagina?.instagram ? `Instagram unido: @${pagina.instagram.usuario}` : 'Esta página no tiene un Instagram profesional unido.'}</small>
      </label>
      <div className="alta-acciones">
        <button type="button" className="alta-btn alta-btn-texto" onClick={() => conectar('desconectar', { proveedor: 'meta' }).then(alRecargar)}>Usar otra cuenta</button>
        <button type="button" className="alta-btn alta-btn-primario" disabled={guardando || !e.cuenta_publicitaria || !e.pagina} onClick={guardar}>
          {guardando ? 'Guardando…' : 'Guardar y seguir'} <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Paso 3
function PasoSendPulse({ conexion, alRecargar, alTerminar, alSaltar }) {
  const datos = conexion?.estado === 'conectada' ? conexion.datos ?? {} : {}
  const bots = datos.bots ?? []
  const [cred, setCred] = useState({ id: '', secreto: '' })
  const [elegidos, setElegidos] = useState(() => new Set(datos.bots_elegidos?.length ? datos.bots_elegidos : bots.map((b) => b.id)))
  const [error, setError] = useState('')
  const [trabajando, setTrabajando] = useState(false)

  useEffect(() => { if (bots.length && !elegidos.size) setElegidos(new Set(bots.map((b) => b.id))) }, [bots.length]) // eslint-disable-line react-hooks/exhaustive-deps

  async function correr(fn) {
    setTrabajando(true)
    setError('')
    try { await fn() } catch (err) { setError(err.message) } finally { setTrabajando(false) }
  }

  if (!bots.length) {
    return (
      <div className="alta-bloque">
        <p className="alta-texto">Pegá las claves de la API de SendPulse. Las encontrás en <b>SendPulse → Configuración de la cuenta → API</b> (activá “REST API” si está apagado).</p>
        {error && <div className="alta-error" role="alert">{error}</div>}
        <div className="alta-fila">
          <label className="alta-campo">
            <span>ID</span>
            <input value={cred.id} onChange={(e) => setCred({ ...cred, id: e.target.value.trim() })} autoComplete="off" spellCheck={false} />
          </label>
          <label className="alta-campo">
            <span>Secret</span>
            <input type="password" value={cred.secreto} onChange={(e) => setCred({ ...cred, secreto: e.target.value.trim() })} autoComplete="off" />
          </label>
        </div>
        <div className="alta-acciones">
          <button type="button" className="alta-btn alta-btn-texto" onClick={alSaltar}>Lo hago después</button>
          <button type="button" className="alta-btn alta-btn-primario" disabled={trabajando || !cred.id || !cred.secreto}
            onClick={() => correr(async () => { await conectar('sendpulse_conectar', cred); await alRecargar() })}>
            {trabajando ? 'Conectando…' : 'Conectar SendPulse'}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="alta-bloque">
      <div className="alta-conectado"><Check size={16} /> SendPulse conectado. Elegí los bots que atienden a tus clientes.</div>
      {error && <div className="alta-error" role="alert">{error}</div>}
      <div className="alta-bots">
        {bots.map((b) => (
          <label key={b.id} className={`alta-bot${elegidos.has(b.id) ? ' activa' : ''}`}>
            <input type="checkbox" checked={elegidos.has(b.id)} onChange={() => {
              const n = new Set(elegidos)
              if (n.has(b.id)) n.delete(b.id); else n.add(b.id)
              setElegidos(n)
            }} />
            <span className={`alta-canal alta-canal-${b.canal}`}>{CANALES_BOT[b.canal] ?? b.canal}</span>
            <b>{b.nombre}</b>
          </label>
        ))}
      </div>
      <div className="alta-acciones">
        <button type="button" className="alta-btn alta-btn-texto" onClick={() => conectar('desconectar', { proveedor: 'sendpulse' }).then(alRecargar)}>Usar otra cuenta</button>
        <button type="button" className="alta-btn alta-btn-primario" disabled={trabajando || !elegidos.size}
          onClick={() => correr(async () => { await conectar('sendpulse_elegir', { bots: [...elegidos] }); await alTerminar() })}>
          {trabajando ? 'Guardando…' : 'Guardar y seguir'} <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Paso 4
function PasoPlantilla({ cuenta, plantillas, aplicadas, conexiones, alRecargar, alTerminar }) {
  const { addToast } = useToast()
  const [clave, setClave] = useState('')
  const [presupuesto, setPresupuesto] = useState('10.000')
  const [creando, setCreando] = useState(false)
  const [terminando, setTerminando] = useState(false)
  const [error, setError] = useState('')
  const flujo = plantillas.find((p) => p.tipo === 'sendpulse_flujo' && p.datos?.canal === 'whatsapp') ?? plantillas.find((p) => p.tipo === 'sendpulse_flujo')
  const campana = plantillas.find((p) => p.tipo === 'meta_campana')
  const estadoDe = (id) => aplicadas.find((a) => a.plantilla_id === id)
  const metaLista = Boolean(conexiones.meta?.datos?.eleccion?.cuenta_publicitaria)

  useEffect(() => { supabase.rpc('kyrios_clave_entrada').then(({ data }) => setClave(data ?? '')) }, [])

  async function marcarFlujo() {
    const { error: err } = await supabase.from('cuenta_plantillas').upsert({ plantilla_id: flujo.id, estado: 'lista', updated_at: new Date().toISOString() })
    if (err) addToast('No se pudo guardar', 'error'); else await alRecargar()
  }

  async function crearCampana() {
    const monto = leerPresupuesto(presupuesto)
    if (!monto) { setError('Escribí el presupuesto diario'); return }
    setCreando(true)
    setError('')
    try {
      await conectar('meta_campana', { plantilla_id: campana.id, presupuesto: monto })
      await alRecargar()
    } catch (err) {
      setError(err.message)
    } finally {
      setCreando(false)
    }
  }

  async function entrar() {
    setTerminando(true)
    try {
      await supabase.from('cuentas').update({ pasos: { ...(cuenta?.pasos ?? {}), plantilla: new Date().toISOString() } }).eq('id', cuenta.id)
      await supabase.rpc('kyrios_terminar_alta')
      await alTerminar()
    } finally {
      setTerminando(false)
    }
  }

  const hechaCampana = campana && estadoDe(campana.id)?.detalle
  return (
    <div className="alta-bloque">
      {flujo && (
        <section className="alta-plantilla">
          <header>
            <MessageCircle size={20} />
            <div><h3>{flujo.nombre}</h3><p>{flujo.descripcion}</p></div>
            {estadoDe(flujo.id)?.estado === 'lista' && <span className="alta-listo"><Check size={14} /> Listo</span>}
          </header>
          {flujo.datos?.pasos?.length > 0 && <div className="alta-recorrido">{flujo.datos.pasos.map((p, i) => <span key={p}>{i + 1}. {p}</span>)}</div>}
          <ol className="alta-instrucciones">
            <li>
              {flujo.datos?.link_compartir
                ? <>Abrí el flujo y tocá <b>“Copiar a mi cuenta”</b>. <a className="alta-link" href={flujo.datos.link_compartir} target="_blank" rel="noreferrer">Abrir flujo <ExternalLink size={13} /></a></>
                : <>El equipo de Kyrios te comparte el flujo listo para copiar a tu SendPulse.</>}
              <small>SendPulse pide plan Standard o superior para copiar flujos.</small>
            </li>
            <li>En el bloque <b>“Enviar a Kyrios”</b> pegá esta dirección:<Copiable texto={urlEntrada(SUPABASE_URL, clave)} etiqueta="Dirección" /></li>
            <li>Elegí cuándo arranca: <b>“Cuando un cliente escribe por primera vez”</b> (los flujos copiados vienen sin disparador).</li>
          </ol>
          {estadoDe(flujo.id)?.estado !== 'lista' && <button type="button" className="alta-btn" onClick={marcarFlujo}><Check size={15} /> Ya lo importé</button>}
        </section>
      )}

      {campana && (
        <section className="alta-plantilla">
          <header>
            <Megaphone size={20} />
            <div><h3>{campana.nombre}</h3><p>{campana.descripcion}</p></div>
            {hechaCampana && !hechaCampana.aviso && <span className="alta-listo"><Check size={14} /> Creada</span>}
          </header>
          {error && <div className="alta-error" role="alert">{error}</div>}
          {hechaCampana ? (
            <div className="alta-resultado">
              {hechaCampana.aviso && <div className="alta-aviso">La campaña quedó creada, pero falta terminar el conjunto: {hechaCampana.aviso}</div>}
              {hechaCampana.texto_sugerido && <p className="alta-texto">Texto sugerido: “{hechaCampana.texto_sugerido}”</p>}
              <a className="alta-btn" href={hechaCampana.link} target="_blank" rel="noreferrer">Abrir en el Administrador de anuncios <ExternalLink size={14} /></a>
            </div>
          ) : metaLista ? (
            <div className="alta-fila alta-fila-abajo">
              <label className="alta-campo">
                <span>Presupuesto por día (ARS)</span>
                <input value={presupuesto} onChange={(e) => setPresupuesto(e.target.value)} inputMode="numeric" />
              </label>
              <button type="button" className="alta-btn alta-btn-primario" onClick={crearCampana} disabled={creando}>
                {creando ? 'Creando…' : 'Crear campaña pausada'}
              </button>
            </div>
          ) : (
            <div className="alta-aviso">Conectá Facebook en el paso 2 para crear la campaña desde acá.</div>
          )}
        </section>
      )}

      <div className="alta-acciones">
        <button type="button" className="alta-btn alta-btn-primario" onClick={entrar} disabled={terminando}>
          {terminando ? 'Entrando…' : 'Entrar a Kyrios'} <ChevronRight size={16} />
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Asistente
export default function AltaPage() {
  const { user, profile, cuenta, isAdmin, recargarPerfil, logout } = useAuth()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const [conexiones, setConexiones] = useState({})
  const [plantillas, setPlantillas] = useState([])
  const [aplicadas, setAplicadas] = useState([])

  const inicial = useMemo(() => {
    const pedido = PASOS_ALTA.findIndex((p) => p.clave === params.get('paso'))
    return pedido >= 0 && profile ? pedido : profile ? pasoActual(cuenta) : 0
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [paso, setPaso] = useState(inicial)

  const cargar = useCallback(async () => {
    if (!profile) return
    const [c, p, a] = await Promise.all([
      supabase.from('cuenta_conexiones').select('proveedor, estado, datos'),
      supabase.from('plantillas').select('*').order('orden'),
      supabase.from('cuenta_plantillas').select('plantilla_id, estado, detalle'),
    ])
    setConexiones(Object.fromEntries((c.data ?? []).map((x) => [x.proveedor, x])))
    setPlantillas((p.data ?? []).filter((x) => !x.rubros || x.rubros.includes(cuenta?.rubro ?? 'motos')))
    setAplicadas(a.data ?? [])
  }, [profile, cuenta?.rubro])

  useEffect(() => { cargar() }, [cargar])

  const recargar = async () => { await recargarPerfil(); await cargar() }
  const siguiente = async () => { await recargar(); setPaso((n) => Math.min(n + 1, PASOS_ALTA.length - 1)) }
  const hechos = cuenta?.pasos ?? {}

  if (profile && !isAdmin) {
    return (
      <div className="alta-auth">
        <div className="alta-auth-card alta-auth-centro">
          <LogoIcono tam={44} />
          <h1>Tu concesionaria se está configurando</h1>
          <p className="alta-auth-sub">El administrador está conectando Meta y WhatsApp. Mientras tanto ya podés usar el CRM.</p>
          <button className="alta-btn alta-btn-primario" onClick={() => navigate('/')}>Entrar</button>
        </div>
      </div>
    )
  }

  const P = PASOS_ALTA[paso]
  // Cuenta ya en marcha: el admin entró desde "Conexiones", no está empezando de cero.
  const activa = cuenta?.estado === 'activa'
  return (
    <div className="alta-pagina">
      <aside className="alta-lado">
        <div className="alta-marca"><LogoIcono tam={32} /><span>kyrios</span></div>
        <div className="alta-lado-cuerpo">
          <p className="alta-lado-titulo">{activa ? `Conexiones de ${cuenta.nombre}` : cuenta?.nombre ? `Configurando ${cuenta.nombre}` : 'Configurá tu concesionaria'}</p>
          <ol className="alta-pasos">
            {PASOS_ALTA.map((p, i) => {
              const Icono = ICONOS[p.clave]
              const hecho = Boolean(hechos[p.clave])
              const puede = Boolean(profile) && (hecho || i <= pasoActual(cuenta))
              return (
                <li key={p.clave}>
                  <button type="button" className={`alta-paso${i === paso ? ' actual' : ''}${hecho ? ' hecho' : ''}`} disabled={!puede} onClick={() => setPaso(i)}>
                    <span className="alta-paso-icono">{hecho ? <Check size={16} /> : <Icono size={16} />}</span>
                    <span><small>Paso {i + 1}</small>{p.titulo}</span>
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
        {activa
          ? <button type="button" className="alta-salir" onClick={() => navigate('/')}><ChevronRight size={15} style={{ transform: 'rotate(180deg)' }} /> Volver al CRM</button>
          : <button type="button" className="alta-salir" onClick={logout}><LogOut size={15} /> Salir</button>}
      </aside>

      <main className="alta-principal">
        <div className="alta-progreso" aria-hidden><span style={{ width: `${((paso + 1) / PASOS_ALTA.length) * 100}%` }} /></div>
        <div className="alta-contenido">
          {!activa && <p className="alta-contador">Paso {paso + 1} de {PASOS_ALTA.length}</p>}
          <h1>{P.titulo}</h1>
          <p className="alta-bajada">
            {{
              datos: 'Con esto armamos tu CRM y las plantillas a medida.',
              meta: 'Conectá tu cuenta publicitaria para lanzar campañas y saber de qué anuncio llega cada cliente.',
              sendpulse: 'Tu bot de WhatsApp e Instagram manda cada interesado directo al CRM.',
              plantilla: 'El bot y la campaña ya vienen armados: solo los activás.',
            }[P.clave]}
          </p>
          {P.clave === 'datos' && <PasoDatos cuenta={cuenta} profile={profile} user={user} alTerminar={siguiente} />}
          {P.clave === 'meta' && <PasoMeta key={JSON.stringify(conexiones.meta?.datos?.eleccion ?? conexiones.meta?.estado ?? '')} conexion={conexiones.meta} alRecargar={cargar} alTerminar={siguiente} alSaltar={() => setPaso(2)} />}
          {P.clave === 'sendpulse' && <PasoSendPulse key={conexiones.sendpulse?.estado ?? 'x'} conexion={conexiones.sendpulse} alRecargar={cargar} alTerminar={siguiente} alSaltar={() => setPaso(3)} />}
          {P.clave === 'plantilla' && (
            <PasoPlantilla cuenta={cuenta} plantillas={plantillas} aplicadas={aplicadas} conexiones={conexiones} alRecargar={cargar}
              alTerminar={async () => { await recargarPerfil(); navigate('/', { replace: true }) }} />
          )}
        </div>
      </main>
    </div>
  )
}
