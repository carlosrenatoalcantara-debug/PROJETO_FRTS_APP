import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import Sidebar from './Sidebar'
import Header from './Header'
import AssisteIA from '../AssisteIA'
import ErrorBoundary from './ErrorBoundary'

export default function Layout() {
  const location = useLocation()
  const { token, loading } = useAuth()
  // Sem sessão o painel não abre: cada tela só mostraria "erro ao carregar"
  // (a API responde 401). Vai ao login e volta para esta mesma tela depois.
  if (loading) return <p className="p-6 text-sm text-slate-500">Carregando…</p>
  if (!token) return <Navigate to={`/login?volta=${encodeURIComponent(location.pathname + location.search)}`} replace />
  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar />
      <div className="flex flex-col flex-1 overflow-hidden">
        <Header />
        <main className="flex-1 overflow-y-auto p-3 md:p-4">
          {/* key={pathname} reseta o ErrorBoundary ao navegar entre rotas
              — assim um crash em /crm não fica "preso" ao mudar para /clientes. */}
          <ErrorBoundary key={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
      <AssisteIA />
    </div>
  )
}
