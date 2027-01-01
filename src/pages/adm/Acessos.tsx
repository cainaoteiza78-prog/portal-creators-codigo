import { Crown, History, Link2, Lock, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { LinkDeAcesso } from '../../components/LinkDeAcesso'
import { Avatar, Badge, Button, Card, cx, Field, Input, Notice, PageHeader, SectionTitle, Sheet, Skeleton } from '../../components/ui'
import { PERMISSIONS, type Permission, type Profile } from '../../data/contract'
import { fmtDate, fmtTime, thisMonth } from '../../data/format'
import { useAction, useQuery, useRepo } from '../../data/repo'

const LABEL: Record<Permission, string> = {
  gerir_admins: 'Criar e desativar admins',
  gerir_creators: 'Creators, cupons e valores',
  calendario: 'Calendário e entregas',
  relatorios: 'Relatórios e exportação',
  pagamentos: 'Marcar pagamentos',
}

export function Acessos() {
  const { me } = useRepo()
  const { run, busy, error } = useAction()
  const [novo, setNovo] = useState(false)
  const [link, setLink] = useState<{ link: string; nome: string } | null>(null)
  const [remover, setRemover] = useState<Profile | null>(null)
  const admins = useQuery((r) => r.listAdmins(), ['admins'])
  const [historico, setHistorico] = useState(false)
  const podeGerir = me?.permissions.includes('gerir_admins')
  const podeCreators = me?.permissions.includes('gerir_creators')
  const month = thisMonth()
  const creators = useQuery(
    async (r) => (await Promise.all([r.listCreators('influencer', month), r.listCreators('embaixador', month)])).flat().sort((a, b) => a.profile.name.localeCompare(b.profile.name, 'pt-BR')),
    ['creators-acessos', month],
  )

  return (
    <div className="rise">
      <PageHeader
        title="Acessos"
        action={
          podeGerir && (
            <Button onClick={() => setNovo(true)}>
              <Plus size={18} /> Novo admin
            </Button>
          )
        }
      />

      <p className="mb-4 flex items-start gap-2 text-caption text-muted">
        <Lock size={16} className="mt-0.5 shrink-0 text-brand" />
        O dono do portal tem acesso total e não pode ser desativado nem removido. Só ele remove pessoas. Toda mudança fica registrada.
      </p>

      {error && <Notice>{error}</Notice>}
      <SectionTitle>Admins</SectionTitle>
      {admins.loading && <Skeleton className="h-40 w-full" />}

      <div className="grid gap-3 lg:grid-cols-2">
        {(admins.data ?? []).map((a) => (
          <Card key={a.id} className={cx(!a.active && 'opacity-60')}>
            <div className="mb-3 flex items-center gap-3">
              <Avatar name={a.name} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body font-bold">
                  <span className="truncate">{a.name}</span>
                  {a.isOwner && (
                    <Badge tone="accent">
                      <Crown size={12} /> Dono
                    </Badge>
                  )}
                  {a.id === me?.id && <Badge tone="brand">você</Badge>}
                  {!a.passwordSet && <Badge tone="warning">aguardando 1º acesso</Badge>}
                </p>
                <p className="truncate text-micro text-muted">{a.username ? `usuário: ${a.username}` : a.email}</p>
              </div>
              {podeGerir && !a.isOwner && a.id !== me?.id && (
                <Button size="sm" variant={a.active ? 'danger' : 'secondary'} disabled={busy} onClick={() => run((r) => r.setActive(a.id, !a.active))}>
                  {a.active ? 'Desativar' : 'Reativar'}
                </Button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {PERMISSIONS.map((p) => {
                const on = a.permissions.includes(p)
                return (
                  <button
                    key={p}
                    disabled={!podeGerir || busy || a.isOwner}
                    onClick={() => run((r) => r.setPermissions(a.id, on ? a.permissions.filter((x) => x !== p) : [...a.permissions, p]))}
                    className={cx(
                      'min-h-11 rounded-full border px-3.5 text-micro font-semibold transition sm:min-h-9',
                      on ? 'border-brand bg-brand-50 text-brand' : 'border-line text-faint',
                      podeGerir && !a.isOwner && 'hover:border-brand',
                    )}
                  >
                    {LABEL[p]}
                  </button>
                )
              })}
            </div>
            {podeGerir && !a.isOwner && a.id !== me?.id && (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(async (r) => setLink({ link: await r.accessLink(a.id), nome: a.name }))}>
                  <Link2 size={15} /> {a.passwordSet ? 'Link para nova senha' : 'Link de acesso'}
                </Button>
                {me?.isOwner && (
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => setRemover(a)}>
                    <Trash2 size={15} /> Remover
                  </Button>
                )}
              </div>
            )}
          </Card>
        ))}
      </div>

      <div className="mt-6">
        <SectionTitle>Creators</SectionTitle>
      </div>
      {creators.error && <Notice>{creators.error}</Notice>}
      {creators.loading && <Skeleton className="h-24 w-full" />}
      {creators.data?.length === 0 && <p className="text-caption text-muted">Nenhum creator cadastrado ainda.</p>}
      <ul className="grid gap-2 lg:grid-cols-2">
        {(creators.data ?? []).map(({ profile: c, coupon }) => (
          <li key={c.id} className={cx('rounded-lg border border-line bg-white p-4 shadow-soft', !c.active && 'opacity-60')}>
            <Link to={`/adm/creators/${c.id}`} className="flex items-center gap-3">
              <Avatar name={c.name} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-body font-bold">
                  <span className="truncate">{c.name}</span>
                  <Badge tone={c.role === 'influencer' ? 'accent' : 'success'}>{c.role === 'influencer' ? 'Influencer' : 'Embaixador'}</Badge>
                  {!c.active && <Badge tone="danger">Desativado</Badge>}
                  {c.active && !c.passwordSet && <Badge tone="warning">aguardando 1º acesso</Badge>}
                </p>
                <p className="truncate text-micro text-muted">
                  {c.email} · {coupon ?? 'sem cupom'}
                </p>
              </div>
            </Link>
            {podeCreators && (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(async (r) => setLink({ link: await r.accessLink(c.id), nome: c.name }))}>
                  <Link2 size={15} /> {c.passwordSet ? 'Link para nova senha' : 'Link de acesso'}
                </Button>
                <Button size="sm" variant={c.active ? 'danger' : 'secondary'} disabled={busy} onClick={() => run((r) => r.setActive(c.id, !c.active))}>
                  {c.active ? 'Desativar' : 'Reativar'}
                </Button>
                {me?.isOwner && (
                  <Button size="sm" variant="danger" disabled={busy} onClick={() => setRemover(c)}>
                    <Trash2 size={15} /> Remover
                  </Button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>

      <div className="mt-4 flex justify-end">
        <button
          onClick={() => setHistorico(true)}
          className="inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-micro font-semibold text-muted transition hover:text-brand sm:min-h-8"
        >
          <History size={14} /> Histórico
        </button>
      </div>
      <Historico open={historico} onClose={() => setHistorico(false)} />

      <NovoAdmin open={novo} onClose={() => setNovo(false)} onCriado={(l, nome) => setLink({ link: l, nome })} />
      <LinkDeAcesso link={link?.link ?? null} nome={link?.nome ?? ''} onClose={() => setLink(null)} />
      <RemoverPessoa pessoa={remover} onClose={() => setRemover(null)} />
    </div>
  )
}

function Historico({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="Histórico">
      {open && <ListaHistorico />}
    </Sheet>
  )
}

function ListaHistorico() {
  const q = useQuery((r) => r.listAudit(50), ['audit'])
  if (q.loading) return <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
  if (q.error) return <Notice>{q.error}</Notice>
  if (!q.data?.length) return <p className="py-4 text-center text-caption text-muted">Nada registrado ainda.</p>
  return (
    <ul className="-mx-1 divide-y divide-line">
      {q.data.map((e) => (
        <li key={e.id} className="px-1 py-3 text-caption">
          <p className="font-bold">{e.action}</p>
          {e.detail && <p className="mt-0.5 text-muted">{e.detail}</p>}
          <p className="mt-0.5 text-micro text-faint">
            {fmtDate(e.at)} · {fmtTime(e.at)}
            {e.actorName && ` · por ${e.actorName}`}
          </p>
        </li>
      ))}
    </ul>
  )
}

function NovoAdmin({ open, onClose, onCriado }: { open: boolean; onClose: () => void; onCriado: (link: string, nome: string) => void }) {
  const { run, busy, error, setError } = useAction()
  const [f, setF] = useState({ name: '', email: '' })

  return (
    <Sheet
      open={open}
      onClose={() => {
        setError(null)
        onClose()
      }}
      title="Novo admin"
      footer={
        <Button
          size="lg"
          block
          disabled={busy}
          onClick={() =>
            run(
              async (r) => {
                const convite = await r.inviteAdmin({ name: f.name, email: f.email })
                onCriado(convite.link, f.name.trim())
              },
              () => {
                setF({ name: '', email: '' })
                onClose()
              },
            )
          }
        >
          {busy ? 'Criando…' : 'Criar e gerar link de acesso'}
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label="Nome">{(id) => <Input id={id} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" />}</Field>
        <Field label="E-mail" hint="É com ele (e a senha que a pessoa criar) que ela entra no portal">
          {(id) => <Input id={id} type="email" inputMode="email" autoComplete="off" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />}
        </Field>
        <Notice tone="brand">O novo admin recebe as mesmas permissões que você tem. Dá para ajustar depois nesta tela.</Notice>
        {error && <Notice>{error}</Notice>}
      </div>
    </Sheet>
  )
}

/** Confirmação para remover alguém (só o dono vê o botão). */
export function RemoverPessoa({ pessoa, onClose, onRemovida }: { pessoa: Profile | null; onClose: () => void; onRemovida?: () => void }) {
  const { run, busy, error, setError } = useAction()
  if (!pessoa) return null
  const creator = pessoa.role !== 'adm'
  return (
    <Sheet
      open
      onClose={() => {
        setError(null)
        onClose()
      }}
      title={`Remover ${pessoa.name.split(' ')[0]}?`}
      footer={
        <div className="grid gap-2 sm:grid-cols-2">
          <Button size="lg" variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            size="lg"
            variant="danger"
            disabled={busy}
            onClick={() =>
              run((r) => r.removeUser(pessoa.id), () => {
                onClose()
                onRemovida?.()
              })
            }
          >
            <Trash2 size={16} /> {busy ? 'Removendo…' : 'Remover de vez'}
          </Button>
        </div>
      }
    >
      <p className="text-caption leading-relaxed text-muted">
        <b className="text-ink">{pessoa.name}</b> perde o acesso e sai da lista.
        {creator
          ? ' Também são apagados o vínculo de cupom, os valores, as entregas e o histórico de pagamentos dessa pessoa. Os pedidos da loja continuam.'
          : ' O que essa pessoa registrou (pagamentos, posts) continua, sem o nome dela.'}
      </p>
      <p className="mt-3 text-caption font-semibold text-danger">Não dá para desfazer. Para só bloquear o acesso, use Desativar.</p>
      {error && (
        <div className="mt-3">
          <Notice>{error}</Notice>
        </div>
      )}
    </Sheet>
  )
}
