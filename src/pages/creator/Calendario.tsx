import { CalendarDays, ChevronLeft, ChevronRight, ExternalLink, Plus } from 'lucide-react'
import { useState } from 'react'
import { DELIVERY_UI, typeColor } from '../../components/status'
import { Badge, Button, Card, cx, Empty, PageHeader, Segmented, Sheet, Skeleton } from '../../components/ui'
import type { Delivery, Post } from '../../data/contract'
import { addMonths, dayIso, dayOf, fmtDate, fmtPeriodo, monthLabel, thisMonth, today } from '../../data/format'
import { useQuery, useRepo } from '../../data/repo'
import { LancarPostModal, PostarModal, PubliqueiModal } from './PostarModal'

type Item = { post: Post; delivery: Delivery }

export function CreatorCalendario() {
  const { me } = useRepo()
  const [aba, setAba] = useState<'proximos' | 'anteriores'>('proximos')
  const [postando, setPostando] = useState<Post | null>(null)
  const [publicando, setPublicando] = useState<Post | null>(null)
  // embaixador: dia clicado na grade (com post: abre o dia; sem post: abre o Lançar post já nesse dia)
  const [diaAberto, setDiaAberto] = useState<string | null>(null)
  const [lancando, setLancando] = useState<string | null>(null)
  const q = useQuery((r) => r.myDeliveries(), ['minhas'])
  const embaixador = me?.role === 'embaixador'

  const itens = (q.data ?? [])
    .filter((x) => {
      // devolvido continua sendo tarefa mesmo com o prazo vencido: ele ainda precisa reenviar
      const futuro = x.post.endsOn >= today() || x.delivery.status === 'pendente' || x.delivery.status === 'devolvido'
      return aba === 'proximos' ? futuro : !futuro
    })
    .sort((a, b) => (aba === 'proximos' ? a.post.endsOn.localeCompare(b.post.endsOn) : b.post.endsOn.localeCompare(a.post.endsOn)))
  const doDiaAberto = diaAberto ? doDia(q.data ?? [], diaAberto) : []

  return (
    <div className="rise">
      <PageHeader title="Calendário" />

      {embaixador ? (
        <>
          {q.loading && <Skeleton className="h-80 w-full" />}
          {!q.loading && <GradeDoMes itens={q.data ?? []} onDia={(iso) => (doDia(q.data ?? [], iso).length ? setDiaAberto(iso) : setLancando(iso))} />}
        </>
      ) : (
        <>
          <Segmented
            className="mb-4"
            value={aba}
            onChange={setAba}
            options={[
              { value: 'proximos', label: 'A fazer' },
              { value: 'anteriores', label: 'Anteriores' },
            ]}
          />

          {q.loading && <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-32 w-full" />)}</div>}
          {!q.loading && itens.length === 0 && <Empty icon={<CalendarDays size={22} />} title="Nada por aqui" />}

          <div className="space-y-3">
            {itens.map((x) => (
              <CartaoPost key={x.post.id} item={x} onPostar={setPostando} onPublicar={setPublicando} />
            ))}
          </div>
        </>
      )}

      <Sheet
        open={diaAberto !== null && doDiaAberto.length > 0}
        onClose={() => setDiaAberto(null)}
        title={diaAberto ? fmtDate(diaAberto, { day: '2-digit', month: 'long' }) : ''}
        footer={
          <Button
            size="lg"
            block
            variant="secondary"
            onClick={() => {
              setLancando(diaAberto)
              setDiaAberto(null)
            }}
          >
            <Plus size={18} /> Lançar post neste dia
          </Button>
        }
      >
        <div className="space-y-3">
          {doDiaAberto.map((x) => (
            <CartaoPost
              key={x.post.id}
              item={x}
              onPostar={(p) => {
                setDiaAberto(null)
                setPostando(p)
              }}
              onPublicar={(p) => {
                setDiaAberto(null)
                setPublicando(p)
              }}
            />
          ))}
        </div>
      </Sheet>

      <PostarModal post={postando} onClose={() => setPostando(null)} />
      <PubliqueiModal post={publicando} onClose={() => setPublicando(null)} />
      <LancarPostModal dia={lancando} onClose={() => setLancando(null)} />
    </div>
  )
}

const aFazer = (d: Delivery) => d.status === 'pendente' || d.status === 'devolvido'
const postouNoDia = ({ delivery }: Item, iso: string) => !aFazer(delivery) && !!delivery.sentAt && dayIso(delivery.sentAt) === iso

/**
 * Embaixador, mesma regra do calendário do ADM (só com os posts dele): o post ocupa sempre os dias marcados
 * pela loja e aparece também no dia em que ele postou. Por conta própria: só no dia que ele escolheu.
 */
function doDia(itens: Item[], iso: string) {
  return itens.filter((x) => (x.post.own ? x.post.startsOn === iso : (x.post.startsOn <= iso && iso <= x.post.endsOn) || postouNoDia(x, iso)))
}

/** Um post do creator: dia ou período, tipo, situação e o que ele pode fazer agora. */
function CartaoPost({ item: { post, delivery }, onPostar, onPublicar }: { item: Item; onPostar: (p: Post) => void; onPublicar: (p: Post) => void }) {
  const { me } = useRepo()
  const tipos = useQuery((r) => r.listContentTypes(), ['tipos'])
  const s = DELIVERY_UI[delivery.shownStatus]
  const podePostar = aFazer(delivery)
  const periodo = post.startsOn !== post.endsOn
  // o período fica sempre à vista; depois de postado, aparece também o dia em que postou
  const postadoEm = delivery.sentAt && !podePostar ? dayIso(delivery.sentAt) : null
  return (
    <article className="overflow-hidden rounded-lg border border-line bg-white shadow-soft">
      <div className="flex">
        <div className="flex w-16 shrink-0 flex-col items-center justify-center gap-0.5 border-r border-line bg-surface py-4">
          {periodo ? (
            <>
              <span className="num text-lg font-extrabold leading-none">{dayOf(post.startsOn)}</span>
              <span className="text-micro uppercase text-faint">{fmtDate(post.startsOn, { month: 'short' })}</span>
              <span className="text-micro text-faint">a</span>
              <span className="num text-lg font-extrabold leading-none">{dayOf(post.endsOn)}</span>
              <span className="text-micro uppercase text-faint">{fmtDate(post.endsOn, { month: 'short' })}</span>
            </>
          ) : (
            <>
              <span className="text-micro uppercase text-faint">{fmtDate(post.startsOn, { weekday: 'short' })}</span>
              <span className="num text-2xl font-extrabold leading-none">{dayOf(post.startsOn)}</span>
              <span className="text-micro uppercase text-faint">{fmtDate(post.startsOn, { month: 'short' })}</span>
            </>
          )}
        </div>
        <div className="min-w-0 flex-1 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded px-2 py-0.5 text-micro font-bold text-white" style={{ background: typeColor(post.typeId) }}>
              {tipos.data?.find((t) => t.id === post.typeId)?.name ?? ''}
            </span>
            {periodo && <span className="text-micro font-semibold text-ink">Período: {fmtPeriodo(post.startsOn, post.endsOn)}</span>}
            {post.own && <span className="text-micro text-muted">por conta própria</span>}
            <Badge tone={s.tone}>{s.label}</Badge>
          </div>
          <h2 className="mt-2 text-body font-bold">{post.title}</h2>
          {postadoEm && periodo && <p className="mt-0.5 text-micro text-muted">Você postou em {fmtDate(postadoEm, { day: '2-digit', month: 'short' })}</p>}
          {post.description && <p className="mt-1 text-caption leading-relaxed text-muted">{post.description}</p>}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {podePostar && (
              <Button size="sm" onClick={() => onPostar(post)}>
                {delivery.status === 'devolvido' ? 'Enviar de novo' : me?.terms.needsApproval ? 'Enviar conteúdo' : 'Postei'}
              </Button>
            )}
            {delivery.status === 'aprovado' && (
              <Button size="sm" onClick={() => onPublicar(post)}>
                Publiquei
              </Button>
            )}
            {delivery.status === 'devolvido' && delivery.reviewComment && (
              <p className="w-full rounded-md bg-warning-50 px-3 py-2 text-micro text-warning">A loja pediu: {delivery.reviewComment}</p>
            )}
            {delivery.link && (
              <a href={delivery.link} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 px-1 text-micro font-semibold text-brand sm:min-h-0">
                <ExternalLink size={14} /> ver post
              </a>
            )}
          </div>
        </div>
      </div>
    </article>
  )
}

const SEMANA = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']

/** Embaixador: o mês inteiro em grade; clicar num dia abre os posts dele ou lança um post nele. */
function GradeDoMes({ itens, onDia }: { itens: Item[]; onDia: (iso: string) => void }) {
  const [ym, setYm] = useState(thisMonth())
  const [y, m] = ym.split('-').map(Number)
  // sempre 6 semanas, com os dias do mês anterior e do seguinte apagados (mesma grade do ADM)
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const celulas = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(y, m - 1, i - lead + 1)
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return { iso, dia: d.getDate(), fora: iso.slice(0, 7) !== ym }
  })

  return (
    <Card className="mb-5 p-2 sm:p-3">
      <div className="mb-2 flex items-center justify-between">
        <Button variant="ghost" size="sm" aria-label="Mês anterior" onClick={() => setYm(addMonths(ym, -1))}>
          <ChevronLeft size={20} />
        </Button>
        <p className="text-caption font-bold">{monthLabel(ym)}</p>
        <Button variant="ghost" size="sm" aria-label="Próximo mês" onClick={() => setYm(addMonths(ym, 1))}>
          <ChevronRight size={20} />
        </Button>
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {SEMANA.map((w) => (
          <p key={w} className="pb-1 text-center text-micro font-bold uppercase text-muted">
            {w}
          </p>
        ))}
        {celulas.map(({ iso, dia, fora }) => {
          if (fora)
            return (
              <div key={iso} aria-hidden className="min-h-14 rounded-md border border-line/70 bg-surface/60 p-1 sm:min-h-20 sm:p-1.5">
                <span className="num text-caption font-semibold text-faint">{dia}</span>
              </div>
            )
          const posts = doDia(itens, iso)
          const nome = fmtDate(iso, { day: '2-digit', month: 'long' })
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onDia(iso)}
              aria-label={posts.length ? `Posts de ${nome}` : `Lançar post em ${nome}`}
              className={cx(
                'flex min-h-14 min-w-0 flex-col items-start rounded-md border p-1 text-left active:bg-brand-50 sm:min-h-20 sm:p-1.5 sm:hover:border-brand',
                iso === today() ? 'border-brand bg-brand-50/50' : 'border-line bg-white',
              )}
            >
              <span
                className={cx(
                  'num text-caption font-semibold',
                  iso === today() ? 'grid h-6 w-6 place-items-center rounded-full bg-brand font-bold text-white' : 'text-ink',
                )}
              >
                {dia}
              </span>
              {posts.length > 0 && (
                <span className="mt-1 flex w-full flex-col gap-0.5">
                  {posts.map((x) => {
                    const postou = !x.post.own && postouNoDia(x, iso)
                    // dia do meio do período: mais claro, como no ADM (o 1º dia e o dia em que postou ficam cheios)
                    const meio = x.post.startsOn !== x.post.endsOn && iso !== x.post.startsOn && !postou
                    return (
                      <span
                        key={x.post.id}
                        className={cx(
                          'block h-1.5 w-full rounded-full sm:h-auto sm:truncate sm:rounded sm:px-1.5 sm:py-0.5 sm:text-micro sm:font-semibold sm:text-white',
                          meio && 'opacity-60',
                        )}
                        style={{ background: typeColor(x.post.typeId) }}
                      >
                        <span className="hidden sm:inline">{x.post.title}</span>
                        {postou && <span className="hidden truncate font-normal sm:block">você postou</span>}
                      </span>
                    )
                  })}
                </span>
              )}
            </button>
          )
        })}
      </div>
    </Card>
  )
}
