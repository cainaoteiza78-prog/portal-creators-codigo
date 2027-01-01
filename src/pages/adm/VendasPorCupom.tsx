import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Info, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge, Card, cx, Empty, Input, Notice, SectionTitle, Skeleton } from '../../components/ui'
import { Link } from 'react-router'
import type { CreatorRole, Period, StoreCoupon } from '../../data/contract'
import { brl } from '../../data/format'
import { useQuery } from '../../data/repo'

// Tabela "Vendas por cupom" do painel (só ADM): cupons da loja acompanhados pelo portal.
// Vendas, bruta, descontos, líquida e frete contam só pedidos pagos; cancelados e
// reembolsados aparecem à parte em "Cancelamentos"; pendentes ficam fora (somas no banco).

interface Linha {
  cupom: string
  creator: StoreCoupon['creator']
  vendas: number
  bruta: number
  descontos: number
  cancelamentos: number
  liquida: number
  frete: number
  total: number
}
type Coluna = Exclude<keyof Linha, 'creator'>

const POR_PAGINA = 10
const r2 = (n: number) => Math.round(n * 100) / 100

const COLUNAS: { key: Coluna; label: string }[] = [
  { key: 'cupom', label: 'Cupom' },
  { key: 'vendas', label: 'Vendas' },
  { key: 'bruta', label: 'Receita bruta' },
  { key: 'descontos', label: 'Descontos' },
  { key: 'cancelamentos', label: 'Cancelamentos' },
  { key: 'liquida', label: 'Receita líquida' },
  { key: 'frete', label: 'Frete' },
  { key: 'total', label: 'Receita total' },
]

const paraLinha = (c: StoreCoupon): Linha => ({
  cupom: c.code,
  creator: c.creator,
  vendas: c.orders,
  bruta: c.gross,
  descontos: c.discounts,
  cancelamentos: c.cancelled,
  liquida: c.net,
  frete: c.shipping,
  total: c.total,
})

function somar(linhas: Linha[]): Omit<Linha, 'cupom' | 'creator'> {
  const t = { vendas: 0, bruta: 0, descontos: 0, cancelamentos: 0, liquida: 0, frete: 0, total: 0 }
  for (const l of linhas) for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] += l[k]
  for (const k of Object.keys(t) as (keyof typeof t)[]) if (k !== 'vendas') t[k] = r2(t[k])
  return t
}

const moeda = (k: Coluna, v: number) => {
  if (k === 'vendas') return String(v)
  if (k === 'descontos') return v ? `−${brl(v)}` : brl(0)
  return brl(v)
}

export function VendasPorCupom({ period, audience }: { period: Period; audience: CreatorRole | 'todos' }) {
  const q = useQuery((r) => r.listStoreCoupons(period, audience), [period.from, period.to, audience])
  const [busca, setBusca] = useState('')
  const [ordem, setOrdem] = useState<{ col: Coluna; desc: boolean }>({ col: 'total', desc: true })
  const [pagina, setPagina] = useState(0)
  const [ajuda, setAjuda] = useState(false)

  const linhas = useMemo(() => (q.data ?? []).map(paraLinha), [q.data])
  const filtradas = useMemo(() => {
    const termo = busca.trim().toUpperCase()
    const f = termo ? linhas.filter((l) => l.cupom.includes(termo) || l.creator?.name.toUpperCase().includes(termo)) : linhas
    const dir = ordem.desc ? -1 : 1
    return [...f].sort((a, b) => {
      const x = a[ordem.col]
      const y = b[ordem.col]
      const c = typeof x === 'string' ? x.localeCompare(y as string, 'pt-BR') : x - (y as number)
      return c * dir || a.cupom.localeCompare(b.cupom)
    })
  }, [linhas, busca, ordem])
  const totais = useMemo(() => somar(filtradas), [filtradas])
  const maior = Math.max(0, ...filtradas.map((l) => l.total))

  const paginas = Math.max(1, Math.ceil(filtradas.length / POR_PAGINA))
  const atual = Math.min(pagina, paginas - 1)
  const visiveis = filtradas.slice(atual * POR_PAGINA, (atual + 1) * POR_PAGINA)

  const ordenar = (col: Coluna) => {
    setOrdem((o) => (o.col === col ? { col, desc: !o.desc } : { col, desc: col !== 'cupom' }))
    setPagina(0)
  }

  return (
    <Card className="mt-6 p-0">
      <div className="px-4 pt-4">
        <SectionTitle>
          <span className="inline-flex items-center gap-1">
            Vendas por cupom
            <button
              type="button"
              onClick={() => setAjuda(!ajuda)}
              aria-expanded={ajuda}
              aria-label="Como os valores são calculados"
              className="grid size-11 place-items-center rounded-full text-brand hover:bg-brand-50 sm:size-8"
            >
              <Info size={16} />
            </button>
          </span>
        </SectionTitle>
        {ajuda && (
          <div className="-mt-1 mb-3">
            <Notice tone="brand">
              Cupons da loja acompanhados pelo portal (tela Cupons). Só pedidos pagos entram em vendas e receitas. Receita líquida = bruta − descontos. Receita total = líquida + frete. Cancelamentos = valor dos pedidos cancelados ou
              reembolsados no período. Pedidos pendentes ficam fora.
            </Notice>
          </div>
        )}
        <label className="relative mb-3 block sm:ml-auto sm:w-72">
          <span className="sr-only">Pesquisar cupom</span>
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-faint" />
          <Input
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value)
              setPagina(0)
            }}
            placeholder={`Pesquisar ${linhas.length} ${linhas.length === 1 ? 'cupom' : 'cupons'}…`}
            className="h-11 pl-10"
          />
        </label>
      </div>

      {q.error && (
        <div className="px-4 pb-4">
          <Notice>{q.error}</Notice>
        </div>
      )}
      {q.loading && !q.data && (
        <div className="px-4 pb-4">
          <Skeleton className="h-48 w-full" />
        </div>
      )}
      {q.data && filtradas.length === 0 && (
        <div className="px-4 pb-4">
          <Empty title={busca ? 'Nenhum cupom com esse nome' : 'Nenhuma venda com cupom no período'} />
        </div>
      )}

      {q.data && filtradas.length > 0 && (
        <>
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full min-w-[780px] text-caption">
              <thead>
                <tr className="border-b border-line bg-surface">
                  {COLUNAS.map((c, i) => {
                    const ativa = ordem.col === c.key
                    const Seta = ativa ? (ordem.desc ? ArrowDown : ArrowUp) : ArrowUpDown
                    return (
                      <th
                        key={c.key}
                        aria-sort={ativa ? (ordem.desc ? 'descending' : 'ascending') : 'none'}
                        className={cx('p-0 font-semibold', i === 0 && 'sticky left-0 z-10 bg-surface')}
                      >
                        <button
                          type="button"
                          onClick={() => ordenar(c.key)}
                          className={cx(
                            'flex min-h-11 w-full items-center gap-1 whitespace-nowrap px-2 text-micro font-bold text-ink hover:text-brand',
                            i === 0 ? 'justify-start pl-4' : 'justify-end',
                            i === COLUNAS.length - 1 && 'pr-4',
                          )}
                        >
                          {c.label}
                          <Seta size={13} className={ativa ? 'text-brand' : 'text-faint'} />
                        </button>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {visiveis.map((l) => (
                  <tr key={l.cupom} className="group border-b border-line hover:bg-brand-50/60">
                    <td className="sticky left-0 z-10 whitespace-nowrap bg-white py-2 pl-4 pr-3 group-hover:bg-brand-50">
                      <span className="block font-semibold">{l.cupom}</span>
                      {l.creator ? (
                        <Link to={`/adm/creators/${l.creator.id}`} className="flex min-h-11 max-w-40 items-center truncate text-micro text-brand hover:underline sm:block sm:min-h-0">
                          {l.creator.name}
                        </Link>
                      ) : (
                        <Link to="/adm/cupons" className="inline-flex min-h-11 items-center sm:min-h-0">
                          <Badge className="mt-0.5 px-2 py-0">sem creator</Badge>
                        </Link>
                      )}
                    </td>
                    <td className="num px-2 py-2.5 text-right">{l.vendas}</td>
                    <td className="num px-2 py-2.5 text-right">{brl(l.bruta)}</td>
                    <td className="num px-2 py-2.5 text-right text-muted">{moeda('descontos', l.descontos)}</td>
                    <td className={cx('num px-2 py-2.5 text-right', l.cancelamentos ? 'text-danger' : 'text-muted')}>{brl(l.cancelamentos)}</td>
                    <td className="num px-2 py-2.5 text-right">{brl(l.liquida)}</td>
                    <td className="num px-2 py-2.5 text-right text-muted">{brl(l.frete)}</td>
                    <td className="relative whitespace-nowrap py-2.5 pl-2 pr-4 text-right">
                      <span
                        aria-hidden
                        className="absolute inset-y-1 left-0 rounded-sm bg-brand-100/70"
                        style={{ width: `${maior ? (l.total / maior) * 70 : 0}%` }}
                      />
                      <span className="num relative font-bold">{brl(l.total)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-surface font-bold">
                  <td className="sticky left-0 z-10 bg-surface py-3 pl-4 pr-3" title={busca ? 'Soma dos cupons encontrados na pesquisa' : 'Soma de todos os cupons do período'}>
                    Total{busca ? ' (pesquisa)' : ''}
                  </td>
                  {COLUNAS.slice(1).map((c, i) => (
                    <td key={c.key} className={cx('num whitespace-nowrap px-2 py-3 text-right', i === COLUNAS.length - 2 && 'pr-4')}>
                      {moeda(c.key, totais[c.key as keyof typeof totais])}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>

          {paginas > 1 && (
            <nav className="flex flex-wrap items-center justify-end gap-1 px-3 py-2" aria-label="Páginas">
              <button
                type="button"
                aria-label="Página anterior"
                disabled={atual === 0}
                onClick={() => setPagina(atual - 1)}
                className="grid size-11 place-items-center rounded-full text-muted hover:bg-brand-50 disabled:opacity-40 sm:size-9"
              >
                <ChevronLeft size={18} />
              </button>
              {Array.from({ length: paginas }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  aria-current={i === atual ? 'page' : undefined}
                  onClick={() => setPagina(i)}
                  className={cx('num grid size-11 place-items-center rounded-full text-caption font-bold sm:size-9', i === atual ? 'bg-brand text-white' : 'text-muted hover:bg-brand-50')}
                >
                  {i + 1}
                </button>
              ))}
              <button
                type="button"
                aria-label="Próxima página"
                disabled={atual === paginas - 1}
                onClick={() => setPagina(atual + 1)}
                className="grid size-11 place-items-center rounded-full text-muted hover:bg-brand-50 disabled:opacity-40 sm:size-9"
              >
                <ChevronRight size={18} />
              </button>
            </nav>
          )}
        </>
      )}
    </Card>
  )
}
