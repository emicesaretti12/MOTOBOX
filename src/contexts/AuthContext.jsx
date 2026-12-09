import { createContext, useContext, useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { emailDeUsuario } from '../lib/cuenta'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [cuenta, setCuenta] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null)
      if (session?.user) {
        fetchProfile(session.user.id)
      } else {
        setLoading(false)
      }
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      if (session?.user) {
        fetchProfile(session.user.id)
      } else {
        setProfile(null)
        setCuenta(null)
        setLoading(false)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  // Perfil + cuenta (concesionaria). Si la base todavía no tiene la tabla de cuentas (antes de la migración 038)
  // se lee solo el perfil, como siempre. Un usuario recién registrado no tiene perfil hasta crear su cuenta.
  async function fetchProfile(userId) {
    try {
      let { data, error } = await supabase.from('profiles').select('*, cuenta:cuentas(*)').eq('id', userId).maybeSingle()
      if (error) ({ data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle())
      if (error) throw error
      const { cuenta: c = null, ...perfil } = data ?? {}
      setProfile(data ? perfil : null)
      setCuenta(c)
    } catch (err) {
      console.error('Error fetching profile:', err)
      setProfile(null)
      setCuenta(null)
    } finally {
      setLoading(false)
    }
  }

  // Pestaña del navegador con el nombre de la concesionaria.
  useEffect(() => {
    document.title = cuenta?.nombre ? `${cuenta.nombre} | Kyrios` : 'Kyrios'
  }, [cuenta?.nombre])

  async function recargarPerfil() {
    const { data: { session } } = await supabase.auth.getSession()
    if (session?.user) await fetchProfile(session.user.id)
  }

  // Vendedores con DNI (como siempre) o dueños con su email.
  async function loginWithDNI(usuario, password) {
    const email = emailDeUsuario(usuario)
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })
    if (error) throw error
    return data
  }

  // Recuperar contraseña (solo quien entra con email: los DNI no reciben correo).
  async function pedirRestablecer(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(String(email).trim().toLowerCase(), {
      redirectTo: `${window.location.origin}/restablecer`,
    })
    if (error) throw error
  }

  async function cambiarClave(password) {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) throw error
  }

  async function registrarse({ nombre, email, password }) {
    const { data, error } = await supabase.auth.signUp({
      email: String(email).trim().toLowerCase(),
      password,
      options: { data: { full_name: String(nombre).trim() }, emailRedirectTo: `${window.location.origin}/bienvenida` },
    })
    if (error) throw error
    return data
  }

  async function logout() {
    const { error } = await supabase.auth.signOut()
    if (error) throw error
    setUser(null)
    setProfile(null)
    setCuenta(null)
  }

  const value = {
    user,
    profile,
    cuenta,
    loading,
    loginWithDNI,
    registrarse,
    pedirRestablecer,
    cambiarClave,
    recargarPerfil,
    logout,
    isAdmin: profile?.role === 'admin',
    isEmpleado: profile?.role === 'empleado',
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
