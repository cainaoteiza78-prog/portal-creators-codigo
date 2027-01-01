import { createHashRouter, Navigate, Outlet, RouterProvider } from 'react-router'
import { Shell } from './components/Shell'
import type { Role } from './data/contract'
import { useRepo } from './data/repo'
import { Acessos } from './pages/adm/Acessos'
import { AdmCalendario } from './pages/adm/Calendario'
import { CreatorDetalhe } from './pages/adm/CreatorDetalhe'
import { Cupons } from './pages/adm/Cupons'
import { Creators } from './pages/adm/Creators'
import { Envios } from './pages/adm/Envios'
import { Mais } from './pages/adm/Mais'
import { Pagamentos } from './pages/adm/Pagamentos'
import { Painel } from './pages/adm/Painel'
import { Login } from './pages/Login'
import { PrimeiroAcesso } from './pages/PrimeiroAcesso'
import { Avisos } from './pages/creator/Avisos'
import { CreatorCalendario } from './pages/creator/Calendario'
import { Inicio } from './pages/creator/Inicio'
import { MeusPagamentos } from './pages/creator/MeusPagamentos'
import { Vendas } from './pages/creator/Vendas'

function Home() {
  const { me } = useRepo()
  if (!me) return <Navigate to="/login" replace />
  if (!me.passwordSet) return <Navigate to="/definir-senha" replace />
  return <Navigate to={me.role === 'adm' ? '/adm' : '/c'} replace />
}

function Only({ roles }: { roles: Role[] }) {
  const { me } = useRepo()
  if (!me) return <Navigate to="/login" replace />
  if (!roles.includes(me.role)) return <Navigate to="/" replace />
  return <Outlet />
}

// Hash router: funciona igual em hospedagem estática e dentro do app nativo.
const router = createHashRouter([
  { path: '/', element: <Home /> },
  { path: '/login', element: <Login /> },
  { path: '/primeiro-acesso', element: <PrimeiroAcesso /> },
  { path: '/definir-senha', element: <PrimeiroAcesso /> },
  {
    element: <Shell />,
    children: [
      {
        path: '/adm',
        element: <Only roles={['adm']} />,
        children: [
          { index: true, element: <Painel /> },
          { path: 'creators', element: <Creators /> },
          { path: 'creators/:id', element: <CreatorDetalhe /> },
          { path: 'cupons', element: <Cupons /> },
          { path: 'calendario', element: <AdmCalendario /> },
          { path: 'pagamentos', element: <Pagamentos /> },
          { path: 'envios', element: <Envios /> },
          { path: 'acessos', element: <Acessos /> },
          { path: 'mais', element: <Mais /> },
        ],
      },
      {
        path: '/c',
        element: <Only roles={['influencer', 'embaixador']} />,
        children: [
          { index: true, element: <Inicio /> },
          { path: 'calendario', element: <CreatorCalendario /> },
          { path: 'vendas', element: <Vendas /> },
          { path: 'pagamentos', element: <MeusPagamentos /> },
          { path: 'avisos', element: <Avisos /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])

export function App() {
  return <RouterProvider router={router} />
}
