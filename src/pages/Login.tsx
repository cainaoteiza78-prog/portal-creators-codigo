import { ArrowRight, Eye, EyeOff, Lock, User } from 'lucide-react'
import { useState } from 'react'
import { Navigate } from 'react-router'
import { Brand } from '../components/Brand'
import { Avatar, Badge, Button, Field, Input, Notice, Skeleton, type Tone } from '../components/ui'
import type { Role } from '../data/contract'
import { abaSeparada } from '../data/aba'
import { useAction, useQuery, useRepo } from '../data/repo'

const ROLE: Record<Role, { label: string; tone: Tone }> = {
  adm: { label: 'ADM', tone: 'brand' },
  influencer: { label: 'Influencer', tone: 'accent' },
  embaixador: { label: 'Embaixador', tone: 'success' },
}

export function Login() {
  const { repo, me } = useRepo()
  const { run, busy, error } = useAction()
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const [ver, setVer] = useState(false)
  const people = useQuery((r) => (r.demoPeople ? r.demoPeople() : Promise.resolve([])), ['people'])

  if (me) return <Navigate to={me.passwordSet ? '/' : '/definir-senha'} replace />

  return (
    <div className="min-h-dvh bg-surface">
      <div className="pt-safe bg-brand pb-16">
        <div className="mx-auto flex max-w-md items-center px-5 py-4">
          <Brand onDark />
        </div>
      </div>

      <div className="rise mx-auto -mt-12 w-full max-w-md px-4 pb-12">
        <div className="rounded-lg bg-white p-5 shadow-card">
          <h1 className="text-title">Portal de Creators</h1>
          <p className="mt-1 text-caption text-muted">Calendário de posts, vendas do seu cupom e o que você tem a receber.</p>

          {abaSeparada() && (
            <div className="mt-4">
              <Notice tone="brand">Aba separada: a conta que entrar aqui vale só nesta aba. As outras abas continuam como estão.</Notice>
            </div>
          )}

          <form
            className="mt-5 space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              run((r) => r.signIn(login.trim(), senha))
            }}
          >
            <Field label="Usuário ou e-mail">
              {(id) => (
                <div className="relative">
                  <User size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
                  <Input
                    id={id}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    placeholder="contato@example.invalid"
                    className="pl-11"
                    value={login}
                    onChange={(e) => setLogin(e.target.value)}
                  />
                </div>
              )}
            </Field>
            <Field label="Senha">
              {(id) => (
                <div className="relative">
                  <Lock size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
                  <Input
                    id={id}
                    type={ver ? 'text' : 'password'}
                    autoComplete="current-password"
                    className="pl-11 pr-12"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={() => setVer(!ver)}
                    aria-label={ver ? 'Esconder senha' : 'Mostrar senha'}
                    className="absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-brand"
                  >
                    {ver ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              )}
            </Field>
            {error && <Notice>{error}</Notice>}
            <Button type="submit" size="lg" block disabled={busy || !login.trim() || !senha}>
              {busy ? 'Entrando…' : 'Entrar'}
            </Button>
            <p className="pt-1 text-center text-micro leading-relaxed text-muted">
              Primeiro acesso? Abra o link que o ADM te enviou.
              <br />
              Esqueceu a senha? Peça um novo link ao ADM.
            </p>
          </form>
        </div>

        {repo.mode === 'demo' && (
          <div className="mt-4 overflow-hidden rounded-lg border border-line bg-white shadow-soft">
            <p className="border-b border-line px-4 py-3 text-caption font-semibold text-muted">Demonstração · entrar como</p>
            {people.loading && <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>}
            <ul className="divide-y divide-line">
              {(people.data ?? []).map((p) => (
                <li key={p.id}>
                  <button
                    onClick={() => run((r) => r.demoLogin!(p.id))}
                    className="group flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left transition active:bg-brand-50"
                  >
                    <Avatar name={p.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-body font-semibold">{p.name}</span>
                      <span className="block truncate text-micro text-muted">{p.handle ?? p.email}</span>
                    </span>
                    <Badge tone={ROLE[p.role].tone}>{ROLE[p.role].label}</Badge>
                    <ArrowRight size={18} className="text-faint transition group-hover:translate-x-0.5 group-hover:text-brand" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}
