import { ChevronRight, RefreshCw, Search, Ticket, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { LinkDeAcesso } from '../../components/LinkDeAcesso'
import { PeriodPicker } from '../../components/PeriodPicker'
import { Badge, Button, Empty, Field, Input, Notice, PageHeader, Progress, Segmented, Sheet, Skeleton } from '../../components/ui'
import { toPeriod } from '../../data/calc'
import type { CouponFilter, CouponSyncResult, StoreCoupon } from '../../data/contract'
import { brl, brlShort, fmtDate } from '../../data/format'
import { useAction, useQuery, useRepo } from '../../data/repo'
import { NovoCreator } from './Creators'

const desconto = (c: StoreCoupon) =>
  c.discountType === 'percentage'
    ? `${c.discountValue.toLocaleString('pt-BR')}% off`
    : c.discountType === 'absolute'
      ? `${brl(c.discountValue)} off`
      : 'frete grátis'

/** Cupons da loja acompanhados pelo portal. Dos cupons livres, o ADM cria o creator. */
export function Cupons() {
  const { me } = useRepo()
  const [filtro, setFiltro] = useState<CouponFilter>('livres')
  const [period, setPeriod] = useState('tudo')
  const [busca, setBusca] = useState('')
  const [criar, setCriar] = useState<StoreCoupon | null>(null)
  const [link, setLink] = useState<{ link: string; nome: string } | null>(null)
  const [sincronizar, setSincronizar] = useState<string | null>(null)
  const p = toPeriod(period)
  const q = useQuery((r) => r.listStoreCoupons(p, filtro), [p.from, p.to, filtro])
  // para criar o creator, a 1ª venda vem do histórico inteiro (não do período da tela)
  const tudo = useQuery((r) => (criar ? r.listStoreCoupons(toPeriod('tudo'), 'todos') : Promise.resolve(null)), [criar?.code])
  const criarComHistorico = criar && tudo.data ? (tudo.data.find((c) => c.code === criar.code) ?? criar) : null
  const podeCriar = me?.permissions.includes('gerir_creators')

  const lista = useMemo(() => {
    const t = busca.trim().toUpperCase()
    return (q.data ?? []).filter((c) => !t || c.code.includes(t) || c.creator?.name.toUpperCase().includes(t))
  }, [q.data, busca])

  return (
    <div className="rise">
      <PageHeader
        title="Cupons"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker value={period} onChange={setPeriod} />
            {podeCriar && (
              <Button onClick={() => setSincronizar('')}>
                <RefreshCw size={16} /> Sincronizar cupom
              </Button>
            )}
          </div>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={filtro}
          onChange={setFiltro}
          options={[
            { value: 'livres', label: 'Sem creator' },
            { value: 'influencer', label: 'Influenciador' },
            { value: 'embaixador', label: 'Embaixador' },
            { value: 'todos', label: 'Todos' },
          ]}
        />
        <label className="relative block w-full sm:w-64">
          <span className="sr-only">Pesquisar cupom</span>
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
          <Input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Cupom ou creator" className="h-11 pl-10" />
        </label>
      </div>

      {filtro === 'livres' && (
        <p className="mb-4 text-caption text-muted">Cupons que ainda não têm creator. Crie o perfil a partir do cupom: ele já nasce vinculado e com as vendas do cupom.</p>
      )}

      {q.error && <Notice>{q.error}</Notice>}
      {q.loading && !q.data && <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full" />)}</div>}
      {q.data && lista.length === 0 && (
        <Empty icon={<Ticket size={22} />} title={busca ? 'Nenhum cupom com esse nome' : filtro === 'livres' ? 'Todos os cupons já têm creator' : 'Nenhum cupom aqui'} />
      )}

      <ul className="grid gap-2 md:grid-cols-2">
        {lista.map((c) => (
          <li key={c.code} className="rounded-lg border border-line bg-white p-4 shadow-soft">
            <div className="flex flex-wrap items-center gap-2">
              <span className="num text-body font-extrabold tracking-wide">{c.code}</span>
              <Badge tone="brand">{desconto(c)}</Badge>
              {!c.activeInStore && <Badge tone="danger">inativo na loja</Badge>}
              {podeCriar && (
                <button
                  type="button"
                  onClick={() => setSincronizar(c.code)}
                  aria-label={`Sincronizar vendas do cupom ${c.code}`}
                  title="Sincronizar vendas"
                  className="-my-2 ml-auto grid size-11 place-items-center rounded-full text-muted hover:bg-brand-50 hover:text-brand sm:size-9"
                >
                  <RefreshCw size={16} />
                </button>
              )}
            </div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-md bg-surface px-2 py-2">
                <dt className="text-micro text-muted">Vendas</dt>
                <dd className="num text-caption font-bold">{c.orders}</dd>
              </div>
              <div className="rounded-md bg-surface px-2 py-2">
                <dt className="text-micro text-muted">Receita total</dt>
                <dd className="num text-caption font-bold">{brlShort(c.total)}</dd>
              </div>
              <div className="rounded-md bg-surface px-2 py-2">
                <dt className="text-micro text-muted">Líquida</dt>
                <dd className="num text-caption font-bold">{brlShort(c.net)}</dd>
              </div>
            </dl>
            <p className="mt-2 text-micro text-muted">
              {c.lastSale ? `Última venda ${fmtDate(c.lastSale, { day: '2-digit', month: 'short', year: 'numeric' })}` : 'Sem vendas no período'}
              {c.cancelled > 0 && ` · ${brl(c.cancelled)} cancelados`}
            </p>
            <div className="mt-3 border-t border-line pt-3">
              {c.creator ? (
                <Link to={`/adm/creators/${c.creator.id}`} className="flex min-h-11 items-center gap-2 text-caption font-semibold text-brand">
                  <Badge tone={c.creator.role === 'influencer' ? 'accent' : 'success'}>{c.creator.role === 'influencer' ? 'Influencer' : 'Embaixador'}</Badge>
                  <span className="min-w-0 flex-1 truncate">{c.creator.name}</span>
                  <ChevronRight size={18} />
                </Link>
              ) : podeCriar ? (
                <Button size="sm" onClick={() => setCriar(c)}>
                  <UserPlus size={16} /> Criar creator com este cupom
                </Button>
              ) : (
                <p className="text-micro text-muted">Sem creator</p>
              )}
            </div>
          </li>
        ))}
      </ul>

      <NovoCreator
        open={!!criarComHistorico}
        role="embaixador"
        cupom={criarComHistorico}
        onClose={() => setCriar(null)}
        onCriado={(l, nome) => setLink({ link: l, nome })}
      />
      <LinkDeAcesso link={link?.link ?? null} nome={link?.nome ?? ''} onClose={() => setLink(null)} />
      <SincronizarCupom codigo={sincronizar} onClose={() => setSincronizar(null)} />
    </div>
  )
}

/** Só ADM: confere o cupom na Nuvemshop, coloca na lista e traz as vendas desde maio/2026. */
function SincronizarCupom({ codigo, onClose }: { codigo: string | null; onClose: () => void }) {
  const { run, busy, error, setError } = useAction()
  const [code, setCode] = useState('')
  const [progresso, setProgresso] = useState<{ done: number; total: number } | null>(null)
  const [resultado, setResultado] = useState<CouponSyncResult | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  if (codigo !== aberto) {
    setAberto(codigo)
    setCode(codigo ?? '')
    setProgresso(null)
    setResultado(null)
    setError(null)
  }
  if (codigo === null) return null
  const fixo = codigo !== ''

  const iniciar = () =>
    run(async (r) => {
      setResultado(null)
      setProgresso(null)
      const res = await r.syncStoreCoupon(code, (done, total) => setProgresso({ done, total }))
      setResultado(res)
    })

  return (
    <Sheet
      open
      onClose={() => {
        if (!busy) onClose()
      }}
      title={fixo ? `Sincronizar ${codigo}` : 'Sincronizar cupom'}
      footer={
        resultado ? (
          <Button size="lg" block onClick={onClose}>
            Pronto
          </Button>
        ) : (
          <Button size="lg" block disabled={busy || !code.trim()} onClick={iniciar}>
            <RefreshCw size={18} className={busy ? 'animate-spin' : undefined} /> {busy ? 'Sincronizando…' : 'Sincronizar vendas'}
          </Button>
        )
      }
    >
      <div className="space-y-4">
        <p className="text-caption text-muted">
          {fixo
            ? 'Busca de novo na Nuvemshop as vendas deste cupom desde 01/05/2026 e atualiza as métricas.'
            : 'Digite o código de um cupom da loja. Ele entra na lista do portal com as vendas desde 01/05/2026. Depois, dá para criar o creator a partir dele.'}
        </p>
        {!fixo && (
          <Field label="Código do cupom">
            {(id) => (
              <Input
                id={id}
                value={code}
                disabled={busy || !!resultado}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="NOME5"
                autoCapitalize="characters"
                autoComplete="off"
                className="num uppercase"
              />
            )}
          </Field>
        )}
        {progresso && !resultado && (
          <div>
            <div className="mb-1.5 flex justify-between text-micro text-muted">
              <span>Lendo os pedidos da loja, semana a semana</span>
              <span className="num">
                {progresso.done}/{progresso.total}
              </span>
            </div>
            <Progress value={progresso.total ? (progresso.done / progresso.total) * 100 : 0} />
            <p className="mt-2 text-micro text-muted">Leva alguns minutos. Mantenha esta tela aberta.</p>
          </div>
        )}
        {resultado && (
          <Notice tone="success">
            {resultado.code} sincronizado: {resultado.paid} {resultado.paid === 1 ? 'venda paga' : 'vendas pagas'} desde 01/05/2026
            {resultado.orders > resultado.paid ? ` (mais ${resultado.orders - resultado.paid} pendentes ou canceladas)` : ''}.
            {!resultado.active && ' Atenção: o cupom está inativo na loja.'} Daqui para frente, as vendas novas chegam sozinhas.
          </Notice>
        )}
        {error && <Notice>{error}</Notice>}
      </div>
    </Sheet>
  )
}
