import { ArrowLeft, Link2, Link2Off, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { LinkDeAcesso } from '../../components/LinkDeAcesso'
import { Condicoes, resumoCondicoes } from '../../components/Condicoes'
import { Badge, Button, Card, Field, Input, Notice, SectionTitle, Sheet, Skeleton, Stat } from '../../components/ui'
import type { CreatorTerms } from '../../data/contract'
import { brl, brlShort, fmtDate, monthPeriod, thisMonth, today } from '../../data/format'
import { useAction, useQuery, useRepo } from '../../data/repo'
import { RemoverPessoa } from './Acessos'
import { Pagamentos } from '../creator/MeusPagamentos'

export function CreatorDetalhe() {
  const { id = '' } = useParams()
  const { run, busy, error } = useAction()
  const { me } = useRepo()
  const navigate = useNavigate()
  const [link, setLink] = useState<string | null>(null)
  const [remover, setRemover] = useState(false)
  const month = thisMonth()
  const q = useQuery((r) => r.getCreator(id), [id])
  const vendas = useQuery((r) => r.getSales(id, monthPeriod(month), { limit: 1 }), [id, month])
  const [condicoes, setCondicoes] = useState(false)
  const [rate, setRate] = useState({ value: '', from: today() })
  const [coupon, setCoupon] = useState({ code: '', from: today() })

  if (q.loading) return <Skeleton className="h-64 w-full" />
  if (!q.data) return <Notice>{q.error ?? 'Creator não encontrado'}</Notice>

  const { profile, rates, coupons } = q.data
  const terms = profile.terms
  const tipoInf = profile.role === 'influencer'
  const isInf = !terms.paysCommission
  const soProdutos = !terms.paysCommission && !terms.paysFixed
  const kind = isInf ? ('fixed' as const) : ('pct' as const)
  const vigentes = rates.filter((r) => r.kind === kind)
  const ativo = coupons.find((c) => c.validTo === null)
  const m = vendas.data?.metrics

  return (
    <div className="rise">
      <Link to="/adm/creators" className="mb-3 inline-flex items-center gap-1 text-caption text-muted hover:text-brand">
        <ArrowLeft size={16} /> Creators
      </Link>

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Badge tone={tipoInf ? 'accent' : 'success'}>{tipoInf ? 'Influencer' : 'Embaixador'}</Badge>
          <h1 className="mt-2 text-title">{profile.name}</h1>
          <p className="mt-1 text-caption text-muted">
            {profile.handle ? `${profile.handle} · ` : ''}
            {profile.email}
          </p>
          <p className="mt-1 text-caption text-muted">
            Parceria desde {fmtDate(profile.partnerSince, { day: '2-digit', month: 'short', year: 'numeric' })}
            {profile.contractEnd
              ? ` · contrato ${profile.contractEnd < today() ? 'encerrado em' : 'até'} ${fmtDate(profile.contractEnd, { day: '2-digit', month: 'short', year: 'numeric' })}`
              : ' · sem data de fim'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => run(async (r) => setLink(await r.accessLink(profile.id)))}>
            <Link2 size={16} /> {profile.passwordSet ? 'Link para nova senha' : 'Link de acesso'}
          </Button>
          <Button variant={profile.active ? 'danger' : 'secondary'} onClick={() => run((r) => r.setActive(profile.id, !profile.active))} disabled={busy}>
            {profile.active ? 'Desativar acesso' : 'Reativar acesso'}
          </Button>
          {me?.isOwner && (
            <Button variant="danger" disabled={busy} onClick={() => setRemover(true)}>
              <Trash2 size={16} /> Remover
            </Button>
          )}
        </div>
      </div>
      {!profile.passwordSet && (
        <div className="mb-4">
          <Notice tone="brand">Ainda não fez o primeiro acesso. Se o link expirou, gere outro em “Link de acesso”.</Notice>
        </div>
      )}
      <LinkDeAcesso link={link} nome={profile.name} onClose={() => setLink(null)} />
      <RemoverPessoa pessoa={remover ? profile : null} onClose={() => setRemover(false)} onRemovida={() => navigate('/adm/creators', { replace: true })} />

      {error && <Notice>{error}</Notice>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Faturamento no mês" value={brlShort(m?.revenue ?? 0)} />
        <Stat label="Pedidos" value={String(m?.orders ?? 0)} hint={`Ticket ${brlShort(m?.ticket ?? 0)}`} />
        <Stat label="Receita líquida" value={brlShort(m?.net ?? 0)} />
        {soProdutos ? (
          <Stat tone="brand" label="Pagamento" value="só produtos" />
        ) : (
          <Stat tone="brand" label={isInf ? 'Fixo do mês' : 'Comissão do mês'} value={brlShort(isInf ? (vigentes[0]?.value ?? 0) : (m?.commission ?? 0))} />
        )}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {(terms.paysCommission || terms.paysFixed) && (
        <Card>
          <SectionTitle>{isInf ? 'Valor fixo mensal' : 'Comissão sobre a receita líquida'}</SectionTitle>
          <p className="-mt-2 mb-3 text-micro text-muted">Cada valor tem vigência: mudar hoje não reescreve meses anteriores.</p>
          <ul className="mb-4 space-y-1.5">
            {vigentes.map((v, i) => (
              <li key={v.id} className="flex items-center justify-between gap-2 rounded-md bg-surface px-3 py-2.5 text-caption">
                <span className="text-muted">
                  desde {fmtDate(v.validFrom, { day: '2-digit', month: 'short', year: 'numeric' })}{' '}
                  {i === 0 && v.validFrom <= today() && <Badge tone="brand">vigente</Badge>}
                  {v.validFrom > today() && <Badge tone="accent">agendado</Badge>}
                </span>
                <span className="num font-bold">{isInf ? brl(v.value) : `${v.value}%`}</span>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 gap-3">
            <Field label={isInf ? 'Novo fixo (R$)' : 'Novo %'}>
              {(id2) => <Input id={id2} type="number" inputMode="decimal" min="0" step="0.5" value={rate.value} onChange={(e) => setRate({ ...rate, value: e.target.value })} />}
            </Field>
            <Field label="A partir de">{(id2) => <Input id={id2} type="date" value={rate.from} onChange={(e) => setRate({ ...rate, from: e.target.value })} />}</Field>
          </div>
          <Button
            className="mt-3"
            variant="secondary"
            block
            disabled={busy || !rate.value}
            onClick={() => run((r) => r.addRate(profile.id, kind, Number(rate.value), rate.from), () => setRate({ value: '', from: today() }))}
          >
            Salvar valor
          </Button>
        </Card>
        )}

        <Card>
          <SectionTitle>Cupom</SectionTitle>
          <p className="-mt-2 mb-3 text-micro text-muted">
            As vendas feitas com este cupom são as vendas de {profile.name.split(' ')[0]}. Trocar o código não muda as vendas antigas.
          </p>
          <ul className="mb-4 space-y-1.5">
            {coupons.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2 rounded-md bg-surface px-3 py-2.5 text-caption">
                <span className="font-bold tracking-wide">{c.code}</span>
                <span className="flex-1 text-micro text-muted">
                  {fmtDate(c.validFrom, { day: '2-digit', month: 'short', year: '2-digit' })} →{' '}
                  {c.validTo ? fmtDate(c.validTo, { day: '2-digit', month: 'short', year: '2-digit' }) : 'hoje'}
                </span>
                {c.validTo === null ? (
                  <button onClick={() => run((r) => r.endCoupon(c.id, today()))} className="inline-flex items-center gap-1 text-micro font-semibold text-muted hover:text-danger">
                    <Link2Off size={14} /> encerrar
                  </button>
                ) : (
                  <Badge>encerrado</Badge>
                )}
              </li>
            ))}
            {coupons.length === 0 && <li className="rounded-md bg-surface px-3 py-2.5 text-caption text-muted">Nenhum cupom vinculado.</li>}
          </ul>
          {!ativo && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Vincular cupom">
                  {(id2) => <Input id={id2} value={coupon.code} onChange={(e) => setCoupon({ ...coupon, code: e.target.value })} className="uppercase" placeholder="CÓDIGO" />}
                </Field>
                <Field label="Desde">{(id2) => <Input id={id2} type="date" value={coupon.from} onChange={(e) => setCoupon({ ...coupon, from: e.target.value })} />}</Field>
              </div>
              <Button
                className="mt-3"
                variant="secondary"
                block
                disabled={busy || !coupon.code.trim()}
                onClick={() => run((r) => r.linkCoupon(profile.id, coupon.code, coupon.from), () => setCoupon({ code: '', from: today() }))}
              >
                <Plus size={16} /> Vincular
              </Button>
            </>
          )}
        </Card>
      </div>

      <div className="mt-6">
        <Card>
          <SectionTitle action={<Button size="sm" variant="secondary" onClick={() => setCondicoes(true)}>Mudar</Button>}>Condições do contrato</SectionTitle>
          <p className="-mt-2 text-caption text-muted">{resumoCondicoes(terms)}</p>
        </Card>
      </div>

      <MudarCondicoes creatorId={profile.id} atual={terms} open={condicoes} onClose={() => setCondicoes(false)} />

      <div className="mt-6">
        <Pagamentos creatorId={profile.id} paysCommission={terms.paysCommission} paysFixed={terms.paysFixed} adm />
      </div>
    </div>
  )
}

/** Janela para mudar as condições de contrato de um creator. */
function MudarCondicoes({ creatorId, atual, open, onClose }: { creatorId: string; atual: CreatorTerms; open: boolean; onClose: () => void }) {
  const { run, busy, error, setError } = useAction()
  const [terms, setTerms] = useState(atual)
  const [aberto, setAberto] = useState(open)
  if (open !== aberto) {
    setAberto(open)
    if (open) setTerms(atual)
  }
  if (!open) return null

  return (
    <Sheet
      open
      onClose={() => {
        setError(null)
        onClose()
      }}
      title="Condições do contrato"
      footer={
        <Button size="lg" block disabled={busy} onClick={() => run((r) => r.setTerms(creatorId, terms), onClose)}>
          {busy ? 'Salvando…' : 'Salvar condições'}
        </Button>
      }
    >
      <Condicoes value={terms} onChange={setTerms} />
      <p className="mt-3 text-micro text-muted">
        Mudança vale de agora em diante. Meses já fechados não mudam; o que mudar na comissão entra como ajuste no próximo fechamento.
      </p>
      {error && <Notice>{error}</Notice>}
    </Sheet>
  )
}
