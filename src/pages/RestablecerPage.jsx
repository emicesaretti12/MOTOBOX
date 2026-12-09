import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AccesoMarco, { CampoClave } from '../components/acceso/AccesoMarco'
import { useValidacion, ErrorCampo } from '../components/acceso/validacion'
import { useAuth } from '../contexts/AuthContext'

// Llega desde el enlace del email de "¿La olvidaste?": Supabase ya abrió una sesión de recuperación.
export default function RestablecerPage() {
  const { user, loading, cambiarClave } = useAuth()
  const navigate = useNavigate()
  const formRef = useRef(null)
  const [password, setPassword] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState('')
  useValidacion(formRef, Boolean(user))

  async function guardar(e) {
    e.preventDefault()
    setEnviando(true)
    setError('')
    try {
      await cambiarClave(password)
      navigate('/', { replace: true })
    } catch (err) {
      setError(/different|same/i.test(err?.message ?? '') ? 'La contraseña nueva tiene que ser distinta de la anterior.' : 'No se pudo guardar la contraseña. Probá de nuevo.')
    } finally {
      setEnviando(false)
    }
  }

  if (loading) return <AccesoMarco><p className="acc-texto">Abriendo el enlace…</p></AccesoMarco>

  if (!user) {
    return (
      <AccesoMarco>
        <h1 className="acc-titulo">El enlace venció</h1>
        <p className="acc-bajada">Los enlaces para cambiar la contraseña sirven una sola vez y por un rato. Pedí uno nuevo desde la pantalla de inicio de sesión.</p>
        <Link className="acc-boton" to="/login">Volver a iniciar sesión</Link>
      </AccesoMarco>
    )
  }

  return (
    <AccesoMarco>
      <h1 className="acc-titulo">Creá una contraseña nueva</h1>
      <p className="acc-bajada">Para {user.email}. Después entrás directo a Kyrios.</p>
      <form ref={formRef} className="acc-form" onSubmit={guardar}>
        {error && <p className="acc-alerta" role="alert">{error}</p>}
        <CampoClave
          id="new-password"
          nombre="new-password"
          etiqueta="Contraseña nueva"
          autoComplete="new-password"
          minLength={8}
          enterKeyHint="done"
          pista="Mínimo 8 caracteres. El navegador te puede sugerir una segura."
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={<ErrorCampo id="new-password-error">Usá al menos 8 caracteres.</ErrorCampo>}
        />
        <button type="submit" className="acc-boton" disabled={enviando} aria-busy={enviando}>
          {enviando ? <><span className="acc-girando" aria-hidden="true" />Guardando…</> : 'Guardar contraseña'}
        </button>
      </form>
    </AccesoMarco>
  )
}
