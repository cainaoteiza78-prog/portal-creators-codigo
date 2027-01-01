import { ChevronRight, Plus, Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Condicoes } from '../../components/Condicoes'
import { LinkDeAcesso } from '../../components/LinkDeAcesso'
import { Avatar, Badge, Button, Empty, Field, Input, Notice, PageHeader, Segmented, Select, Sheet, Skeleton } from '../../components/ui'
import { DEFAULT_TERMS, type CreatorRole, type CreatorTerms, type StoreCoupon } from '../../data/contract'
import { brlShort, fmtDate, thisMonth, today } from '../../data/format'
import { useAction, useQuery } from '../../data/repo'

export function Creators() {
  const [role, setRole] = useState<CreatorRole>('influencer')
  const [novo, setNovo] = useState(false)
  const [link, setLink] = useState<{ link: string; nome: string } | null>(null)
  const month = thisMonth()
  const q = useQuery((r) => r.listCreators(role, month), [role, month])

  return (
    <div className="rise">
      <PageHeader
        title="Creators"
        action={
          <Button onClick={() => setNovo(true)}>
            <Plus size={18} /> Novo creator
          </Button>
        }
      />

      <Segmented
        className="mb-4"
        value={role}
        onChange={setRole}
        options={[
          { value: 'influencer', label: 'Influenciador' },
          { value: 'embaixador', label: 'Embaixador' },
        ]}
      />

      {q.error && <Notice>{q.error}</Notice>}
      {q.loading && <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full" />)}</div>}
      {q.data?.length === 0 && <Empty icon={<Users size={22} />} title={`Nenhum ${role} ainda`}>Convide o primeiro pelo botão acima.</Empty>}

      <ul className="grid gap-2 md:grid-cols-2">
        {(q.data ?? []).map((c) => (
          <li key={c.profile.id}>
            <Link
              to={`/adm/creators/${c.profile.id}`}
              className={`flex items-center gap-3 rounded-lg border border-line bg-white p-4 shadow-soft transition active:bg-brand-50 ${c.profile.active ? '' : 'opacity-60'}`}
            >
              <Avatar name={c.profile.name} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body font-bold">
                  <span className="truncate">{c.profile.name}</span>
                  {!c.profile.active && <Badge tone="danger">Desativado</Badge>}
                  {c.profile.active && !c.profile.passwordSet && <Badge tone="warning">aguardando 1º acesso</Badge>}
                  {c.profile.contractEnd && c.profile.contractEnd < today() && <Badge tone="danger">contrato encerrado</Badge>}
                </p>
                <p className="truncate text-micro text-muted">
                  {c.profile.handle ?? c.profile.email} · {c.coupon ?? 'sem cupom'}
                </p>
                <p className="mt-1.5 text-caption text-muted">
                  Mês: <span className="num font-bold text-ink">{brlShort(c.month.revenue)}</span> · {c.month.orders} pedidos ·{' '}
                  {c.currentPct !== null ? `${c.currentPct}%` : c.currentFixed !== null ? `fixo ${brlShort(c.currentFixed)}` : 'só produtos'}
                </p>
              </div>
              <ChevronRight size={20} className="shrink-0 text-faint" />
            </Link>
          </li>
        ))}
      </ul>

      <NovoCreator open={novo} role={role} onClose={() => setNovo(false)} onCriado={(l, nome) => setLink({ link: l, nome })} />
      <LinkDeAcesso link={link?.link ?? null} nome={link?.nome ?? ''} onClose={() => setLink(null)} />
    </div>
  )
}

export function NovoCreator({
  open,
  role,
  cupom,
  onClose,
  onCriado,
}: {
  open: boolean
  role: CreatorRole
  /** criar a partir de um cupom da loja: código travado e histórico opcional */
  cupom?: StoreCoupon | null
  onClose: () => void
  onCriado: (link: string, nome: string) => void
}) {
  const { run, busy, error, setError } = useAction()
  const vazio = { role, name: '', email: '', handle: '', coupon: cupom?.code ?? '', pct: '10', fixed: '1000', since: today(), end: '', historico: true }
  const [form, setForm] = useState(vazio)
  // o tipo escolhe o padrão das condições; a partir daí o ADM muda o que precisar
  const [terms, setTerms] = useState<CreatorTerms>(DEFAULT_TERMS[role])
  const [cupomAtual, setCupomAtual] = useState(cupom?.code)
  if (cupom?.code !== cupomAtual) {
    setCupomAtual(cupom?.code)
    setForm((f) => ({ ...f, coupon: cupom?.code ?? '', historico: true }))
  }
  const temHistorico = !!cupom?.firstSale && cupom.firstSale < form.since
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value })
  const trocarTipo = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const novo = e.target.value as CreatorRole
    setForm({ ...form, role: novo })
    setTerms(DEFAULT_TERMS[novo])
  }

  const enviar = () =>
    run(
      async (r) => {
        const convite = await r.inviteCreator({
          role: form.role,
          name: form.name,
          email: form.email,
          handle: form.handle || undefined,
          coupon: form.coupon || undefined,
          partnerSince: form.since,
          contractEnd: form.end || undefined,
          couponHistory: temHistorico && form.historico ? true : undefined,
          terms,
          ...(terms.paysCommission ? { pct: Number(form.pct) } : {}),
          ...(terms.paysFixed ? { fixed: Number(form.fixed) } : {}),
        })
        onCriado(convite.link, form.name.trim())
      },
      () => {
        setForm(vazio)
        setTerms(DEFAULT_TERMS[form.role])
        onClose()
      },
    )

  return (
    <Sheet
      open={open}
      onClose={() => {
        setError(null)
        onClose()
      }}
      title={cupom ? `Creator do cupom ${cupom.code}` : 'Novo creator'}
      footer={
        <Button size="lg" block onClick={enviar} disabled={busy}>
          {busy ? 'Criando…' : 'Criar e gerar link de acesso'}
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Tipo">
          {(id) => (
            <Select id={id} value={form.role} onChange={trocarTipo}>
              <option value="influencer">Influencer · valor fixo</option>
              <option value="embaixador">Embaixador · comissão</option>
            </Select>
          )}
        </Field>
        <Field label="Nome">{(id) => <Input id={id} value={form.name} onChange={set('name')} autoComplete="name" />}</Field>
        <Field label="E-mail" hint="É com ele (e a senha que a pessoa criar) que ela entra no portal">
          {(id) => <Input id={id} type="email" inputMode="email" autoComplete="off" value={form.email} onChange={set('email')} />}
        </Field>
        <Field label="Instagram" hint="opcional">
          {(id) => <Input id={id} value={form.handle} onChange={set('handle')} placeholder="@perfil" />}
        </Field>
        {cupom ? (
          <div className="rounded-md bg-surface p-3 text-caption">
            <p>
              Cupom <b className="num">{cupom.code}</b> · {cupom.orders} {cupom.orders === 1 ? 'venda' : 'vendas'} · {brlShort(cupom.total)}
            </p>
            {temHistorico && (
              <label className="mt-2 flex min-h-11 items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-0.5 size-5 shrink-0 accent-[#456578]"
                  checked={form.historico}
                  onChange={(e) => setForm({ ...form, historico: e.target.checked })}
                />
                <span className="text-muted">
                  Mostrar para o creator as vendas anteriores deste cupom (desde {fmtDate(cupom.firstSale!, { day: '2-digit', month: 'short', year: 'numeric' })}, ou desde o fim do
                  dono anterior). Os pagamentos contam só a partir do início da parceria.
                </span>
              </label>
            )}
          </div>
        ) : (
          <Field label="Cupom" hint="Um cupom por creator. Para cupons que já vendem, use a tela Cupons.">
            {(id) => <Input id={id} value={form.coupon} onChange={set('coupon')} placeholder="NOME10" className="uppercase" />}
          </Field>
        )}
        <Field
          label="Início da parceria"
          hint={
            terms.paysCommission
              ? 'A comissão fecha a partir deste mês. Uma data no passado cria pagamentos a pagar dos meses anteriores.'
              : terms.paysFixed
                ? 'O fixo conta a partir deste mês. Uma data no passado cria pagamentos a pagar dos meses anteriores.'
                : 'Desde quando ele é parceiro. Sem comissão e sem fixo, não gera pagamento.'
          }
        >
          {(id) => <Input id={id} type="date" value={form.since} max={today()} onChange={set('since')} />}
        </Field>
        <Field label="Fim do contrato" hint="opcional · só para controle, o acesso não é desligado sozinho">
          {(id) => <Input id={id} type="date" value={form.end} min={form.since} onChange={set('end')} />}
        </Field>
        <div className="rounded-md bg-surface p-3">
          <p className="mb-2 text-caption font-bold">Condições do contrato</p>
          <p className="mb-3 text-micro text-muted">Vem preenchido com o padrão do tipo. Mude aqui quem tem contrato diferente.</p>
          <Condicoes value={terms} onChange={setTerms} />
        </div>
        {terms.paysCommission && (
          <Field label="Comissão (% da receita líquida)">
            {(id) => <Input id={id} type="number" inputMode="decimal" min="0" max="100" step="0.5" value={form.pct} onChange={set('pct')} />}
          </Field>
        )}
        {terms.paysFixed && (
          <Field label="Valor fixo mensal (R$)">
            {(id) => <Input id={id} type="number" inputMode="decimal" min="0" step="50" value={form.fixed} onChange={set('fixed')} />}
          </Field>
        )}
        {error && <Notice>{error}</Notice>}
      </div>
    </Sheet>
  )
}
