import { AlarmClock, BellRing, CalendarPlus, MessageSquareReply } from 'lucide-react'
import { Modelagem, PageHeader, SectionTitle } from '../../components/ui'

// ESQUELETO (amarelo no plano): notificações no celular.
const EXEMPLOS = [
  { icon: CalendarPlus, title: 'Novo post no seu calendário', body: "Demonstração de vídeo tutorial · qui 18 set, 12:00", when: 'agora' },
  { icon: AlarmClock, title: 'Amanhã tem post', body: "Demonstração de vídeo tutorial · 12:00", when: 'véspera' },
  { icon: BellRing, title: 'Hoje é dia de postar', body: 'Não esqueça de marcar "Postei" com o link', when: 'no dia' },
  { icon: MessageSquareReply, title: 'Entrega devolvida', body: '"Faltou o cupom na legenda" — corrija e envie de novo', when: 'aprovação' },
]

export function Avisos() {
  return (
    <div className="rise">
      <PageHeader title="Avisos" />
      <Modelagem>
        <SectionTitle>Como os avisos vão chegar</SectionTitle>
        <p className="-mt-2 mb-3 text-micro text-muted">Quando o post é criado, na véspera e no dia. Sem "postei" até o fim do dia: aviso e destaque para o ADM.</p>
        <ul className="space-y-2">
          {EXEMPLOS.map((n) => (
            <li key={n.title} className="flex gap-3 rounded-md bg-surface p-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-accent-50 text-accent-ink">
                <n.icon size={18} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex justify-between gap-2">
                  <span className="text-caption font-bold">{n.title}</span>
                  <span className="text-micro text-faint">{n.when}</span>
                </span>
                <span className="block text-micro text-muted">{n.body}</span>
              </span>
            </li>
          ))}
        </ul>
        <label className="mt-4 flex min-h-12 items-center justify-between rounded-md border border-line px-3 text-caption">
          Receber notificações neste aparelho
          <input type="checkbox" defaultChecked className="size-6 accent-[#f5a894]" />
        </label>
      </Modelagem>
    </div>
  )
}
