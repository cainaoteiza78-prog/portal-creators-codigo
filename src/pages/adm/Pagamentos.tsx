import { CalendarClock } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { PeriodPicker } from '../../components/PeriodPicker'
import { Button, Card, Empty, Notice, PageHeader, SectionTitle, Skeleton, Stat } from '../../components/ui'
import type { MonthPayments } from '../../data/contract'
import { addMonths, brlShort, fmtDate, monthLabel, thisMonth, today } from '../../data/format'
import { useAction, useQuery } from '../../data/repo'
import { Ajustes, LinhaPagamento, payNote } from '../creator/MeusPagamentos'

export function Pagamentos() {
  const [month, setMonth] = useState(addMonths(thisMonth(), -1))
  const [open, setOpen] = useState<string | null>(null)
  const { run, busy, error } = useAction()
  const q = useQuery((r) => r.getMonthPayments(month), [month])
  const d = q.data

  const soma = (estado: 'a receber' | 'pago' | 'aberto') => (d?.rows ?? []).filter((r) => r.state === estado).reduce((s, r) => s + r.total, 0)
  const emb = (d?.rows ?? []).filter((r) => r.creator.paysCommission)
  const inf = (d?.rows ?? []).filter((r) => !r.creator.paysCommission)

  const lista = (titulo: string, linhas: MonthPayments['rows']) => (
    <Card className="mt-4 p-0">
      <div className="px-4 pb-1 pt-4">
        <SectionTitle>{titulo}</SectionTitle>
      </div>
      {linhas.length === 0 && (
        <div className="p-4">
          <Empty title="Ninguém neste mês" />
        </div>
      )}
      <ul className="divide-y divide-line">
        {linhas.map((r) => {
          const podePagar = r.state !== 'pago' && (!r.creator.paysCommission || r.state === 'a receber')
          return (
            <li key={r.creator.id} className="px-4 py-3">
              <LinhaPagamento
                titulo={
                  <Link to={`/adm/creators/${r.creator.id}`} className="inline-flex min-h-11 max-w-full items-center hover:text-brand sm:min-h-0">
                    <span className="truncate">{r.creator.name}</span>
                  </Link>
                }
                nota={payNote(r, r.creator.paysCommission)}
                total={r.total}
                ajuste={r.adjustments.length ? r.total - r.base : null}
                state={r.state}
                adm
                aberto={open === r.creator.id}
                onToggle={() => setOpen(open === r.creator.id ? null : r.creator.id)}
                acao={
                  podePagar && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => run((repo) => repo.markPaid(r.creator.id, month))}>
                      Marcar pago
                    </Button>
                  )
                }
              />
              {open === r.creator.id && <Ajustes r={r} />}
            </li>
          )
        })}
      </ul>
    </Card>
  )

  return (
    <div className="rise">
      <PageHeader title="Pagamentos" action={<PeriodPicker value={month} onChange={setMonth} onlyMonths />} />

      <Card className="mb-4 flex items-start gap-3">
        <CalendarClock size={20} className="mt-0.5 shrink-0 text-brand" />
        <p className="text-caption text-muted">
          A comissão dos embaixadores de <b className="text-ink">{monthLabel(month).toLowerCase()}</b> {d && d.closesAt <= today() ? 'fechou' : 'fecha'} sozinha em{' '}
          <b className="text-ink">{d ? fmtDate(d.closesAt, { weekday: 'long', day: '2-digit', month: 'long' }) : '—'}</b>, o 3º dia útil do mês seguinte. Depois disso o
          valor não muda: cancelamentos posteriores entram como ajuste no fechamento seguinte.
        </p>
      </Card>

      {error && <Notice>{error}</Notice>}
      {q.error && <Notice>{q.error}</Notice>}

      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        {q.loading ? (
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />)
        ) : (
          <>
            <Stat size="sm" tone="brand" label="A pagar" value={brlShort(soma('a receber'))} />
            <Stat size="sm" label="Pago" value={brlShort(soma('pago'))} />
            <Stat size="sm" label="Em aberto" value={brlShort(soma('aberto'))} />
          </>
        )}
      </div>

      {lista('Embaixadores · comissão', emb)}
      {lista('Influencers · valor fixo', inf)}
    </div>
  )
}
