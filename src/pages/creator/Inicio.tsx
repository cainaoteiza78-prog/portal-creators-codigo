import { ArrowRight, Package } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { DELIVERY_UI, typeColor } from '../../components/status'
import { Badge, Button, Card, Progress, SectionTitle, Skeleton, Stat } from '../../components/ui'
import type { Post } from '../../data/contract'
import { addMonths, brl, brlShort, fmtDate, fmtPeriodo, monthLabel, monthName, monthPeriod, thisMonth, today } from '../../data/format'
import { useQuery, useRepo } from '../../data/repo'
import { PostarModal, PubliqueiModal } from './PostarModal'

export function Inicio() {
  const { me } = useRepo()
  const [postando, setPostando] = useState<Post | null>(null)
  const [publicando, setPublicando] = useState<Post | null>(null)
  const month = thisMonth()
  // influencer não vê vendas: nem consulta
  const vendas = useQuery((r) => (me && me.role !== 'influencer' ? r.getSales(me.id, monthPeriod(month), { limit: 1 }) : Promise.resolve(null)), [me?.id, month])
  const pag = useQuery((r) => (me ? r.getPaymentHistory(me.id) : Promise.resolve([])), [me?.id])
  const entregas = useQuery((r) => r.myDeliveries(), ['minhas'])
  const creator = useQuery((r) => (me ? r.getCreator(me.id) : Promise.resolve(null)), [me?.id])
  const cota = useQuery((r) => (me ? r.getQuota(me.id, month) : Promise.resolve(null)), [me?.id, month])

  if (!me) return null
  const terms = me.terms
  const isInf = !terms.paysCommission
  const m = vendas.data?.metrics
  const linhas = pag.data ?? []
  const atual = linhas.find((r) => r.month === month)
  const aReceber = linhas.filter((r) => r.state === 'a receber')
  const ultimo = linhas.find((r) => r.state === 'pago')
  const cupom = creator.data?.coupons.find((c) => c.validTo === null)?.code
  const taxa = creator.data?.rates.find((r) => r.kind === (isInf ? 'fixed' : 'pct') && r.validFrom <= today())
  const soProdutos = !terms.paysCommission && !terms.paysFixed

  // 'aprovado' também é tarefa: falta ele publicar e avisar
  const aFazer = (entregas.data ?? []).filter((x) => ['pendente', 'devolvido', 'aprovado'].includes(x.delivery.status))

  return (
    <div className="rise space-y-4">
      <div>
        <p className="text-caption text-muted">Olá,</p>
        <h1 className="text-display">{me.name.split(' ')[0]}</h1>
        <p className="mt-1 text-micro text-muted">
          {isInf ? 'Influencer' : 'Embaixador'} · cupom {cupom ?? '—'}
        </p>
      </div>

      {/* cartão principal */}
      <div className="relative overflow-hidden rounded-lg bg-gradient-to-br from-brand to-brand-3 p-5 text-white shadow-brand">
        <div className="absolute -right-12 -top-16 size-44 rounded-full bg-white/5" />
        <p className="text-caption text-white/80">
          {soProdutos ? 'Parceria em produtos' : isInf ? 'Valor fixo' : 'Comissão parcial'} · {monthLabel(month)}
        </p>
        <p className="num mt-1 text-[2rem] font-extrabold leading-tight">{brl(isInf ? (taxa?.value ?? 0) : (atual?.base ?? 0))}</p>
        <p className="mt-1.5 text-caption text-white/80">
          {soProdutos
            ? 'Sua parceria é em produtos: não tem comissão nem valor fixo.'
            : isInf
              ? 'Valor fixo mensal da parceria.'
              : `${taxa?.value ?? 0}% de ${brl(m?.net ?? 0)} de receita líquida · fecha sozinha em ${atual?.closesAt ? fmtDate(atual.closesAt) : '—'}`}
        </p>
        {!isInf && atual && atual.adjustments.length > 0 && (
          <p className="mt-2 inline-block rounded-full bg-white/15 px-3 py-1 text-micro font-bold">Ajuste de mês fechado: {brl(atual.total - atual.base)}</p>
        )}
        <Link to={isInf ? '/c/pagamentos' : '/c/vendas'} className="mt-3 inline-flex min-h-11 items-center gap-1.5 text-caption font-bold text-accent">
          {isInf ? 'Ver pagamentos' : 'Ver vendas e comissão'} <ArrowRight size={16} />
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Stat
          label="A receber"
          value={brlShort(aReceber.reduce((s, r) => s + r.total, 0))}
          hint={aReceber.length ? aReceber.map((r) => monthName(r.month)).join(', ') : 'nada pendente'}
        />
        <Stat label="Último recebido" value={ultimo ? brlShort(ultimo.total) : '—'} hint={ultimo ? `${monthName(ultimo.month)} · ${fmtDate(ultimo.paidAt!)}` : undefined} />
      </div>

      {!isInf && (
        <div className="grid grid-cols-3 gap-2">
          {vendas.loading ? (
            [0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />)
          ) : (
            <>
              <Stat size="sm" label="Faturamento" value={brlShort(m?.revenue ?? 0)} />
              <Stat size="sm" label="Pedidos" value={String(m?.orders ?? 0)} />
              <Stat size="sm" label="Ticket" value={brlShort(m?.ticket ?? 0)} />
            </>
          )}
        </div>
      )}

      <Card>
        <SectionTitle
          action={
            <Link to="/c/calendario" className="inline-flex min-h-11 items-center px-1 text-caption font-semibold text-brand sm:min-h-0">
              Calendário
            </Link>
          }
        >
          Para postar
        </SectionTitle>
        {entregas.loading && <Skeleton className="h-16 w-full" />}
        {!entregas.loading && aFazer.length === 0 && <p className="py-4 text-center text-caption text-muted">Tudo em dia.</p>}
        <ul className="space-y-2">
          {aFazer.slice(0, 4).map(({ post, delivery }) => {
            const s = DELIVERY_UI[delivery.shownStatus]
            return (
              <li key={post.id} className="flex items-center gap-3 rounded-md bg-surface p-3">
                <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: typeColor(post.typeId) }} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-caption font-bold">{post.title}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-micro text-muted">
                    {post.startsOn !== post.endsOn
                      ? fmtPeriodo(post.startsOn, post.endsOn)
                      : post.startsOn === today()
                        ? 'Hoje'
                        : fmtDate(post.startsOn, { weekday: 'short', day: '2-digit', month: 'short' })}
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </p>
                </div>
                {delivery.status === 'aprovado' ? (
                  <Button size="sm" onClick={() => setPublicando(post)}>
                    Publiquei
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => setPostando(post)}>
                    {delivery.status === 'devolvido' ? 'Reenviar' : terms.needsApproval ? 'Enviar' : 'Postei'}
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      </Card>

      <Card>
        <SectionTitle>Produtos</SectionTitle>
        {terms.productRule === 'sempre' && (
          <div className="flex items-center gap-3 rounded-md bg-surface p-3 text-caption text-muted">
            <Package size={20} className="text-brand" /> Você recebe produtos todo mês.
          </div>
        )}
        {terms.productRule === 'manual' && (
          <div className="flex items-center gap-3 rounded-md bg-surface p-3 text-caption text-muted">
            <Package size={20} className="text-brand" /> O envio é combinado caso a caso com a loja.
          </div>
        )}
        {terms.productRule === 'cota' && (
          <>
            <p className="-mt-2 mb-3 text-micro text-muted">
              Postando {terms.quotaStories} stories e {terms.quotaReels} reels em {monthName(month)}, você recebe produtos em {monthName(addMonths(month, 1))}.
            </p>
            {cota.loading && <Skeleton className="h-16 w-full" />}
            {cota.data && (
              <div className="space-y-3">
                {[
                  { nome: 'Stories', feito: cota.data.stories, meta: cota.data.quotaStories },
                  { nome: 'Reels', feito: cota.data.reels, meta: cota.data.quotaReels },
                ]
                  .filter((l) => l.meta > 0)
                  .map((l) => (
                    <div key={l.nome}>
                      <div className="mb-1.5 flex justify-between text-micro">
                        <span>{l.nome}</span>
                        <span className="num">
                          {l.feito} de {l.meta}
                        </span>
                      </div>
                      <Progress value={Math.min(100, (l.feito / l.meta) * 100)} tone={l.feito >= l.meta ? 'brand' : 'accent'} />
                    </div>
                  ))}
                <p className="text-micro text-muted">
                  {cota.data.met ? 'Cota do mês fechada: o produto do mês que vem está garantido.' : 'Cada post registrado aqui conta para a cota.'}
                </p>
              </div>
            )}
          </>
        )}
      </Card>

      <PostarModal post={postando} onClose={() => setPostando(null)} />
      <PubliqueiModal post={publicando} onClose={() => setPublicando(null)} />
    </div>
  )
}
