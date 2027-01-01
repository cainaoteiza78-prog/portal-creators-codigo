import { Download } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { PeriodPicker } from '../../components/PeriodPicker'
import { SalesChart } from '../../components/SalesChart'
import { Badge, Button, Card, Empty, Notice, PageHeader, SectionTitle, Segmented, Skeleton, Stat } from '../../components/ui'
import { toPeriod } from '../../data/calc'
import type { CreatorRole } from '../../data/contract'
import { exportXlsx } from '../../data/export'
import { brl, brlShort, fmtDate, pct as fmtPct, thisMonth } from '../../data/format'
import { useQuery, useRepo } from '../../data/repo'
import { VendasPorCupom } from './VendasPorCupom'

type Filtro = CreatorRole | 'todos'

export function Painel() {
  const { repo } = useRepo()
  const [period, setPeriod] = useState(thisMonth())
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [baixando, setBaixando] = useState(false)
  const p = toPeriod(period)
  const q = useQuery((r) => r.getDashboard(p, filtro), [p.from, p.to, filtro])
  const d = q.data

  const exportar = async () => {
    setBaixando(true)
    try {
      const [dash, orders] = await Promise.all([repo.getDashboard(p, filtro), repo.exportOrders(p, filtro)])
      await exportXlsx(`creators-${period}.xlsx`, [
        {
          sheet: 'Ranking',
          header: ['Creator', 'Tipo', 'Cupons', 'Pedidos', 'Faturamento', 'Ticket médio', 'Receita líquida', 'Fixo / comissão'],
          widths: [24, 12, 18, 10, 14, 14, 16, 16],
          rows: dash.ranking.map((r) => [r.creator.name, r.creator.role, r.coupons.join(', '), r.metrics.orders, r.metrics.revenue, r.metrics.ticket, r.metrics.net, r.pay]),
        },
        {
          sheet: 'Pedidos',
          header: ['Pedido', 'Data', 'Status', 'Cupom', 'Creator', 'Produtos', 'Descontos', 'Frete', 'Total pago', 'Receita líquida', '%', 'Comissão'],
          widths: [10, 12, 12, 12, 22, 12, 12, 10, 12, 15, 6, 12],
          rows: orders.map((o) => [o.number, o.date, o.status, o.coupon, o.creatorName, o.products, o.discount, o.shipping, o.total, o.net, o.pct || null, o.commission]),
        },
      ])
    } finally {
      setBaixando(false)
    }
  }

  return (
    <div className="rise">
      <PageHeader
        title="Painel"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker value={period} onChange={setPeriod} />
            <Button variant="secondary" onClick={exportar} disabled={baixando || q.loading}>
              <Download size={16} /> .xlsx
            </Button>
          </div>
        }
      />

      <Segmented
        className="mb-4"
        value={filtro}
        onChange={setFiltro}
        options={[
          { value: 'todos', label: 'Todos' },
          { value: 'influencer', label: 'Influenciador' },
          { value: 'embaixador', label: 'Embaixador' },
        ]}
      />

      {q.error && <Notice>{q.error}</Notice>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {q.loading || !d ? (
          [0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)
        ) : (
          <>
            <Stat tone="brand" label="Faturamento" value={brlShort(d.totals.revenue)} hint={`${fmtDate(d.period.from)} – ${fmtDate(d.period.to)}`} />
            <Stat label="Pedidos" value={String(d.totals.orders)} hint={`Ticket ${brlShort(d.totals.ticket)}`} />
            <Stat label="Receita líquida" value={brlShort(d.totals.net)} hint="Produtos − descontos" />
            <Stat
              label="Custo da parceria"
              value={brlShort(d.partnershipCost)}
              hint={d.totals.revenue ? `${fmtPct((d.partnershipCost / d.totals.revenue) * 100)} do faturamento` : 'Fixos + comissões'}
            />
          </>
        )}
      </div>

      <Card className="mt-3">
        <SectionTitle action={<span className="text-micro text-faint">sem cancelados</span>}>Faturamento no período</SectionTitle>
        <SalesChart data={d?.series} loading={q.loading} />
      </Card>

      <VendasPorCupom period={p} audience={filtro} />

      <div className="mt-6">
        <SectionTitle action={d ? <span className="text-micro text-faint">{d.ranking.length} creators</span> : undefined}>Ranking de cupons</SectionTitle>

        {q.loading && <Skeleton className="h-40 w-full" />}
        {d && d.ranking.length === 0 && <Empty title="Ninguém neste filtro" />}

        {/* celular: cartões */}
        <ul className="space-y-2 lg:hidden">
          {(d?.ranking ?? []).map((r, i) => (
            <li key={r.creator.id}>
              <Link to={`/adm/creators/${r.creator.id}`} className="block rounded-lg border border-line bg-white p-4 shadow-soft active:bg-brand-50">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 text-body font-bold">
                      <span className="num text-caption text-faint">{i + 1}</span>
                      <span className="truncate">{r.creator.name}</span>
                    </p>
                    <p className="mt-1 truncate text-micro text-muted">{r.coupons.join(', ') || 'sem vendas no período'}</p>
                  </div>
                  <Badge tone={r.creator.role === 'influencer' ? 'accent' : 'success'}>{r.creator.role === 'influencer' ? 'Influencer' : 'Embaixador'}</Badge>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-line pt-3 text-center">
                  <div>
                    <p className="text-micro text-muted">Faturamento</p>
                    <p className="num text-caption font-bold">{brlShort(r.metrics.revenue)}</p>
                  </div>
                  <div>
                    <p className="text-micro text-muted">Pedidos</p>
                    <p className="num text-caption font-bold">{r.metrics.orders}</p>
                  </div>
                  <div>
                    <p className="text-micro text-muted">{r.creator.role === 'influencer' ? 'Fixo' : 'Comissão'}</p>
                    <p className="num text-caption font-bold text-brand">{brlShort(r.pay)}</p>
                  </div>
                </div>
              </Link>
            </li>
          ))}
        </ul>

        {/* computador: tabela */}
        {d && d.ranking.length > 0 && (
          <Card className="hidden overflow-hidden p-0 lg:block">
            <table className="w-full text-caption">
              <thead>
                <tr className="border-b border-line text-left text-micro uppercase tracking-wide text-faint">
                  <th className="px-5 py-3 font-semibold">#</th>
                  <th className="py-3 font-semibold">Creator</th>
                  <th className="py-3 font-semibold">Cupom</th>
                  <th className="py-3 text-right font-semibold">Pedidos</th>
                  <th className="py-3 text-right font-semibold">Faturamento</th>
                  <th className="py-3 text-right font-semibold">Ticket</th>
                  <th className="py-3 text-right font-semibold">Líquida</th>
                  <th className="px-5 py-3 text-right font-semibold">Fixo / comissão</th>
                </tr>
              </thead>
              <tbody>
                {d.ranking.map((r, i) => (
                  <tr key={r.creator.id} className="border-b border-line last:border-0 hover:bg-brand-50/60">
                    <td className="num px-5 py-3 text-faint">{i + 1}</td>
                    <td className="py-3">
                      <Link to={`/adm/creators/${r.creator.id}`} className="font-bold hover:text-brand">
                        {r.creator.name}
                      </Link>
                      <div className="mt-1">
                        <Badge tone={r.creator.role === 'influencer' ? 'accent' : 'success'}>{r.creator.role === 'influencer' ? 'Influencer' : 'Embaixador'}</Badge>
                      </div>
                    </td>
                    <td className="py-3 text-muted">{r.coupons.join(', ') || '—'}</td>
                    <td className="num py-3 text-right">{r.metrics.orders}</td>
                    <td className="num py-3 text-right font-bold">{brl(r.metrics.revenue)}</td>
                    <td className="num py-3 text-right text-muted">{brl(r.metrics.ticket)}</td>
                    <td className="num py-3 text-right text-muted">{brl(r.metrics.net)}</td>
                    <td className="num px-5 py-3 text-right font-bold text-brand">{brl(r.pay)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </div>
    </div>
  )
}
