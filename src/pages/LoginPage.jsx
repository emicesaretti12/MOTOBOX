import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import AccesoMarco, { CampoClave } from '../components/acceso/AccesoMarco'
import { useValidacion, ErrorCampo } from '../components/acceso/validacion'
import { useAuth } from '../contexts/AuthContext'

// Email, o DNI de 7 u 8 números (con o sin puntos). `pattern` compara el texto entero.
const PATRON_USUARIO = '[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,}|\\d{7,8}|\\d{1,2}\\.\\d{3}\\.\\d{3}'

function mensajeDeError(err) {
  const m = String(err?.message ?? '')
  if (/confirm/i.test(m)) return 'Confirmá tu email antes de entrar. Te mandamos un enlace cuando creaste la cuenta.'
  if (/fetch|network|Failed to/i.test(m)) return 'No hay conexión con Kyrios. Revisá internet y probá de nuevo.'
  if (/rate|too many/i.test(m)) return 'Hubo demasiados intentos seguidos. Esperá un minuto y probá de nuevo.'
  return 'El email, DNI o contraseña no coinciden.'
}

export default function LoginPage() {
  const { loginWithDNI } = useAuth()
  const formRef = useRef(null)
  const [usuario, setUsuario] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  useValidacion(formRef)

  async function entrar(e) {
    e.preventDefault()
    setError('')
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
        {error && <p id="login-alerta" className="acc-alerta" role="alert">{error}</p>}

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
          error={<ErrorCampo id="current-password-error">Escribí tu contraseña.</ErrorCampo>}
        />

        <button type="submit" className="acc-boton" disabled={enviando} aria-busy={enviando}>
          {enviando ? <><span className="acc-girando" aria-hidden="true" />Iniciando sesión…</> : 'Iniciar sesión'}
        </button>
      </form>

      <p className="acc-otra">¿Tu concesionaria todavía no usa Kyrios? <Link to="/registro">Probalo gratis 14 días</Link></p>
    </AccesoMarco>
  )
}
