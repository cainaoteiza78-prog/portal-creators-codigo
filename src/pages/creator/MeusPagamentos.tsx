import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { PAY_UI } from '../../components/status'
import { Badge, Card, cx, PageHeader, SectionTitle, Skeleton } from '../../components/ui'
import type { PaymentRow } from '../../data/contract'
import { brl, fmtDate, monthLabel, monthName } from '../../data/format'
import { useQuery, useRepo } from '../../data/repo'

/** data curta: "05/10" — cabe na linha do celular */
const curta = (d: string) => fmtDate(d, { day: '2-digit', month: '2-digit' })

export function payNote(r: PaymentRow, emb: boolean) {
  if (r.state === 'pago') return `pago em ${curta(r.paidAt!)}`
  if (!emb) return r.state === 'aberto' ? 'mês em andamento' : 'mês encerrado'
  return r.state === 'aberto' ? `parcial · fecha em ${curta(r.closesAt!)}` : `fechada em ${curta(r.closesAt!)}`
}

export function Ajustes({ r }: { r: PaymentRow }) {
  return (
    <div className="mt-2 space-y-1.5 rounded-md bg-surface p-3 text-micro">
      <div className="flex justify-between gap-3 text-muted">
        <span>Comissão das vendas do mês</span>
        <span className="num">{brl(r.base)}</span>
      </div>
      {r.adjustments.map((a) => (
        <div key={a.orderId} className="flex justify-between gap-3">
          <span className="text-muted">
            #{a.orderNumber} de {monthName(a.orderMonth)} · {a.reason}
          </span>
          <span className={cx('num shrink-0 font-semibold', a.value < 0 ? 'text-danger' : 'text-success')}>{brl(a.value)}</span>
        </div>
      ))}
      <div className="flex justify-between gap-3 border-t border-line pt-1.5 font-bold">
        <span>Total</span>
        <span className="num">{brl(r.total)}</span>
      </div>
    </div>
  )
}

/** Uma linha de pagamento: mês, situação e valor. No celular, em duas linhas. */
export function LinhaPagamento({
  titulo,
  nota,
  total,
  ajuste,
  state,
  adm,
  aberto,
  onToggle,
  acao,
}: {
  titulo: React.ReactNode
  nota: string
  total: number
  ajuste: number | null
  state: PaymentRow['state']
  adm?: boolean
  aberto: boolean
  onToggle?: () => void
  acao?: React.ReactNode
}) {
  return (
    <div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-caption font-bold">{titulo}</div>
          <p className="text-micro text-muted">{nota}</p>
        </div>
        <p className="num shrink-0 text-caption font-bold">{brl(total)}</p>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Badge tone={PAY_UI[state].tone}>{adm ? PAY_UI[state].adm : PAY_UI[state].label}</Badge>
        {ajuste !== null && onToggle && (
          <button onClick={onToggle} className="num inline-flex min-h-11 items-center gap-1 px-1 text-micro font-semibold text-danger sm:min-h-0">
            ajuste {brl(ajuste)} <ChevronDown size={12} className={cx('transition', aberto && 'rotate-180')} />
          </button>
        )}
        {acao && <span className="ml-auto">{acao}</span>}
      </div>
    </div>
  )
}

/** Histórico de pagamentos de um creator. Usado na área dele e na ficha do ADM. */
export function Pagamentos({ creatorId, paysCommission, paysFixed = true, adm }: { creatorId: string; paysCommission: boolean; paysFixed?: boolean; adm?: boolean }) {
  const [open, setOpen] = useState<string | null>(null)
  const emb = paysCommission
  const q = useQuery((r) => r.getPaymentHistory(creatorId), [creatorId])

  return (
    <Card className="p-0">
      <div className="px-4 pb-3 pt-4">
        <SectionTitle>Pagamentos</SectionTitle>
        <p className="-mt-2 text-micro text-muted">
          {emb
            ? 'A comissão fecha sozinha no 3º dia útil do mês seguinte e não muda depois. Cancelamento posterior vira ajuste no próximo fechamento.'
            : paysFixed
              ? 'Valor fixo mensal, sem fechamento.'
              : 'Parceria em produtos: não tem comissão nem valor fixo.'}
        </p>
      </div>
      {q.loading && <div className="space-y-2 p-4 pt-0">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>}
      <ul className="divide-y divide-line">
        {(q.data ?? []).map((r) => (
          <li key={r.month} className="px-4 py-3">
            <LinhaPagamento
              titulo={monthLabel(r.month)}
              nota={payNote(r, emb)}
              total={r.total}
              ajuste={r.adjustments.length ? r.total - r.base : null}
              state={r.state}
              adm={adm}
              aberto={open === r.month}
              onToggle={() => setOpen(open === r.month ? null : r.month)}
            />
            {open === r.month && <Ajustes r={r} />}
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** Área do creator: só os pagamentos (é a aba do influencer, que não vê vendas). */
export function MeusPagamentos() {
  const { me } = useRepo()
  if (!me) return null
  return (
    <div className="rise">
      <PageHeader title="Pagamentos" />
      <Pagamentos creatorId={me.id} paysCommission={me.terms.paysCommission} paysFixed={me.terms.paysFixed} />
    </div>
  )
}
