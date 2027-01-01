import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { RepoProvider } from './data/repo'
import './index.css'

function Carregando() {
  return (
    <div className="grid min-h-dvh place-items-center bg-surface">
      <img src="./logo.png" alt="Portal de Creators" width={48} height={48} className="size-12 animate-pulse" />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RepoProvider loading={<Carregando />}>
      <App />
    </RepoProvider>
  </StrictMode>,
)

// PWA: habilita "Adicionar à tela inicial" no celular (só no site publicado)
// Service worker omitido nesta cópia de auditoria; sem cache operacional.
