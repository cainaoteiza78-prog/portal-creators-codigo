import { BadgeCheck, Hand, Package, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { Badge, Button, Card, Empty, Notice, PageHeader, SectionTitle, Skeleton, Stat } from '../../components/ui'
import type { ShipmentRow } from '../../data/contract'
import { addMonths, fmtDate, monthLabel, monthName, thisMonth } from '../../data/format'
import { useAction, useQuery } from '../../data/repo'

/** Por que essa pessoa recebe (ou não) produto no mês. */
function motivo(r: ShipmentRow) {
  if (r.rule === 'sempre') return 'Recebe todo mês'
  if (r.rule === 'manual') return 'O ADM decide caso a caso'
  if (r.primeiroMes) return '1º mês de parceria: garantido'
  const p = r.previous
  if (!p) return 'Pela cota de conteúdo'
  const feito = `${p.stories}/${p.quotaStories} stories · ${p.reels}/${p.quotaReels} reels em ${monthName(p.month)}`
  return p.met ? `Bateu a cota: ${feito}` : `Não bateu a cota: ${feito}`
}

export function Envios() {
  const [month, setMonth] = useState(thisMonth())
  const { run, busy, error } = useAction()
  const q = useQuery((r) => r.listShipments(month), [month])

  const linhas = q.data ?? []
  const comDireito = linhas.filter((r) => r.entitled)
  const liberados = linhas.filter((r) => r.releasedAt)
  const pendentes = comDireito.filter((r) => !r.releasedAt)
  const semDireito = linhas.filter((r) => !r.entitled && !r.releasedAt)

  const lista = (titulo: string, rows: ShipmentRow[], vazio: string) => (
    <Card className="mt-4 p-0">
      <div className="px-4 pb-1 pt-4">
        <SectionTitle>{titulo}</SectionTitle>
      </div>
      {rows.length === 0 && (
        <div className="p-4">
          <Empty title={vazio} />
        </div>
      )}
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.creator.id} className="px-4 py-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <Link to={`/adm/creators/${r.creator.id}`} className="text-caption font-bold hover:text-brand">
                  {r.creator.name}
                </Link>
                <p className="mt-0.5 text-micro text-muted">{motivo(r)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {r.releasedAt ? <Badge tone="success">Liberado {fmtDate(r.releasedAt)}</Badge> : r.entitled ? <Badge tone="warning">A liberar</Badge> : <Badge>Sem direito</Badge>}
                <Button
                  size="sm"
                  variant={r.releasedAt ? 'ghost' : 'secondary'}
                  disabled={busy}
                  onClick={() => run((repo) => repo.setShipment(r.creator.id, month, !r.releasedAt))}
                >
                  {r.releasedAt ? (
                    <>
                      <Undo2 size={15} /> Desfazer
                    </>
                  ) : (
                    'Liberar'
                  )}
                </Button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )

  return (
    <div className="rise">
      <PageHeader
        title="Envio de produtos"
        action={
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" onClick={() => setMonth(addMonths(month, -1))} aria-label="Mês anterior">
              ‹
            </Button>
            <p className="w-40 text-center text-caption font-bold">{monthLabel(month)}</p>
            <Button variant="ghost" size="sm" onClick={() => setMonth(addMonths(month, 1))} aria-label="Próximo mês">
              ›
            </Button>
          </div>
        }
      />

      <p className="mb-4 flex items-start gap-2 text-caption text-muted">
        <Package size={16} className="mt-0.5 shrink-0 text-brand" />
        Quem recebe pela cota precisa ter batido a meta de conteúdo no mês anterior. O 1º mês de parceria é garantido.
      </p>

      {(q.error || error) && <Notice>{q.error ?? error}</Notice>}
      {q.loading && <Skeleton className="h-40 w-full" />}

      {!q.loading && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Stat size="sm" label="Com direito" value={String(comDireito.length)} />
            <Stat size="sm" label="Liberados" value={String(liberados.length)} />
            <Stat size="sm" label="A liberar" value={String(pendentes.length)} />
          </div>

          {lista('A liberar', pendentes, 'Ninguém esperando')}
          {liberados.length > 0 && lista('Já liberados', liberados, '—')}
          {lista('Sem direito neste mês', semDireito, 'Todo mundo tem direito')}

          <p className="mt-4 flex items-start gap-2 text-micro text-muted">
            <BadgeCheck size={14} className="mt-0.5 shrink-0" /> "Liberar" registra que o produto foi enviado neste mês.
            <Hand size={14} className="mt-0.5 shrink-0" /> Quem é "manual" só recebe se você liberar.
          </p>
        </>
      )}
    </div>
  )
}
