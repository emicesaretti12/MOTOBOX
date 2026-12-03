import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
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

function ProtectedRoute({ children, adminOnly = false }) {
  const { user, profile, loading } = useAuth()

  if (loading) {
    return (
      <div className="spinner-overlay" style={{ minHeight: '100vh' }}>
        <div className="spinner" />
      </div>
    )
  }

  if (!user || !profile) {
    return <Navigate to="/login" replace />
  }

  if (adminOnly && profile.role !== 'admin') {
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

function PublicRoute({ children }) {
  const { user, profile, loading } = useAuth()

  if (loading) {
    return (
      <div className="spinner-overlay" style={{ minHeight: '100vh' }}>
        <div className="spinner" />
      </div>
    )
  }

  if (user && profile) {
    return <Navigate to="/" replace />
  }

  return children
}

function AppRoutes() {
  // En el celular se usa una app aparte, hecha para el dedo; la versión de escritorio queda igual.
  const movil = useEsMovil()
  if (movil) {
    return (
      <Routes>
        <Route path="/login" element={<PublicRoute><LoginPage /></PublicRoute>} />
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
