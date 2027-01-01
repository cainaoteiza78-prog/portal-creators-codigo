import { useState } from 'react'
import { Navigate } from 'react-router'
import { PeriodPicker } from '../../components/PeriodPicker'
import { SalesChart } from '../../components/SalesChart'
import { Card, Notice, PageHeader, SectionTitle, Skeleton, Stat } from '../../components/ui'
import { toPeriod } from '../../data/calc'
import { brlShort, thisMonth } from '../../data/format'
import { useQuery, useRepo } from '../../data/repo'
import { Pagamentos } from './MeusPagamentos'

export function Vendas() {
  const { me } = useRepo()
  if (me?.role === 'influencer') return <Navigate to="/c/pagamentos" replace />
  return <VendasEmbaixador />
}

function VendasEmbaixador() {
  const { me } = useRepo()
  const [period, setPeriod] = useState(thisMonth())
  const p = toPeriod(period)
  // só os totais e o gráfico: a lista de pedidos não aparece para o creator
  const q = useQuery((r) => (me ? r.getSales(me.id, p, { limit: 1 }) : Promise.resolve(null)), [me?.id, p.from, p.to])

  if (!me) return null
  const d = q.data
  const m = d?.metrics

  return (
    <div className="rise">
      <PageHeader title="Vendas" action={<PeriodPicker value={period} onChange={setPeriod} />} />

      {q.error && <Notice>{q.error}</Notice>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {q.loading && !d ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)
        ) : (
          <>
            <Stat label="Faturamento" value={brlShort(m?.revenue ?? 0)} />
            <Stat label="Pedidos" value={String(m?.orders ?? 0)} hint={`Ticket ${brlShort(m?.ticket ?? 0)}`} />
            <Stat label="Receita líquida" value={brlShort(m?.net ?? 0)} hint="Produtos − descontos" />
            <Stat tone="brand" label="Comissão" value={brlShort(m?.commission ?? 0)} hint="Receita líquida × seu %" />
          </>
        )}
      </div>

      <Card className="mt-3">
        <SectionTitle>Faturamento no período</SectionTitle>
        <SalesChart data={d?.series} loading={q.loading && !d} />
      </Card>

      <div className="mt-3">
        <Pagamentos creatorId={me.id} paysCommission={me.terms.paysCommission} />
      </div>
    </div>
  )
}
