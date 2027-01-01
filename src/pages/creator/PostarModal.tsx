import { FileVideo, ImagePlus, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { Button, Field, Input, Notice, Select, Sheet, Skeleton } from '../../components/ui'
import { FREE_POST_TYPE, MEDIA, type Post } from '../../data/contract'
import { fmtDate, fmtRange } from '../../data/format'
import { useAction, useQuery, useRepo } from '../../data/repo'

const tamanho = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`)

/**
 * Envio do conteúdo da entrega. Quem passa por aprovação manda o arquivo ANTES de publicar;
 * quem não passa registra o que já postou com o arquivo, com o link ou com os dois (pelo menos um).
 */
export function PostarModal({ post, onClose }: { post: Post | null; onClose: () => void }) {
  const { me } = useRepo()
  const { run, busy, error, setError } = useAction()
  const [arquivos, setArquivos] = useState<File[]>([])
  const [link, setLink] = useState('')
  const [tipo, setTipo] = useState('')
  // post livre: o creator diz o formato do que postou (é o que conta na cota do mês)
  const tipos = useQuery((r) => r.listContentTypes(), ['tipos'])
  if (!post || !me) return null
  const aprovacao = me.terms.needsApproval
  const escolherTipo = post.typeId === FREE_POST_TYPE
  const opcoes = (tipos.data ?? []).filter((t) => t.id !== FREE_POST_TYPE)
  // aprovação: o arquivo é o que a loja confere · registro do que já postou: arquivo ou link
  const temComprovacao = aprovacao ? arquivos.length > 0 : arquivos.length > 0 || link.trim() !== ''

  const fechar = () => {
    setError(null)
    setArquivos([])
    setLink('')
    setTipo('')
    onClose()
  }

  return (
    <Sheet
      open
      onClose={fechar}
      title={aprovacao ? 'Enviar para aprovação' : 'Registrar o que postei'}
      footer={
        <Button
          size="lg"
          block
          disabled={busy || !temComprovacao || (escolherTipo && !tipo)}
          onClick={() => run((r) => r.submitDelivery(post.id, arquivos, tipo || undefined, aprovacao ? undefined : link.trim() || undefined), fechar)}
        >
          {busy ? 'Enviando…' : aprovacao ? 'Enviar para aprovação' : 'Registrar'}
        </Button>
      }
    >
      <p className="text-body font-bold">{post.title}</p>
      <p className="mb-4 text-caption text-muted">
        {post.startsOn === post.endsOn ? fmtDate(post.startsOn, { weekday: 'short', day: '2-digit', month: 'short' }) : fmtRange(post.startsOn, post.endsOn)}
      </p>

      <div className="space-y-4">
        {escolherTipo &&
          (tipos.loading ? (
            <Skeleton className="h-16 w-full" />
          ) : (
            <Field label="O que você postou?" hint="Conta para a sua cota do mês">
              {(id) => (
                <Select id={id} value={tipo} onChange={(e) => setTipo(e.target.value)}>
                  <option value="">Escolha…</option>
                  {opcoes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          ))}
        <Comprovacao aprovacao={aprovacao} arquivos={arquivos} setArquivos={setArquivos} link={link} setLink={setLink} onChange={() => setError(null)} />

        <p className="text-micro text-muted">
          {aprovacao ? 'A loja confere e avisa você. Se precisar mudar algo, volta com um comentário.' : 'Serve de comprovação da sua entrega no mês.'}
        </p>
        {error && <Notice>{error}</Notice>}
      </div>
    </Sheet>
  )
}

/** Comprovação do post: foto/vídeo e, para quem não passa por aprovação, o link (pelo menos um dos dois). */
function Comprovacao({
  aprovacao,
  arquivos,
  setArquivos,
  link,
  setLink,
  onChange,
}: {
  aprovacao: boolean
  arquivos: File[]
  setArquivos: React.Dispatch<React.SetStateAction<File[]>>
  link: string
  setLink: (v: string) => void
  onChange: () => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const escolher = (e: React.ChangeEvent<HTMLInputElement>) => {
    const novos = [...(e.target.files ?? [])]
    setArquivos((atual) => [...atual, ...novos.filter((n) => !atual.some((a) => a.name === n.name && a.size === n.size))])
    e.target.value = ''
  }
  return (
    <>
          <div>
            {!aprovacao && <p className="mb-3 text-caption text-muted">Faça o upload do arquivo, ou cole o link do post abaixo para registro.</p>}
            <p className="mb-1.5 text-caption font-semibold text-ink">{aprovacao ? 'Conteúdo para aprovação' : 'Foto ou vídeo do que você postou'}</p>
            <input ref={input} type="file" accept={MEDIA.types.join(',')} multiple className="hidden" onChange={escolher} />
            <button
              type="button"
              onClick={() => input.current?.click()}
              className="flex min-h-11 w-full items-center gap-3 rounded-md border border-dashed border-line bg-surface p-3 text-caption text-muted active:bg-brand-50"
            >
              <ImagePlus size={22} className="shrink-0 text-brand" />
              <span className="text-left">
                Escolher foto ou vídeo
                <span className="block text-micro">JPG, PNG, HEIC, MP4 ou MOV · até 100 MB cada</span>
              </span>
            </button>

            {arquivos.length > 0 && (
              <ul className="mt-2 space-y-1.5">
                {arquivos.map((f, i) => (
                  <li key={`${f.name}-${f.size}`} className="flex items-center gap-2 rounded-md bg-surface px-3 py-2.5 text-caption">
                    {f.type.startsWith('video') ? <FileVideo size={18} className="shrink-0 text-brand" /> : <ImagePlus size={18} className="shrink-0 text-brand" />}
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className="num shrink-0 text-micro text-muted">{tamanho(f.size)}</span>
                    <button
                      type="button"
                      aria-label={`Tirar ${f.name}`}
                      onClick={() => setArquivos(arquivos.filter((_, j) => j !== i))}
                      className="-my-2 inline-flex min-h-11 shrink-0 items-center px-1 text-faint hover:text-danger sm:min-h-0"
                    >
                      <X size={16} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {!aprovacao && (
            <Field label="Link do post" hint={arquivos.length > 0 ? 'opcional, já tem arquivo' : 'no lugar do arquivo, ou junto com ele'}>
              {(id) => (
                <Input
                  id={id}
                  value={link}
                  onChange={(e) => {
                    setLink(e.target.value)
                    onChange()
                  }}
                  placeholder="Link da publicação (URL)"
                  inputMode="url"
                />
              )}
            </Field>
          )}
    </>
  )
}

/** Embaixador lança um post que fez por conta própria (o contrato deixa postar no dia que quiser). O dia vem do clique no calendário. */
export function LancarPostModal({ dia, onClose }: { dia: string | null; onClose: () => void }) {
  const { me } = useRepo()
  const { run, busy, error, setError } = useAction()
  const [titulo, setTitulo] = useState('')
  const [tipo, setTipo] = useState('')
  const [arquivos, setArquivos] = useState<File[]>([])
  const [link, setLink] = useState('')
  const tipos = useQuery((r) => r.listContentTypes(), ['tipos'])
  if (!dia || !me) return null
  const aprovacao = me.terms.needsApproval
  const opcoes = (tipos.data ?? []).filter((t) => t.id !== FREE_POST_TYPE)
  const temComprovacao = aprovacao ? arquivos.length > 0 : arquivos.length > 0 || link.trim() !== ''

  const fechar = () => {
    setError(null)
    setTitulo('')
    setTipo('')
    setArquivos([])
    setLink('')
    onClose()
  }

  return (
    <Sheet
      open
      onClose={fechar}
      title="Lançar post"
      footer={
        <Button
          size="lg"
          block
          disabled={busy || !temComprovacao || !tipo}
          onClick={() =>
            run((r) => r.launchOwnPost({ day: dia, title: titulo, description: '' }, arquivos, tipo, aprovacao ? undefined : link.trim() || undefined), fechar)
          }
        >
          {busy ? 'Enviando…' : aprovacao ? 'Enviar para aprovação' : 'Lançar post'}
        </Button>
      }
    >
      <p className="mb-4 text-body font-bold first-letter:uppercase">{fmtDate(dia, { weekday: 'long', day: '2-digit', month: 'long' })}</p>
      <div className="space-y-4">
        {tipos.loading ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <Field label="O que postou?">
            {(id) => (
              <Select id={id} value={tipo} onChange={(e) => setTipo(e.target.value)}>
                <option value="">Escolha…</option>
                {opcoes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        <Field label="Título" hint="opcional">
          {(id) => <Input id={id} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Post por conta própria" />}
        </Field>
        <Comprovacao aprovacao={aprovacao} arquivos={arquivos} setArquivos={setArquivos} link={link} setLink={setLink} onChange={() => setError(null)} />
        {error && <Notice>{error}</Notice>}
      </div>
    </Sheet>
  )
}

/** Depois de aprovado: o creator avisa que publicou e pode deixar o link. */
export function PubliqueiModal({ post, onClose }: { post: Post | null; onClose: () => void }) {
  const { run, busy, error, setError } = useAction()
  const [link, setLink] = useState('')
  if (!post) return null

  const fechar = () => {
    setError(null)
    setLink('')
    onClose()
  }

  return (
    <Sheet
      open
      onClose={fechar}
      title="Publiquei"
      footer={
        <Button size="lg" block disabled={busy} onClick={() => run((r) => r.markPublished(post.id, link || undefined), fechar)}>
          {busy ? 'Salvando…' : 'Confirmar que publiquei'}
        </Button>
      }
    >
      <p className="text-body font-bold">{post.title}</p>
      <p className="mb-4 text-caption text-muted">Conteúdo aprovado pela loja.</p>
      <Field label="Link do post" hint="opcional">
        {(id) => <Input id={id} value={link} onChange={(e) => setLink(e.target.value)} placeholder="Link da publicação (URL)" inputMode="url" />}
      </Field>
      {error && <Notice>{error}</Notice>}
    </Sheet>
  )
}
