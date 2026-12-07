import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { MailCheck } from 'lucide-react'
import { LogoIcono } from '../components/Logo'
import { useAuth } from '../contexts/AuthContext'
import { validarRegistro } from '../lib/cuenta'
import '../alta.css'

export default function RegistroPage() {
  const { registrarse } = useAuth()
  const navigate = useNavigate()
  const [f, setF] = useState({ nombre: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [revisarMail, setRevisarMail] = useState(false)
  const cambiar = (k) => (e) => setF({ ...f, [k]: e.target.value })

  async function enviar(e) {
    e.preventDefault()
    const problema = validarRegistro(f)
    if (problema) { setError(problema); return }
    setError('')
    setEnviando(true)
    try {
      const r = await registrarse(f)
      if (r.session) navigate('/bienvenida', { replace: true })
      else setRevisarMail(true)
    } catch (err) {
      setError(/registered|already/i.test(err.message) ? 'Ese email ya tiene una cuenta. Iniciá sesión.' : 'No se pudo crear la cuenta. Probá de nuevo.')
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="alta-auth">
      <div className="alta-auth-card">
        <div className="alta-auth-marca">
          <LogoIcono tam={44} />
          <span>kyrios</span>
        </div>
        {revisarMail ? (
          <div className="alta-auth-listo">
            <MailCheck size={40} strokeWidth={1.6} />
            <h1>Revisá tu email</h1>
            <p>Te mandamos un enlace a <b>{f.email.trim()}</b>. Abrilo para confirmar la cuenta y seguir con la configuración.</p>
            <Link className="alta-link" to="/login">Volver a iniciar sesión</Link>
          </div>
        ) : (
          <>
            <h1>Creá la cuenta de tu concesionaria</h1>
            <p className="alta-auth-sub">CRM, bot de WhatsApp y campañas de Meta listos en 10 minutos. 14 días de prueba, sin tarjeta.</p>
            <form onSubmit={enviar} className="alta-form" noValidate>
              {error && <div className="alta-error" role="alert">{error}</div>}
              <label className="alta-campo">
                <span>Tu nombre</span>
                <input value={f.nombre} onChange={cambiar('nombre')} autoComplete="name" autoFocus placeholder="Laura Gómez" />
              </label>
              <label className="alta-campo">
                <span>Email</span>
                <input type="email" value={f.email} onChange={cambiar('email')} autoComplete="email" placeholder="laura@tuconcesionaria.com" />
              </label>
              <label className="alta-campo">
                <span>Contraseña</span>
                <input type="password" value={f.password} onChange={cambiar('password')} autoComplete="new-password" placeholder="Mínimo 8 caracteres" />
              </label>
              <button className="alta-btn alta-btn-primario alta-btn-ancho" disabled={enviando}>
                {enviando ? 'Creando…' : 'Crear cuenta'}
              </button>
            </form>
            <p className="alta-auth-pie">¿Ya usás Kyrios? <Link className="alta-link" to="/login">Iniciá sesión</Link></p>
          </>
        )}
      </div>
    </div>
  )
}
