import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { brl } from '../data/calc'
import type { SeriesPoint } from '../data/contract'
import { Skeleton } from './ui'

export function SalesChart({ data, loading }: { data?: SeriesPoint[]; loading?: boolean }) {
  if (loading || !data) return <Skeleton className="h-48 w-full" />
  const max = Math.max(0, ...data.map((d) => d.value))
  return (
    <div className="h-48 w-full sm:h-56">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 2, left: -12, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#e6ebee" />
          <XAxis dataKey="label" tick={{ fill: '#728591', fontSize: 12 }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={10} />
          <YAxis
            tick={{ fill: '#9aa9b2', fontSize: 12 }}
            axisLine={false}
            tickLine={false}
            width={44}
            tickFormatter={(v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1).replace('.0', '').replace('.', ',')}k` : String(v))}
          />
          <Tooltip
            cursor={{ fill: 'rgba(69,101,120,0.06)' }}
            contentStyle={{ background: '#fff', border: '1px solid #e6ebee', borderRadius: 12, fontSize: 13, boxShadow: '0 10px 30px rgba(34,51,61,.1)' }}
            labelStyle={{ color: '#728591', fontWeight: 600 }}
            formatter={(v) => [brl(Number(v)), 'Faturamento']}
          />
          <Bar dataKey="value" radius={[6, 6, 3, 3]} maxBarSize={26}>
            {data.map((d, i) => (
              <Cell key={i} fill={d.value === max && max > 0 ? '#456578' : '#dbe5eb'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
