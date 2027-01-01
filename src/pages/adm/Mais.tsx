import { ChevronRight, Package, ShieldCheck, Ticket } from 'lucide-react'
import { Link } from 'react-router'
import { Badge, Card, PageHeader } from '../../components/ui'

const ITENS = [
  { to: '/adm/cupons', label: 'Cupons da loja', icon: Ticket },
  { to: '/adm/envios', label: 'Envio de produtos', icon: Package, draft: true },
  { to: '/adm/acessos', label: 'Acessos e registro', icon: ShieldCheck },
]

export function Mais() {
  return (
    <div className="rise">
      <PageHeader title="Mais" />
      <Card className="divide-y divide-line p-0">
        {ITENS.map((i) => (
          <Link key={i.to} to={i.to} className="flex min-h-16 items-center gap-3 px-4 active:bg-brand-50">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-50 text-brand">
              <i.icon size={20} />
            </span>
            <span className="flex-1 text-body font-semibold">{i.label}</span>
            {i.draft && <Badge tone="accent">em modelagem</Badge>}
            <ChevronRight size={18} className="text-faint" />
          </Link>
        ))}
      </Card>
    </div>
  )
}
