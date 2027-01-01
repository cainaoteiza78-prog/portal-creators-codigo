import { CalendarX, Check, ChevronLeft, ChevronRight, ExternalLink, FileVideo, ImagePlus, Link2, Pencil, Plus, Trash2, Undo2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { DELIVERY_UI, typeColor } from '../../components/status'
import { Badge, Button, Card, cx, Empty, Field, Input, Notice, PageHeader, Segmented, Select, Sheet, Skeleton, Textarea } from '../../components/ui'
import { FREE_POST_TYPE, type ContractEnd, type CreatorRole, type Delivery, type DeliveryFile, type PostWithDeliveries } from '../../data/contract'
import { addMonths, dayIso, daysBetween, dayOf, fmtDate, fmtRange, monthLabel, thisMonth, today } from '../../data/format'
import { useAction, useQuery, useRepo } from '../../data/repo'

const SEMANA = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom']

export function AdmCalendario() {
  const [audience, setAudience] = useState<CreatorRole>('influencer')
  const [ym, setYm] = useState(thisMonth())
  const [novo, setNovo] = useState<string | null>(null)
  const [aberto, setAberto] = useState<string | null>(null)
  const [editando, setEditando] = useState<PostWithDeliveries | null>(null)
  // embaixador: dia clicado dentro de um post (quem postou nele) e a entrega aberta a partir dele
  const [dia, setDia] = useState<{ postId: string; iso: string } | null>(null)
  const [entrega, setEntrega] = useState<{ postId: string; creatorId: string; iso: string } | null>(null)

  const posts = useQuery((r) => r.listPosts(ym, audience), [ym, audience])
  // fins de contrato do mês: aparecem no dia, para programar renovação
  const todosFins = useQuery((r) => r.listContractEnds(ym), [ym])
  const fins = (todosFins.data ?? []).filter((f) => f.creator.role === audience)
  const [fim, setFim] = useState<ContractEnd | null>(null)
  const fimDoDia = (iso: string) => fins.filter((f) => f.contractEnd === iso)
  const tipos = useQuery((r) => r.listContentTypes(), ['tipos'])
  const nomeTipo = (id: string) => tipos.data?.find((t) => t.id === id)?.name ?? ''

  const [y, m] = ym.split('-').map(Number)
  // sempre 6 semanas: os dias do mês anterior e do seguinte aparecem apagados, como no calendário do sistema
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7
  const celulas = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(y, m - 1, i - lead + 1)
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return { iso, dia: d.getDate(), fora: iso.slice(0, 7) !== ym }
  })
  const doDia = (iso: string) =>
    (posts.data ?? []).flatMap((p) => {
      const quem = p.deliveries.filter((d) => postou(d) && dayIso(d.sentAt!) === iso).map((d) => d.creatorName)
      const noPeriodo = p.startsOn <= iso && iso <= p.endsOn
      // embaixador: o post ocupa sempre os dias marcados; o clique no dia mostra quem postou nele
      // (quem postou fora do período aparece também no dia em que postou)
      if (audience === 'embaixador') return noPeriodo || quem.length ? [{ post: p, quem, faltam: 0 }] : []
      // influencer: enquanto o post não foi postado (ou ainda não tem creator), ele ocupa os dias definidos;
      // quem já postou aparece só no dia em que postou (quando todos postam, os dias definidos ficam livres)
      const aberto = p.deliveries.length === 0 || p.deliveries.some((d) => !postou(d))
      const faltam = aberto && noPeriodo ? p.deliveries.filter((d) => !postou(d)).length : 0
      return quem.length || (aberto && noPeriodo) ? [{ post: p, quem, faltam }] : []
    })
  const doPost = (id: string | undefined) => (posts.data ?? []).find((p) => p.id === id) ?? null

  return (
    <div className="rise">
      <PageHeader
        title="Calendário"
        action={
          <Button onClick={() => setNovo(ym === thisMonth() ? today() : `${ym}-01`)}>
            <Plus size={18} /> Novo post
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={audience}
          onChange={setAudience}
          options={[
            { value: 'influencer', label: 'Influenciador' },
            { value: 'embaixador', label: 'Embaixador' },
          ]}
        />
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" aria-label="Mês anterior" onClick={() => setYm(addMonths(ym, -1))}>
            <ChevronLeft size={20} />
          </Button>
          <p className="w-40 text-center text-caption font-bold">{monthLabel(ym)}</p>
          <Button variant="ghost" size="sm" aria-label="Próximo mês" onClick={() => setYm(addMonths(ym, 1))}>
            <ChevronRight size={20} />
          </Button>
        </div>
      </div>

      {posts.error && <Notice>{posts.error}</Notice>}
      {posts.loading && <Skeleton className="h-64 w-full" />}

      {/* celular: lista */}
      {!posts.loading && (
        <div className="space-y-2 lg:hidden">
          {fins.map((f) => (
            <button
              key={f.creator.id}
              onClick={() => setFim(f)}
              className="flex w-full items-center gap-3 rounded-lg border border-danger/30 bg-danger-50 p-3 text-left active:bg-danger-50/70"
            >
              <span className="w-12 shrink-0 text-center">
                <span className="num block text-xl font-extrabold leading-none">{dayOf(f.contractEnd)}</span>
                <span className="block text-micro uppercase text-faint">{fmtDate(f.contractEnd, { weekday: 'short' })}</span>
              </span>
              <CalendarX size={18} className="shrink-0 text-danger" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-caption font-bold">Fim de contrato</span>
                <span className="block truncate text-micro text-muted">{f.creator.name}</span>
              </span>
            </button>
          ))}
          {posts.data?.length === 0 && <Empty title="Nenhum post neste mês">Crie o primeiro pelo botão acima.</Empty>}
          {(posts.data ?? []).map((p) => {
            const atrasadas = p.deliveries.filter((d) => d.shownStatus === 'atrasado').length
            return (
              <button key={p.id} onClick={() => setAberto(p.id)} className="flex w-full items-center gap-3 rounded-lg border border-line bg-white p-3 text-left shadow-soft active:bg-brand-50">
                <span className="w-12 shrink-0 text-center">
                  <span className="num block text-xl font-extrabold leading-none">{dayOf(p.startsOn)}</span>
                  <span className="block text-micro uppercase text-faint">{p.startsOn === p.endsOn ? fmtDate(p.startsOn, { weekday: 'short' }) : `até ${dayOf(p.endsOn)}`}</span>
                </span>
                <span className="h-11 w-1.5 shrink-0 rounded-full" style={{ background: typeColor(p.typeId) }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-caption font-bold">{p.title}</span>
                  <span className="block text-micro text-muted">
                    {p.own
                      ? `${fmtRange(p.startsOn, p.endsOn)} · por conta própria · ${p.deliveries[0]?.creatorName ?? ''}`
                      : `${fmtRange(p.startsOn, p.endsOn)} · ${nomeTipo(p.typeId)} · ${p.deliveries.length} creators`}
                  </span>
                </span>
                {atrasadas > 0 && <Badge tone="danger">{atrasadas} atrasado</Badge>}
              </button>
            )
          })}
        </div>
      )}

      {/* computador: grade */}
      {!posts.loading && (
        <Card className="hidden p-3 lg:block">
          <div className="grid grid-cols-7 gap-1.5">
            {SEMANA.map((w) => (
              <p key={w} className="pb-1 text-center text-micro font-bold uppercase tracking-wide text-muted">
                {w}
              </p>
            ))}
            {celulas.map(({ iso, dia: d, fora }) => {
              // dia de outro mês: só o número, apagado, como indisponível
              if (fora)
                return (
                  <div key={iso} aria-hidden className="min-h-24 rounded-md border border-line/70 bg-surface/60 p-1.5">
                    <span className="num text-caption font-semibold text-faint">{d}</span>
                  </div>
                )
              return (
                <div key={iso} className={cx('group min-h-24 rounded-md border p-1.5', iso === today() ? 'border-brand bg-brand-50/50' : 'border-line bg-white')}>
                  <div className="flex items-center justify-between">
                    <span
                      className={cx(
                        'num text-caption font-semibold',
                        iso === today() ? 'grid h-6 w-6 place-items-center rounded-full bg-brand font-bold text-white' : 'text-ink',
                      )}
                    >
                      {d}
                    </span>
                    <button onClick={() => setNovo(iso)} className="rounded p-0.5 text-faint opacity-0 hover:text-brand group-hover:opacity-100" aria-label={`Novo post em ${d}`}>
                      <Plus size={14} />
                    </button>
                  </div>
                  <div className="mt-1 space-y-1">
                    {fimDoDia(iso).map((f) => (
                      <button
                        key={f.creator.id}
                        onClick={() => setFim(f)}
                        title={`Fim de contrato · ${f.creator.name}`}
                        className="flex w-full items-center gap-1 truncate rounded border border-danger/30 bg-danger-50 px-1.5 py-1 text-left text-micro font-semibold text-danger"
                      >
                        <CalendarX size={12} className="shrink-0" /> <span className="truncate">{f.creator.name}</span>
                      </button>
                    ))}
                    {doDia(iso).map(({ post: p, quem, faltam }) => {
                      const meio = p.startsOn !== p.endsOn && iso !== p.startsOn && quem.length === 0
                      const nomes = quem.map((n) => n.split(' ')[0]).join(', ')
                      const resumo = [quem.length ? `postou: ${quem.join(', ')}` : '', faltam ? `faltam ${faltam} de ${p.deliveries.length}` : ''].filter(Boolean).join(' · ')
                      const titulo = p.own ? `${(p.deliveries[0]?.creatorName ?? '').split(' ')[0]} · por conta própria` : p.title
                      return (
                        <button
                          key={p.id}
                          onClick={() => (audience === 'embaixador' ? setDia({ postId: p.id, iso }) : setAberto(p.id))}
                          title={`${p.title} · ${fmtRange(p.startsOn, p.endsOn)}${resumo ? ` · ${resumo}` : ''}`}
                          className={cx('block w-full truncate rounded px-1.5 py-1 text-left text-micro font-semibold text-white', meio && 'opacity-60')}
                          style={{ background: typeColor(p.typeId) }}
                        >
                          {titulo}
                          {quem.length > 0 && !p.own && <span className="block truncate font-normal">postou: {nomes}</span>}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </Card>
      )}

      <FormPost open={novo !== null} dia={novo ?? today()} audience={audience} tipos={tipos.data ?? []} onClose={() => setNovo(null)} />
      {editando && (
        <FormPost
          key={editando.id}
          open
          post={editando}
          dia={editando.startsOn}
          audience={editando.audience}
          tipos={tipos.data ?? []}
          onClose={() => {
            // volta para o detalhe do post (se ele continuar neste mês)
            setAberto(editando.id)
            setEditando(null)
          }}
        />
      )}
      <DetalhePost
        post={editando ? null : ((posts.data ?? []).find((p) => p.id === aberto) ?? null)}
        tipo={nomeTipo}
        onClose={() => setAberto(null)}
        onEdit={setEditando}
      />
      <DiaDoPost
        post={dia ? doPost(dia.postId) : null}
        iso={dia?.iso ?? ''}
        onClose={() => setDia(null)}
        onEntrega={(creatorId) => {
          if (dia) setEntrega({ postId: dia.postId, creatorId, iso: dia.iso })
          setDia(null)
        }}
        onPost={() => {
          if (dia) setAberto(dia.postId)
          setDia(null)
        }}
      />
      <DetalheEntrega
        post={entrega ? doPost(entrega.postId) : null}
        creatorId={entrega?.creatorId ?? ''}
        onClose={() => {
          // volta para o dia de onde a entrega foi aberta
          setDia(entrega && { postId: entrega.postId, iso: entrega.iso })
          setEntrega(null)
        }}
      />
      <DetalheFimDeContrato fim={fim} onClose={() => setFim(null)} />
    </div>
  )
}

/** Criar um post ou, com `post`, mudar um que já está programado. */
function FormPost({
  open,
  dia,
  audience,
  tipos,
  post,
  onClose,
}: {
  open: boolean
  dia: string
  audience: CreatorRole
  tipos: { id: string; name: string }[]
  post?: PostWithDeliveries
  onClose: () => void
}) {
  const { run, busy, error, setError } = useAction()
  const vazio = post
    ? { title: post.title, typeId: post.typeId, periodo: post.startsOn !== post.endsOn, dia: post.startsOn, ate: post.endsOn, description: post.description }
    : { title: '', typeId: '', periodo: false, dia, ate: dia, description: '' }
  const [f, setF] = useState(vazio)
  const [escolhidos, setEscolhidos] = useState<string[]>(post ? post.deliveries.map((d) => d.creatorId) : [])
  const pessoas = useQuery((r) => r.listCreators(audience, thisMonth()), [audience])
  const ativos = (pessoas.data ?? []).filter((p) => p.profile.active)
  // na edição, quem já está no post aparece mesmo com o acesso desativado
  const jaNoPost = post?.deliveries ?? []
  const opcoes = [
    ...ativos.map((p) => ({ id: p.profile.id, name: p.profile.name })),
    ...jaNoPost.filter((d) => !ativos.some((p) => p.profile.id === d.creatorId)).map((d) => ({ id: d.creatorId, name: d.creatorName })),
  ]
  // quem já enviou conteúdo não sai do post: a entrega é comprovação e conta na cota
  const travado = (id: string) => jaNoPost.some((d) => d.creatorId === id && d.status !== 'pendente')
  const todos = opcoes.length > 0 && opcoes.every((o) => escolhidos.includes(o.id))
  const [ultimoDia, setUltimoDia] = useState(dia)
  if (dia !== ultimoDia) {
    setUltimoDia(dia)
    setF((s) => ({ ...s, dia, ate: s.ate < dia ? dia : s.ate }))
  }
  // embaixador escolhe o formato; influencer começa no primeiro formato definido
  const padrao = audience === 'embaixador' ? FREE_POST_TYPE : (tipos.find((t) => t.id !== FREE_POST_TYPE)?.id ?? '')
  const tipo = f.typeId || padrao
  const periodo = f.periodo
  const ate = periodo ? f.ate : f.dia

  const enviar = () => {
    const input = { title: f.title, typeId: tipo, startsOn: f.dia, endsOn: ate, audience, description: f.description, creatorIds: escolhidos }
    return run(
      (r) => (post ? r.updatePost(post.id, input) : r.createPost(input)),
      () => {
        if (!post) {
          setF(vazio)
          setEscolhidos([])
        }
        onClose()
      },
    )
  }

  return (
    <Sheet
      open={open}
      onClose={() => {
        setError(null)
        onClose()
      }}
      title={`${post ? 'Editar post' : 'Novo post'} · ${audience === 'influencer' ? 'Influenciador' : 'Embaixador'}`}
      footer={
        <Button size="lg" block onClick={enviar} disabled={busy}>
          {post ? (busy ? 'Salvando…' : 'Salvar alterações') : busy ? 'Criando…' : 'Criar post'}
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Título">
          {(id) => <Input id={id} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={audience === 'embaixador' ? "Demonstração de campanha temática" : 'Stories da promo data casada'} />}
        </Field>
        <Field label="Tipo de post" hint={tipo === FREE_POST_TYPE ? 'O creator escolhe o formato: story, reels, feed…' : undefined}>
          {(id) => (
            <Select id={id} value={tipo} onChange={(e) => setF({ ...f, typeId: e.target.value })}>
              {[...tipos].sort((a, b) => Number(b.id === FREE_POST_TYPE) - Number(a.id === FREE_POST_TYPE)).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div>
          <p className="mb-1.5 text-caption font-semibold text-ink">Quando</p>
          <Segmented
            value={f.periodo ? 'periodo' : 'dia'}
            onChange={(v) => setF({ ...f, periodo: v === 'periodo', ate: f.ate < f.dia ? f.dia : f.ate })}
            options={[
              { value: 'dia', label: 'Um dia' },
              { value: 'periodo', label: 'Período' },
            ]}
          />
          {periodo ? (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Field label="De">{(id) => <Input id={id} type="date" value={f.dia} onChange={(e) => setF({ ...f, dia: e.target.value, ate: f.ate < e.target.value ? e.target.value : f.ate })} />}</Field>
              <Field label="Até">{(id) => <Input id={id} type="date" value={f.ate} min={f.dia} onChange={(e) => setF({ ...f, ate: e.target.value })} />}</Field>
            </div>
          ) : (
            <div className="mt-3">
              <Field label="Dia">{(id) => <Input id={id} type="date" value={f.dia} onChange={(e) => setF({ ...f, dia: e.target.value })} />}</Field>
            </div>
          )}
          <p className="mt-1.5 text-micro text-muted">
            {periodo && ate >= f.dia ? `${daysBetween(f.dia, ate)} ${daysBetween(f.dia, ate) === 1 ? 'dia' : 'dias'} · ` : ''}
            {audience === 'embaixador' && periodo ? 'No calendário, clique num dia do período para ver quem postou nele. ' : ''}O creator posta no horário que preferir{periodo ? ', dentro do período' : ''}.
          </p>
        </div>
        <Field label="Descrição da promoção">
          {(id) => <Textarea id={id} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="O que falar, cupom, marcações, link…" />}
        </Field>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-caption font-semibold">Creators</span>
            <button
              type="button"
              className="-my-2 min-h-11 px-1 text-micro font-bold text-brand sm:min-h-0"
              onClick={() => setEscolhidos(todos ? opcoes.filter((o) => travado(o.id)).map((o) => o.id) : opcoes.map((o) => o.id))}
            >
              {todos ? 'Limpar' : 'Todos'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {opcoes.map((o) => {
              const on = escolhidos.includes(o.id)
              const preso = travado(o.id)
              return (
                <button
                  key={o.id}
                  type="button"
                  disabled={preso}
                  title={preso ? 'Já enviou conteúdo neste post' : undefined}
                  aria-pressed={on}
                  onClick={() => setEscolhidos(on ? escolhidos.filter((x) => x !== o.id) : [...escolhidos, o.id])}
                  className={cx(
                    'h-11 rounded-full border px-4 text-caption font-semibold transition sm:h-10',
                    on ? 'border-brand bg-brand text-white' : 'border-line text-muted',
                    preso && 'opacity-60',
                  )}
                >
                  {o.name}
                </button>
              )
            })}
          </div>
          {opcoes.some((o) => travado(o.id)) && <p className="mt-2 text-micro text-muted">Quem já enviou conteúdo continua no post.</p>}
        </div>
        {error && <Notice>{error}</Notice>}
      </div>
    </Sheet>
  )
}

function DetalhePost({
  post,
  tipo,
  onClose,
  onEdit,
}: {
  post: PostWithDeliveries | null
  tipo: (id: string) => string
  onClose: () => void
  onEdit: (post: PostWithDeliveries) => void
}) {
  const { run, busy } = useAction()
  if (!post) return null
  return (
    <Sheet open onClose={onClose} title={post.title}>
      <p className="text-caption text-muted">
        {post.startsOn === post.endsOn
          ? fmtDate(post.startsOn, { weekday: 'long', day: '2-digit', month: 'long' })
          : `${fmtRange(post.startsOn, post.endsOn)} · ${daysBetween(post.startsOn, post.endsOn)} dias`}{' '}
        · {tipo(post.typeId)}
      </p>
      {post.description && <p className="mt-3 rounded-md bg-surface p-3 text-caption leading-relaxed">{post.description}</p>}

      <p className="mb-2 mt-5 text-caption font-semibold text-muted">Entregas</p>
      {post.deliveries.length === 0 && <p className="text-caption text-muted">Nenhum creator neste post. Use Editar para atribuir.</p>}
      <ul className="space-y-2">
        {post.deliveries.map((d) => (
          <Entrega key={d.creatorId} postId={post.id} entrega={d} />
        ))}
      </ul>

      <Button className="mt-6" variant="secondary" block onClick={() => onEdit(post)}>
        <Pencil size={16} /> Editar post
      </Button>
      <Button className="mt-2" variant="danger" block disabled={busy} onClick={() => run((r) => r.deletePost(post.id), onClose)}>
        <Trash2 size={16} /> Excluir post
      </Button>
    </Sheet>
  )
}

const postou = (d: Delivery) => d.sentAt !== null && d.status !== 'pendente' && d.status !== 'devolvido'

/** Embaixador: um dia de um post. Quem postou nele, e dali o detalhe de cada entrega. */
function DiaDoPost({
  post,
  iso,
  onClose,
  onEntrega,
  onPost,
}: {
  post: PostWithDeliveries | null
  iso: string
  onClose: () => void
  onEntrega: (creatorId: string) => void
  onPost: () => void
}) {
  if (!post) return null
  const doDia = post.deliveries.filter((d) => postou(d) && dayIso(d.sentAt!) === iso)
  const jaPostaram = post.deliveries.filter(postou).length
  return (
    <Sheet open onClose={onClose} title={fmtDate(iso, { weekday: 'long', day: '2-digit', month: 'long' })}>
      <p className="text-body font-bold">{post.title}</p>
      <p className="text-caption text-muted">
        {post.own ? 'Por conta própria' : `${fmtRange(post.startsOn, post.endsOn)} · ${jaPostaram} de ${post.deliveries.length} já postaram`}
      </p>

      <p className="mb-2 mt-5 text-caption font-semibold text-muted">Postaram neste dia</p>
      {doDia.length === 0 && <p className="rounded-md bg-surface p-3 text-caption text-muted">Ninguém postou neste dia.</p>}
      <ul className="space-y-2">
        {doDia.map((d) => {
          const s = DELIVERY_UI[d.shownStatus]
          return (
            <li key={d.creatorId} className="flex items-center gap-2 rounded-md bg-surface px-3 py-2 text-caption">
              <span className="min-w-0 flex-1 truncate font-semibold">{d.creatorName}</span>
              <Badge tone={s.tone}>{s.label}</Badge>
              <Button size="sm" variant="secondary" onClick={() => onEntrega(d.creatorId)}>
                Ver detalhes
              </Button>
            </li>
          )
        })}
      </ul>

      <Button className="mt-6" variant="ghost" block onClick={onPost}>
        Ver o post completo
      </Button>
    </Sheet>
  )
}

/** Uma entrega aberta a partir do dia: arquivos, link e, se estiver aguardando, aprovar ou devolver. */
function DetalheEntrega({ post, creatorId, onClose }: { post: PostWithDeliveries | null; creatorId: string; onClose: () => void }) {
  const d = post?.deliveries.find((x) => x.creatorId === creatorId)
  if (!post || !d) return null
  return (
    <Sheet open onClose={onClose} title={d.creatorName}>
      <p className="text-body font-bold">{post.title}</p>
      {post.description && <p className="mt-2 rounded-md bg-surface p-3 text-caption leading-relaxed">{post.description}</p>}
      <ul className="mt-4">
        <Entrega postId={post.id} entrega={d} />
      </ul>
      <Button className="mt-6" variant="secondary" block onClick={onClose}>
        Voltar
      </Button>
    </Sheet>
  )
}

/** Um arquivo enviado: abre num endereço temporário (o bucket é privado). */
function Arquivo({ file }: { file: DeliveryFile }) {
  const { repo } = useRepo()
  const [erro, setErro] = useState('')
  const video = file.mime.startsWith('video')
  const abrir = async () => {
    try {
      const url = await repo.mediaUrl(file.path)
      if (!url) return setErro('No modo demonstração o arquivo não fica guardado.')
      window.open(url, '_blank', 'noreferrer')
    } catch {
      setErro('Não deu para abrir o arquivo.')
    }
  }
  const mb = file.bytes / 1024 / 1024
  return (
    <>
      <button type="button" onClick={abrir} className="flex min-h-11 w-full items-center gap-2 rounded-md border border-line bg-white px-3 py-2 text-left text-micro">
        {video ? <FileVideo size={16} className="shrink-0 text-brand" /> : <ImagePlus size={16} className="shrink-0 text-brand" />}
        <span className="min-w-0 flex-1 truncate">{file.path.split('/').pop()}</span>
        <span className="num shrink-0 text-faint">{mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.max(1, Math.round(file.bytes / 1024))} KB`}</span>
        <ExternalLink size={14} className="shrink-0 text-faint" />
      </button>
      {erro && <p className="mt-1 text-micro text-danger">{erro}</p>}
    </>
  )
}

/** Entrega de um creator: arquivos enviados e, se estiver aguardando, aprovar ou devolver. */
function Entrega({ postId, entrega }: { postId: string; entrega: Delivery }) {
  const { run, busy, error } = useAction()
  const [devolvendo, setDevolvendo] = useState(false)
  const [comentario, setComentario] = useState('')
  const s = DELIVERY_UI[entrega.shownStatus]

  return (
    <li className="rounded-md bg-surface px-3 py-2.5 text-caption">
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-semibold">{entrega.creatorName}</span>
        <Badge tone={s.tone}>{s.label}</Badge>
      </div>
      {postou(entrega) && <p className="mt-0.5 text-micro text-muted">Postou em {fmtDate(entrega.sentAt!, { day: '2-digit', month: 'short' })}</p>}

      {/* o link pode ser a única comprovação (quem não passa por aprovação): fica à vista, como os arquivos */}
      {entrega.link && (
        <a
          href={entrega.link}
          target="_blank"
          rel="noreferrer"
          aria-label="Abrir post"
          className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-md border border-line bg-white px-3 py-2 text-micro"
        >
          <Link2 size={16} className="shrink-0 text-brand" />
          <span className="min-w-0 flex-1 truncate">{entrega.link.replace(/^https:\/\//, '')}</span>
          <ExternalLink size={14} className="shrink-0 text-faint" />
        </a>
      )}

      {entrega.files.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {entrega.files.map((f) => (
            <Arquivo key={f.id} file={f} />
          ))}
        </div>
      )}
      {entrega.status === 'devolvido' && entrega.reviewComment && <p className="mt-2 text-micro text-warning">Devolvido: {entrega.reviewComment}</p>}

      {entrega.status === 'enviado' && (
        <div className="mt-2">
          {devolvendo ? (
            <div className="space-y-2">
              <Textarea value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="O que precisa mudar?" />
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={busy || !comentario.trim()} onClick={() => run((r) => r.reviewDelivery(postId, entrega.creatorId, false, comentario), () => setDevolvendo(false))}>
                  Devolver
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDevolvendo(false)}>
                  Cancelar
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" disabled={busy} onClick={() => run((r) => r.reviewDelivery(postId, entrega.creatorId, true))}>
                <Check size={15} /> Aprovar
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setDevolvendo(true)}>
                <Undo2 size={15} /> Devolver
              </Button>
            </div>
          )}
        </div>
      )}
      {error && <Notice>{error}</Notice>}
    </li>
  )
}

/** Fim de contrato: quem é, desde quando e o que fazer agora. */
function DetalheFimDeContrato({ fim, onClose }: { fim: ContractEnd | null; onClose: () => void }) {
  if (!fim) return null
  const passou = fim.contractEnd < today()
  return (
    <Sheet open onClose={onClose} title="Fim de contrato">
      <p className="text-body font-bold">{fim.creator.name}</p>
      <p className="mt-1 text-caption text-muted">
        {fim.creator.role === 'influencer' ? 'Influencer' : 'Embaixador'}
        {fim.creator.handle ? ` · ${fim.creator.handle}` : ''}
        {fim.coupon ? ` · cupom ${fim.coupon}` : ''}
      </p>

      <div className="mt-4 space-y-2 rounded-md bg-surface p-3 text-caption">
        <div className="flex justify-between gap-3">
          <span className="text-muted">Parceria desde</span>
          <span className="num font-semibold">{fmtDate(fim.partnerSince, { day: '2-digit', month: 'short', year: 'numeric' })}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted">{passou ? 'Terminou em' : 'Termina em'}</span>
          <span className="num font-semibold">{fmtDate(fim.contractEnd, { day: '2-digit', month: 'short', year: 'numeric' })}</span>
        </div>
        <div className="flex justify-between gap-3">
          <span className="text-muted">Acesso ao portal</span>
          <span className="font-semibold">{fim.active ? 'ativo' : 'desativado'}</span>
        </div>
      </div>

      <p className="mt-3 text-micro text-muted">
        A data é só um aviso: o acesso e os pagamentos continuam como estão. Para renovar, mude a data na ficha; para encerrar, desative o acesso por lá.
      </p>

      <Link to={`/adm/creators/${fim.creator.id}`} className="mt-4 block">
        <Button variant="secondary" block onClick={onClose}>
          Abrir a ficha de {fim.creator.name.split(' ')[0]}
        </Button>
      </Link>
    </Sheet>
  )
}
