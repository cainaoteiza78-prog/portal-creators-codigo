import { Eye, EyeOff, KeyRound } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { Brand } from '../components/Brand'
import { Button, Field, Input, Notice, Skeleton } from '../components/ui'
import { useAction, useRepo } from '../data/repo'

// Tokens já trocados nesta aba (o React em modo estrito roda o efeito duas vezes
// e o link só pode ser usado uma vez).
const usados = new Set<string>()

/** /primeiro-acesso?t=… (link do ADM) e /definir-senha (logado, trocar senha). */
export function PrimeiroAcesso() {
  const { repo, me, refresh } = useRepo()
  const [params] = useSearchParams()
  const token = params.get('t')
  const [linkErro, setLinkErro] = useState<string | null>(null)
  // aberto: o link virou sessão e o perfil está chegando
  const [estado, setEstado] = useState<'abrindo' | 'aberto' | 'livre'>(token ? 'abrindo' : 'livre')
  const iniciou = useRef(false)

  useEffect(() => {
    if (!token || iniciou.current) return
    iniciou.current = true
    if (usados.has(token)) return
    usados.add(token)
    repo
      .redeemAccessLink(token)
      .then(() => {
        setEstado('aberto')
        refresh()
        // tira o token da barra de endereço (ele não vale mais)
        window.history.replaceState(null, '', `${window.location.pathname}#/definir-senha`)
      })
      .catch((e: unknown) => {
        setLinkErro(e instanceof Error ? e.message : String(e))
        setEstado('livre')
      })
  }, [token, repo, refresh])

  return (
    <div className="min-h-dvh bg-surface">
      <div className="pt-safe bg-brand pb-16">
        <div className="mx-auto flex max-w-md items-center px-5 py-4">
          <Brand onDark />
        </div>
      </div>
      <div className="rise mx-auto -mt-12 w-full max-w-md px-4 pb-12">
        <div className="rounded-lg bg-white p-5 shadow-card">
          {me ? (
            <FormSenha primeira={!me.passwordSet} nome={me.name} />
          ) : estado !== 'livre' ? (
            <div className="space-y-3">
              <p className="text-body font-semibold">Abrindo seu acesso…</p>
              <Skeleton className="h-12 w-full" />
            </div>
          ) : linkErro ? (
            <>
              <h1 className="text-title">Link inválido</h1>
              <div className="mt-4">
                <Notice>{linkErro}</Notice>
              </div>
              <Link to="/login" className="mt-4 inline-flex min-h-11 items-center text-caption font-bold text-brand">
                Já tenho senha · entrar
              </Link>
            </>
          ) : (
            <Navigate to="/login" replace />
          )}
        </div>
      </div>
    </div>
  )
}

function FormSenha({ primeira, nome }: { primeira: boolean; nome: string }) {
  const { run, busy, error, setError } = useAction()
  const { me } = useRepo()
  const navigate = useNavigate()
  const [feito, setFeito] = useState(false)
  // só sai daqui quando o perfil já diz "senha definida" (senão o app manda de volta)
  useEffect(() => {
    if (feito && me?.passwordSet) navigate('/', { replace: true })
  }, [feito, me, navigate])
  const [senha, setSenha] = useState('')
  const [conf, setConf] = useState('')
  const [ver, setVer] = useState(false)

  const salvar = () => {
    if (senha.length < 4) return setError('A senha precisa ter pelo menos 4 caracteres')
    if (senha !== conf) return setError('As duas senhas não são iguais')
    run((r) => r.setPassword(senha), () => setFeito(true))
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        salvar()
      }}
    >
      <span className="mb-3 grid size-12 place-items-center rounded-full bg-brand-50 text-brand">
        <KeyRound size={22} />
      </span>
      <h1 className="text-title">{primeira ? `Bem-vindo, ${nome.split(' ')[0]}!` : 'Trocar senha'}</h1>
      <p className="mt-1 text-caption text-muted">
        {primeira ? 'Crie a senha que você vai usar para entrar no portal daqui pra frente.' : 'A nova senha passa a valer na próxima vez que você entrar.'}
      </p>
      <div className="mt-5 space-y-3">
        <Field label="Senha" hint="Pelo menos 4 caracteres">
          {(id) => (
            <div className="relative">
              <Input id={id} type={ver ? 'text' : 'password'} autoComplete="new-password" value={senha} onChange={(e) => setSenha(e.target.value)} className="pr-12" />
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
        <Field label="Repita a senha">
          {(id) => <Input id={id} type={ver ? 'text' : 'password'} autoComplete="new-password" value={conf} onChange={(e) => setConf(e.target.value)} />}
        </Field>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" size="lg" block disabled={busy || feito || !senha || !conf}>
          {busy || feito ? 'Salvando…' : primeira ? 'Criar senha e entrar' : 'Salvar nova senha'}
        </Button>
        {!primeira && (
          <Button variant="ghost" block onClick={() => navigate(-1)}>
            Voltar
          </Button>
        )}
      </div>
    </form>
  )
}
