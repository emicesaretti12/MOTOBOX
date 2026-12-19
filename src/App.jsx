import { useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useSearchParams } from 'react-router-dom'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import { ToastProvider } from './contexts/ToastContext'
import LoginPage from './pages/LoginPage'
import DashboardPage from './pages/DashboardPage'
import InicioPage from './pages/InicioPage'
import HoyPage from './pages/HoyPage'
import AgenteVivoPage from './pages/AgenteVivoPage'
import LeadsPage from './pages/LeadsPage'
import LeadDetailPage from './pages/LeadDetailPage'
import AgendaPage from './pages/AgendaPage'
import UsersPage from './pages/UsersPage'
import VendorMonitorPage from './pages/VendorMonitorPage'
import ProfilePage from './pages/ProfilePage'
import InventoryPage from './pages/InventoryPage'
import UsadosPage from './pages/UsadosPage'
import SalesPage from './pages/SalesPage'
import ClientsPage from './pages/ClientsPage'
import WebSettingsPage from './pages/WebSettingsPage'
import SorteoPage from './pages/SorteoPage'
import VerificacionPage from './pages/VerificacionPage'
import MetricasPage from './pages/MetricasPage'
import Layout from './components/Layout'
import { puedeVerificar } from './lib/verificacion'
import { useEsMovil } from './movil/useEsMovil'
import CalculadoraPage from './pages/CalculadoraPage'
import AppMovil from './movil/AppMovil'
import RegistroPage from './pages/RegistroPage'
import AltaPage from './pages/AltaPage'
import ConectarMetaPage from './pages/ConectarMetaPage'
import { destinoSesion, quedarseEnAlta } from './lib/cuenta'

function Cargando() {
  return (
    <div className="spinner-overlay" style={{ minHeight: '100vh' }}>
      <div className="spinner" />
    </div>
  )
}

// No se pudo leer el perfil (sin conexión o la base no respondió): se ofrece reintentar.
// Antes este caso mandaba al asistente de alta, como si el usuario no tuviera concesionaria.
function ErrorPerfil() {
  const { recargarPerfil, logout } = useAuth()
  const [probando, setProbando] = useState(false)
  async function reintentar() {
    setProbando(true)
    try { await recargarPerfil() } finally { setProbando(false) }
  }
  return (
    <div className="acc-error-pantalla" role="alert">
      <div className="acc-error-tarjeta">
        <h1>No pudimos cargar tu cuenta</h1>
        <p>Revisá la conexión a internet y probá de nuevo. Tus datos están bien.</p>
        <div className="acc-error-acciones">
          <button className="btn btn-primary" onClick={reintentar} disabled={probando}>{probando ? 'Probando…' : 'Reintentar'}</button>
          <button className="btn btn-ghost" onClick={() => logout().catch(() => window.location.assign('/login'))}>Salir</button>
        </div>
      </div>
    </div>
  )
}

function ProtectedRoute({ children, adminOnly = false }) {
  const auth = useAuth()
  const destino = destinoSesion(auth)

  if (destino === 'cargando') return <Cargando />
  if (destino === 'login') return <Navigate to="/login" replace />
  if (destino === 'error') return <ErrorPerfil />
  // Recién registrado (sin concesionaria) o admin que no terminó el alta: al asistente.
  if (destino === 'alta') return <Navigate to="/bienvenida" replace />

  if (adminOnly && auth.profile.role !== 'admin') {
    return <Navigate to="/" replace />
  }

  return children
}

// Cola de verificación de DNI: admin o usuarios con verifica_dni.
function VerificadorRoute({ children }) {
  const { profile } = useAuth()
  if (!puedeVerificar(profile)) return <Navigate to="/" replace />
  return children
}

// Login y registro: quien ya tiene sesión va directo a su CRM (o al alta solo si de verdad no tiene cuenta).
function PublicRoute({ children }) {
  const auth = useAuth()
  const destino = destinoSesion(auth)

  if (destino === 'cargando') return <Cargando />
  if (destino === 'login') return children
  return <Navigate to={destino === 'alta' ? '/bienvenida' : '/'} replace />
}

// Asistente de alta: con sesión, tenga o no concesionaria todavía. Un usuario activo que llega acá
// (link viejo, botón atrás, mail de confirmación) vuelve a su CRM en vez de ver "empezá de cero".
function SesionRoute({ children, alta = false }) {
  const auth = useAuth()
  const [params] = useSearchParams()
  const destino = destinoSesion(auth)
  if (destino === 'cargando') return <Cargando />
  if (destino === 'login') return <Navigate to="/login" replace />
  if (destino === 'error') return <ErrorPerfil />
  if (alta && !quedarseEnAlta({ profile: auth.profile, cuenta: auth.cuenta, pasoPedido: params.get('paso') })) {
    return <Navigate to="/" replace />
  }
  return children
}

const rutasDeAlta = [
  <Route key="registro" path="/registro" element={<PublicRoute><RegistroPage /></PublicRoute>} />,
  <Route key="bienvenida" path="/bienvenida" element={<SesionRoute alta><AltaPage /></SesionRoute>} />,
  <Route key="meta" path="/conectar/meta" element={<SesionRoute><ConectarMetaPage /></SesionRoute>} />,
]

function AppRoutes() {
  // En el celular se usa una app aparte, hecha para el dedo; la versión de escritorio queda igual.
  const movil = useEsMovil()
  if (movil) {
    return (
      <Routes>
        <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
        {rutasDeAlta}
        <Route path="/*" element={<ProtectedRoute><AppMovil /></ProtectedRoute>} />
      </Routes>
    )
  }
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <PublicRoute>
            <LoginPage />
          </PublicRoute>
        }
      />
      {rutasDeAlta}
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <Layout />
          </ProtectedRoute>
        }
      >
        <Route index element={<InicioPage />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="hoy" element={<HoyPage />} />
        <Route path="agente" element={<AgenteVivoPage />} />
        <Route path="leads" element={<LeadsPage />} />
        <Route path="leads/:id" element={<LeadDetailPage />} />
        <Route path="agenda" element={<AgendaPage />} />
        <Route path="perfil" element={<ProfilePage />} />
        <Route path="inventario" element={<InventoryPage />} />
        <Route path="usados" element={<UsadosPage />} />
        <Route path="ventas" element={<SalesPage />} />
        <Route path="clientes" element={<ClientsPage />} />
        <Route path="calculadora" element={<CalculadoraPage />} />
        <Route
          path="verificacion"
          element={
            <VerificadorRoute>
              <VerificacionPage />
            </VerificadorRoute>
          }
        />
        <Route
          path="metricas"
          element={
            <ProtectedRoute adminOnly>
              <MetricasPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="monitor"
          element={
            <ProtectedRoute adminOnly>
              <VendorMonitorPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="usuarios"
          element={
            <ProtectedRoute adminOnly>
              <UsersPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="sorteo"
          element={
            <ProtectedRoute adminOnly>
              <SorteoPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="web-config"
          element={
            <ProtectedRoute adminOnly>
              <WebSettingsPage />
            </ProtectedRoute>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
          <AppRoutes />
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
