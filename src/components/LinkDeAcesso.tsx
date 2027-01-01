import { Check, Copy, MessageCircle } from 'lucide-react'
import { useState } from 'react'
import { Button, Notice, Sheet } from './ui'

/** Mostra o link de primeiro acesso para o ADM copiar ou mandar pelo WhatsApp. */
export function LinkDeAcesso({ link, nome, onClose }: { link: string | null; nome: string; onClose: () => void }) {
  const [copiado, setCopiado] = useState(false)
  if (!link) return null
  const url = link.startsWith('#') ? `${window.location.origin}${window.location.pathname}${link}` : link
  const primeiro = nome.split(' ')[0]
  const texto = `Oi, ${primeiro}! Este é o seu acesso ao Portal de Creators da Portal de Creators. Abra o link, crie a sua senha e pronto: ${url}`

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(url)
    } catch {
      const t = document.createElement('textarea')
      t.value = url
      document.body.appendChild(t)
      t.select()
      document.execCommand('copy')
      t.remove()
    }
    setCopiado(true)
    setTimeout(() => setCopiado(false), 2500)
  }

  return (
    <Sheet
      open
      onClose={() => {
        setCopiado(false)
        onClose()
      }}
      title={`Acesso de ${primeiro}`}
      footer={
        <div className="grid gap-2 sm:grid-cols-2">
          <Button size="lg" variant="secondary" onClick={copiar}>
            {copiado ? <Check size={18} /> : <Copy size={18} />} {copiado ? 'Copiado' : 'Copiar link'}
          </Button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(texto)}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand px-6 text-body font-bold text-white shadow-brand hover:bg-brand-2"
          >
            <MessageCircle size={18} /> WhatsApp
          </a>
        </div>
      }
    >
      <p className="text-caption text-muted">
        Mande este link para <b className="text-ink">{nome}</b>. No primeiro acesso a pessoa cria a própria senha e já entra no painel.
      </p>
      <p className="num mt-3 break-all rounded-md bg-surface p-3 text-micro text-ink">{url}</p>
      <div className="mt-3">
        <Notice tone="brand">O link vale por 1 hora e funciona uma vez só. Não abra você mesmo. Se expirar, gere outro na ficha da pessoa.</Notice>
      </div>
    </Sheet>
  )
}
