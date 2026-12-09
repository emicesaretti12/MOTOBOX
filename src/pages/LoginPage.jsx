import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import AccesoMarco, { CampoClave } from '../components/acceso/AccesoMarco'
import { useValidacion, ErrorCampo } from '../components/acceso/validacion'
import { useAuth } from '../contexts/AuthContext'

// Email, o DNI de 7 u 8 números (con o sin puntos). `pattern` compara el texto entero.
const PATRON_USUARIO = '[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,}|\\d{7,8}|\\d{1,2}\\.\\d{3}\\.\\d{3}'

function mensajeDeError(err) {
  const m = String(err?.message ?? '')
  if (/confirm/i.test(m)) return { texto: 'Confirmá tu email antes de entrar. Te mandamos un enlace cuando creaste la cuenta.' }
  if (/fetch|network|Failed to/i.test(m)) return { texto: 'No hay conexión con Kyrios. Revisá internet y probá de nuevo.' }
  if (/rate|too many/i.test(m)) return { texto: 'Hubo demasiados intentos seguidos. Esperá un minuto y probá de nuevo.' }
  return { texto: 'El email, DNI o contraseña no coinciden.', recuperar: true }
}

// ---------------------------------------------------------------- ¿Olvidaste tu contraseña?
function DialogoRecuperar({ dialogoRef, emailInicial }) {
  const { pedirRestablecer } = useAuth()
  const formRef = useRef(null)
  const [email, setEmail] = useState('')
  const [estado, setEstado] = useState('form') // form | enviando | enviado
  const [error, setError] = useState('')
  useValidacion(formRef, estado === 'enviado')

  useEffect(() => {
    const d = dialogoRef.current
    if (!d) return undefined
    const alAbrir = () => { setEstado('form'); setError(''); setEmail(emailInicial?.includes('@') ? emailInicial : '') }
    // Cierre tocando afuera donde el navegador todavía no soporta closedby="any".
    const alClic = (e) => {
      if ('closedBy' in HTMLDialogElement.prototype || e.target !== d) return
      const r = d.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close()
    }
    d.addEventListener('kyrios:abrir', alAbrir)
    d.addEventListener('click', alClic)
    return () => { d.removeEventListener('kyrios:abrir', alAbrir); d.removeEventListener('click', alClic) }
  }, [dialogoRef, emailInicial])

  async function enviar(e) {
    e.preventDefault()
    setEstado('enviando')
    setError('')
    try {
      await pedirRestablecer(email)
      setEstado('enviado')
    } catch (err) {
      setEstado('form')
      setError(/rate|seconds/i.test(err?.message ?? '') ? 'Ya te mandamos un enlace hace un momento. Esperá un minuto para pedir otro.' : 'No se pudo mandar el enlace. Probá de nuevo.')
    }
  }

  return (
    <dialog ref={dialogoRef} className="acc-dialogo" closedby="any" aria-labelledby="recuperar-titulo">
      <div className="acc-dialogo-cuerpo">
        <h2 id="recuperar-titulo">Restablecé tu contraseña</h2>
        {estado === 'enviado' ? (
          <>
            <p className="acc-texto" role="status">Listo. Si <b>{email.trim()}</b> tiene una cuenta, en unos minutos te llega un enlace para crear una contraseña nueva.</p>
            <form method="dialog" className="acc-dialogo-acciones">
              <button className="acc-boton">Entendido</button>
            </form>
          </>
        ) : (
          <>
            <p className="acc-texto">Si entrás con email, te mandamos un enlace para crear una contraseña nueva.</p>
            <form ref={formRef} onSubmit={enviar} className="acc-form">
              {error && <p className="acc-alerta" role="alert">{error}</p>}
              <div className="acc-campo">
                <label htmlFor="recuperar-email">Email</label>
                <input id="recuperar-email" name="email" type="email" autoComplete="username" spellCheck={false} required
                  value={email} onChange={(e) => setEmail(e.target.value)} enterKeyHint="send" data-error="recuperar-email-error" />
                <ErrorCampo id="recuperar-email-error">Escribí el email con el que entrás, por ejemplo nombre@concesionaria.com.</ErrorCampo>
              </div>
              <button className="acc-boton" disabled={estado === 'enviando'} aria-busy={estado === 'enviando'}>
                {estado === 'enviando' ? <><span className="acc-girando" aria-hidden="true" />Enviando enlace…</> : 'Enviar enlace'}
              </button>
            </form>
            <p className="acc-nota">¿Entrás con DNI? Pedile al administrador de tu concesionaria que te genere una contraseña nueva desde <b>Usuarios</b>.</p>
          </>
        )}
        <form method="dialog">
          <button className="acc-cerrar" aria-label="Cerrar">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </form>
      </div>
    </dialog>
  )
}

// ---------------------------------------------------------------- Iniciar sesión
export default function LoginPage() {
  const { loginWithDNI } = useAuth()
  const formRef = useRef(null)
  const dialogoRef = useRef(null)
  const [usuario, setUsuario] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)
  useValidacion(formRef)

  function abrirRecuperar() {
    const d = dialogoRef.current
    if (!d) return
    d.dispatchEvent(new Event('kyrios:abrir'))
    d.showModal()
  }

  async function entrar(e) {
    e.preventDefault()
    setError(null)
    setEnviando(true)
    try {
      await loginWithDNI(usuario.trim(), password)
    } catch (err) {
      setError(mensajeDeError(err))
    } finally {
      setEnviando(false)
    }
  }

  return (
    <AccesoMarco>
      <h1 className="acc-titulo">Iniciá sesión</h1>
      <p className="acc-bajada">Entrá a tu concesionaria en Kyrios.</p>

      <form ref={formRef} className="acc-form" onSubmit={entrar} aria-describedby={error ? 'login-alerta' : undefined}>
        {error && (
          <div id="login-alerta" className="acc-alerta" role="alert">
            <span>{error.texto}</span>
            {error.recuperar && <button type="button" className="acc-link" onClick={abrirRecuperar}>Restablecer la contraseña</button>}
          </div>
        )}

        <div className="acc-campo">
          <label htmlFor="usuario">Email o DNI</label>
          <p id="usuario-pista" className="acc-pista">Los vendedores entran con su DNI.</p>
          <input
            id="usuario"
            name="username"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            required
            pattern={PATRON_USUARIO}
            value={usuario}
            onChange={(e) => setUsuario(e.target.value)}
            aria-describedby="usuario-pista"
            data-error="usuario-error"
          />
          <ErrorCampo id="usuario-error">Escribí tu email (nombre@concesionaria.com) o tu DNI de 7 u 8 números.</ErrorCampo>
        </div>

        <CampoClave
          id="current-password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          accion={<button type="button" className="acc-link" onClick={abrirRecuperar}>¿La olvidaste?</button>}
          error={<ErrorCampo id="current-password-error">Escribí tu contraseña.</ErrorCampo>}
        />

        <button type="submit" className="acc-boton" disabled={enviando} aria-busy={enviando}>
          {enviando ? <><span className="acc-girando" aria-hidden="true" />Iniciando sesión…</> : 'Iniciar sesión'}
        </button>
      </form>

      <p className="acc-otra">¿Tu concesionaria todavía no usa Kyrios? <Link to="/registro">Probalo gratis 14 días</Link></p>

      <DialogoRecuperar dialogoRef={dialogoRef} emailInicial={usuario} />
    </AccesoMarco>
  )
}
