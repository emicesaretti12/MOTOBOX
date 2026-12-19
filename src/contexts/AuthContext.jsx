import { createContext, useContext, useState, useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { emailDeUsuario } from '../lib/cuenta'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [profile, setProfile] = useState(null)
  const [cuenta, setCuenta] = useState(null)
  const [loading, setLoading] = useState(true)
  // true cuando no se pudo leer el perfil (red caída, error de la base). No es lo mismo que "no tiene perfil".
  const [perfilError, setPerfilError] = useState(false)
  // Usuario cuyo perfil ya está cargado: un token renovado o volver a la pestaña no vuelve a "cargar".
  const perfilDe = useRef(null)

  useEffect(() => {
    let vivo = true

    function alCambiarSesion(session) {
      const u = session?.user ?? null
      setUser(u)
      if (!u) {
        perfilDe.current = null
        setProfile(null)
        setCuenta(null)
        setPerfilError(false)
        setLoading(false)
        return
      }
      // Usuario nuevo en esta pestaña (login recién hecho): hasta tener el perfil, se muestra "cargando".
      // Si no, el login veía user sin perfil y mandaba al alta a gente que ya tiene cuenta.
      const yaCargado = perfilDe.current === u.id
      if (!yaCargado) setLoading(true)
      // Supabase pide no llamar a la base adentro de onAuthStateChange (puede trabarse): se difiere.
      setTimeout(() => { if (vivo) fetchProfile(u.id, { silencioso: yaCargado }) }, 0)
    }

    supabase.auth.getSession().then(({ data: { session } }) => alCambiarSesion(session))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento, session) => {
      if (evento === 'INITIAL_SESSION') return // ya lo cubre getSession()
      alCambiarSesion(session)
    })

    return () => {
      vivo = false
      subscription.unsubscribe()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function leerPerfil(userId) {
    let { data, error } = await supabase.from('profiles').select('*, cuenta:cuentas(*)').eq('id', userId).maybeSingle()
    // Base sin la tabla de cuentas (antes de la migración 038): solo el perfil, como siempre.
    if (error) ({ data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle())
    if (error) throw error
    return data
  }

  // Perfil + cuenta (concesionaria). Un usuario recién registrado no tiene perfil hasta crear su cuenta.
  // Si la lectura falla se reintenta, y si sigue fallando se conserva lo que ya había: nunca se trata
  // un error como "usuario sin concesionaria".
  async function fetchProfile(userId, { silencioso = false } = {}) {
    try {
      let data
      try {
        data = await leerPerfil(userId)
      } catch {
        await new Promise((r) => setTimeout(r, 800))
        data = await leerPerfil(userId)
      }
      const { cuenta: c = null, ...perfil } = data ?? {}
      setProfile(data ? perfil : null)
      setCuenta(c)
      setPerfilError(false)
      perfilDe.current = userId
    } catch (err) {
      console.error('Error fetching profile:', err)
      // Con el perfil ya cargado (renovación de token sin red) se sigue trabajando con el de antes.
      if (!silencioso) setPerfilError(true)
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
    if (session?.user) await fetchProfile(session.user.id, { silencioso: perfilDe.current === session.user.id })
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
    perfilDe.current = null
    setUser(null)
    setProfile(null)
    setCuenta(null)
    setPerfilError(false)
  }

  const value = {
    user,
    profile,
    cuenta,
    loading,
    perfilError,
    loginWithDNI,
    registrarse,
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
