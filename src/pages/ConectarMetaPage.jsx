import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { LogoIcono } from '../components/Logo'
import { leerVueltaMeta } from '../lib/cuenta'
import { conectar, leerEstadoMeta } from '../lib/conectar'
import '../alta.css'

// Vuelta de Facebook Login for Business: cambia el código por la conexión y vuelve al asistente.
export default function ConectarMetaPage() {
  const { search } = useLocation()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const hecho = useRef(false)

  useEffect(() => {
    if (hecho.current) return // el código de Facebook sirve una sola vez
    hecho.current = true
    const vuelta = leerVueltaMeta(search, leerEstadoMeta())
    if (!vuelta.ok) { setError(vuelta.error); return }
    conectar('meta_codigo', { codigo: vuelta.codigo, redirect_uri: `${window.location.origin}/conectar/meta` })
      .then(() => navigate('/bienvenida?paso=meta', { replace: true }))
      .catch((e) => setError(e.message))
  }, [search, navigate])

  return (
    <div className="alta-auth">
      <div className="alta-auth-card alta-auth-centro">
        <LogoIcono tam={44} />
        {error ? (
          <>
            <h1>No se pudo conectar Facebook</h1>
            <p className="alta-auth-sub">{error}</p>
            <Link className="alta-btn alta-btn-primario" to="/bienvenida?paso=meta">Volver al asistente</Link>
          </>
        ) : (
          <>
            <div className="spinner" />
            <p className="alta-auth-sub">Conectando tu cuenta de Facebook…</p>
          </>
        )}
      </div>
    </div>
  )
}
