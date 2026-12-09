import { useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AccesoMarco, { CampoClave } from '../components/acceso/AccesoMarco'
import { useValidacion, ErrorCampo } from '../components/acceso/validacion'
import { useAuth } from '../contexts/AuthContext'

export default function RegistroPage() {
  const { registrarse } = useAuth()
  const navigate = useNavigate()
  const formRef = useRef(null)
  const [f, setF] = useState({ nombre: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [revisarMail, setRevisarMail] = useState(false)
  const cambiar = (k) => (e) => setF({ ...f, [k]: e.target.value })
  useValidacion(formRef, revisarMail)

  async function crear(e) {
    e.preventDefault()
    setError('')
    setEnviando(true)
    try {
      const r = await registrarse({ ...f, nombre: f.nombre.trim() })
      if (r.session) navigate('/bienvenida', { replace: true })
      else setRevisarMail(true)
    } catch (err) {
      setError(/registered|already/i.test(err?.message ?? '') ? 'Ese email ya tiene una cuenta en Kyrios. Iniciá sesión con él.' : 'No se pudo crear la cuenta. Probá de nuevo.')
    } finally {
      setEnviando(false)
    }
  }

  if (revisarMail) {
    return (
      <AccesoMarco>
        <h1 className="acc-titulo">Revisá tu email</h1>
        <p className="acc-bajada" role="status">Te mandamos un enlace a <b>{f.email.trim()}</b>. Abrilo para confirmar la cuenta y seguir con la configuración de tu concesionaria.</p>
        <p className="acc-otra">¿No te llegó? Mirá en spam o promociones. <Link to="/login">Volver a iniciar sesión</Link></p>
      </AccesoMarco>
    )
  }

  return (
    <AccesoMarco>
      <h1 className="acc-titulo">Probá Kyrios gratis 14 días</h1>
      <p className="acc-bajada">Creá la cuenta de tu concesionaria. No pedimos tarjeta.</p>

      <form ref={formRef} className="acc-form" onSubmit={crear}>
        {error && <p className="acc-alerta" role="alert">{error}</p>}

        <div className="acc-campo">
          <label htmlFor="nombre">Tu nombre</label>
          <input id="nombre" name="name" type="text" autoComplete="name" required minLength={2} enterKeyHint="next"
            value={f.nombre} onChange={cambiar('nombre')} data-error="nombre-error" />
          <ErrorCampo id="nombre-error">Escribí tu nombre.</ErrorCampo>
        </div>

        <div className="acc-campo">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" autoComplete="username" spellCheck={false} required enterKeyHint="next"
            value={f.email} onChange={cambiar('email')} data-error="email-error" />
          <ErrorCampo id="email-error">Escribí un email con el formato nombre@concesionaria.com.</ErrorCampo>
        </div>

        <CampoClave
          id="new-password"
          nombre="new-password"
          autoComplete="new-password"
          minLength={8}
          enterKeyHint="done"
          pista="Mínimo 8 caracteres."
          value={f.password}
          onChange={cambiar('password')}
          error={<ErrorCampo id="new-password-error">Usá al menos 8 caracteres.</ErrorCampo>}
        />

        <button type="submit" className="acc-boton" disabled={enviando} aria-busy={enviando}>
          {enviando ? <><span className="acc-girando" aria-hidden="true" />Creando la cuenta…</> : 'Crear cuenta'}
        </button>
      </form>

      <p className="acc-otra">¿Ya usás Kyrios? <Link to="/login">Iniciá sesión</Link></p>
    </AccesoMarco>
  )
}
