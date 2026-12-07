import { useState } from 'react'
import { Link } from 'react-router-dom'
import { LogoIcono } from '../components/Logo'
import { useAuth } from '../contexts/AuthContext'
import '../alta.css'
import { isValidDNI, isValidPassword, getErrorMessage } from '../lib/utils'

export default function LoginPage() {
  const [dni, setDni] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const { loginWithDNI } = useAuth()

  function validateForm() {
    if (!dni.trim()) {
      setError('Ingresá tu email o tu DNI')
      return false
    }
    // Los dueños entran con email; los vendedores, con su DNI.
    if (!dni.includes('@') && !isValidDNI(dni)) {
      setError('DNI inválido (debe tener 7-8 dígitos)')
      return false
    }
    if (!password) {
      setError('Por favor ingresa tu contraseña')
      return false
    }
    if (!isValidPassword(password)) {
      setError('La contraseña debe tener al menos 6 caracteres')
      return false
    }
    return true
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    
    if (!validateForm()) {
      return
    }
    
    setLoading(true)
    try {
      await loginWithDNI(dni.trim(), password)
    } catch (err) {
      const errorMsg = getErrorMessage(err)
      setError(errorMsg === err.message ? (/confirm/i.test(err.message) ? 'Confirmá tu email antes de entrar (revisá tu casilla)' : 'Usuario o contraseña incorrectos') : errorMsg)
      console.error('Login error:', err)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-page">
      {/* Background animated shapes */}
      <div className="login-bg">
        <div className="login-bg-shape login-bg-shape-1"></div>
        <div className="login-bg-shape login-bg-shape-2"></div>
        <div className="login-bg-shape login-bg-shape-3"></div>
      </div>

      <div className="login-card">
        {/* Brand header */}
        <div className="login-brand">
          <LogoIcono tam={56} />
          <h1 className="login-brand-name">kyrios</h1>
          <p className="login-brand-sub">CRM para concesionarias</p>
        </div>

        {/* Divider */}
        <div className="login-divider"></div>

        {/* Form */}
        <form className="login-form" onSubmit={handleSubmit}>
          {error && (
            <div className="login-error">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <line x1="15" y1="9" x2="9" y2="15"/>
                <line x1="9" y1="9" x2="15" y2="15"/>
              </svg>
              {error}
            </div>
          )}

          <div className="login-field">
            <label htmlFor="login-dni">Email o DNI</label>
            <div className="login-input-wrap">
              <svg className="login-input-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                <circle cx="12" cy="7" r="4"/>
              </svg>
              <input
                id="login-dni"
                type="text"
                placeholder="tu@email.com o tu DNI"
                value={dni}
                onChange={(e) => setDni(e.target.value)}
                required
                autoFocus
                autoComplete="username"
              />
            </div>
          </div>

          <div className="login-field">
            <label htmlFor="login-pass">Contraseña</label>
            <div className="login-input-wrap">
              <svg className="login-input-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
                <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
              </svg>
              <input
                id="login-pass"
                type={showPassword ? 'text' : 'password'}
                placeholder="Ingresá tu contraseña"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
              <button
                type="button"
                className="login-toggle-pass"
                onClick={() => setShowPassword(!showPassword)}
                tabIndex={-1}
              >
                {showPassword ? (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
                    <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                    <line x1="1" y1="1" x2="23" y2="23"/>
                  </svg>
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                    <circle cx="12" cy="12" r="3"/>
                  </svg>
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="login-submit"
            disabled={loading}
          >
            {loading ? (
              <>
                <div className="login-spinner"></div>
                Ingresando...
              </>
            ) : (
              'Ingresar'
            )}
          </button>
        </form>

        <p className="login-alta">¿Tu concesionaria todavía no usa Kyrios? <Link to="/registro">Creá tu cuenta</Link></p>

        <div className="login-footer">
          <p>Kyrios by SEN &copy; {new Date().getFullYear()}</p>
        </div>
      </div>
    </div>
  )
}
