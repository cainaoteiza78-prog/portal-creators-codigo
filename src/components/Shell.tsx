import { BarChart3, Bell, CalendarDays, Ellipsis, House, KeyRound, LayoutDashboard, LogOut, Package, RotateCcw, ShieldCheck, Ticket, Users, Wallet, type LucideIcon } from 'lucide-react'
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router'
import { abaSeparada, outraAbaAberta, separarEstaAba } from '../data/aba'
import { useRepo } from '../data/repo'
import type { Role } from '../data/contract'
import { Brand } from './Brand'
import { Avatar, cx, IconButton } from './ui'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  mobile?: boolean
  draft?: boolean
}

const ADM_NAV: NavItem[] = [
  { to: '/adm', label: 'Painel', icon: LayoutDashboard, mobile: true },
  { to: '/adm/creators', label: 'Creators', icon: Users, mobile: true },
  { to: '/adm/cupons', label: 'Cupons', icon: Ticket },
  { to: '/adm/calendario', label: 'Calendário', icon: CalendarDays, mobile: true },
  { to: '/adm/pagamentos', label: 'Pagamentos', icon: Wallet, mobile: true },
  { to: '/adm/envios', label: 'Envio de produtos', icon: Package },
  { to: '/adm/acessos', label: 'Acessos', icon: ShieldCheck },
  { to: '/adm/mais', label: 'Mais', icon: Ellipsis, mobile: true },
]

const CREATOR_NAV: NavItem[] = [
  { to: '/c', label: 'Início', icon: House, mobile: true },
  { to: '/c/calendario', label: 'Calendário', icon: CalendarDays, mobile: true },
  { to: '/c/vendas', label: 'Vendas', icon: BarChart3, mobile: true },
  { to: '/c/avisos', label: 'Avisos', icon: Bell, mobile: true, draft: true },
]

// influencer não vê nada de vendas: a aba vira só Pagamentos
const INFLUENCER_NAV: NavItem[] = CREATOR_NAV.map((i) => (i.to === '/c/vendas' ? { ...i, to: '/c/pagamentos', label: 'Pagamentos', icon: Wallet } : i))

const ROLE_LABEL: Record<Role, string> = { adm: 'ADM', influencer: 'Influencer', embaixador: 'Embaixador' }

export function Shell() {
  const { repo, me, refresh } = useRepo()
  const { pathname } = useLocation()
  if (!me) return <Navigate to="/login" replace />
  if (!me.passwordSet) return <Navigate to="/definir-senha" replace />

  const nav = me.role === 'adm' ? ADM_NAV : me.role === 'influencer' ? INFLUENCER_NAV : CREATOR_NAV
  const isHome = (to: string) => to === '/adm' || to === '/c'
  const sair = async () => {
    // ADM com outra aba aberta: esta aba vira separada e vai pro login, sem deslogar a outra
    if (me.role === 'adm' && !abaSeparada() && (await outraAbaAberta())) return separarEstaAba()
    await repo.signOut()
  }
  const restaurar = async () => {
    await repo.demoReset?.()
    refresh()
  }

  return (
    <div className="min-h-dvh lg:flex">
      {/* menu lateral · computador */}
      <aside className="sticky top-0 hidden h-dvh w-[264px] shrink-0 flex-col border-r border-line bg-white px-3 py-5 lg:flex">
        <div className="px-3 pb-6">
          <Brand />
        </div>
        <nav className="flex flex-1 flex-col gap-1">
          {nav
            .filter((n) => n.to !== '/adm/mais')
            .map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={isHome(n.to)}
                className={({ isActive }) =>
                  cx(
                    'flex h-11 items-center gap-3 rounded-full px-4 text-caption font-semibold transition',
                    isActive ? 'bg-brand text-white shadow-brand' : 'text-muted hover:bg-brand-50 hover:text-brand',
                  )
                }
              >
                <n.icon size={18} />
                <span className="flex-1">{n.label}</span>
                {n.draft && <span className="size-1.5 rounded-full bg-accent-2" title="Em modelagem" />}
              </NavLink>
            ))}
        </nav>
        <div className="mt-4 flex items-center gap-3 rounded-lg border border-line p-3">
          <Avatar name={me.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-caption font-bold">{me.name}</p>
            <p className="text-micro text-muted">{ROLE_LABEL[me.role]}</p>
          </div>
          <Link to="/definir-senha" aria-label="Trocar senha" title="Trocar senha" className="grid size-11 place-items-center rounded-full text-muted transition hover:bg-brand-50 hover:text-brand">
            <KeyRound size={18} />
          </Link>
          <IconButton label="Sair" onClick={sair}>
            <LogOut size={18} />
          </IconButton>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* barra superior · celular */}
        <header className="pt-safe sticky top-0 z-30 bg-brand text-white lg:hidden">
          <div className="flex h-14 items-center justify-between gap-3 px-4">
            <Brand onDark />
            <div className="flex items-center gap-1">
            <Link to="/definir-senha" aria-label="Trocar senha" className="grid size-11 place-items-center rounded-full text-white/80 active:bg-white/20">
              <KeyRound size={18} />
            </Link>
            <button
              onClick={sair}
              className="flex h-11 items-center gap-2 rounded-full bg-white/10 pl-1.5 pr-3.5 text-micro font-semibold text-white active:bg-white/20"
            >
              <Avatar name={me.name} size="sm" />
              Sair
            </button>
            </div>
          </div>
        </header>

        {abaSeparada() && (
          <p className="bg-brand-50 px-4 py-2 text-center text-micro text-brand">Aba separada · esta conta vale só nesta aba</p>
        )}

        {repo.mode === 'demo' && (
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-accent-50 px-4 py-2 text-center text-micro text-accent-ink">
            <span>Modo demonstração · dados fictícios neste navegador</span>
            <button onClick={restaurar} className="inline-flex min-h-11 items-center gap-1 px-1 font-bold underline-offset-2 hover:underline">
              <RotateCcw size={12} /> Restaurar
            </button>
          </div>
        )}

        <main key={pathname} className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-10">
          <Outlet />
        </main>
      </div>

      {/* abas · celular */}
      <nav className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-lg items-stretch justify-around px-1">
          {nav
            .filter((n) => n.mobile)
            .map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={isHome(n.to)}
                className={({ isActive }) =>
                  cx('relative flex min-h-16 flex-1 flex-col items-center justify-center gap-1 pt-1 text-micro font-semibold', isActive ? 'text-brand' : 'text-muted')
                }
              >
                {({ isActive }) => (
                  <>
                    <span className={cx('grid h-8 w-12 place-items-center rounded-full transition', isActive && 'bg-brand-50')}>
                      <n.icon size={20} />
                    </span>
                    <span className="max-w-full truncate px-0.5">{n.label}</span>
                    {n.draft && <span className="absolute right-3 top-1.5 size-1.5 rounded-full bg-accent-2" />}
                  </>
                )}
              </NavLink>
            ))}
        </div>
      </nav>
    </div>
  )
}
