// Transforma o registro bruto do banco (audit_log) em histórico legível.
// O banco grava duas coisas: ações escritas pela API ("Creator convidado", com JSON)
// e cópias automáticas das tabelas ("profiles.update", com a linha inteira).
// Aqui: esconde ids/JSON, junta nomes e descarta as cópias que só repetem outra linha.

import type { AuditEntry } from './contract'
import { brl, fmtDate, monthLabel } from './format'

export interface RawAudit {
  id: string
  at: string
  actorName: string | null
  /** true = feito por uma pessoa logada (não pelo servidor) */
  byPerson: boolean
  action: string
  detail: unknown
}

type Obj = Record<string, unknown>

const PERM: Record<string, string> = {
  gerir_admins: 'admins',
  gerir_creators: 'creators',
  calendario: 'calendário',
  relatorios: 'relatórios',
  pagamentos: 'pagamentos',
}
const ROLE: Record<string, string> = { adm: 'Admin', influencer: 'Influencer', embaixador: 'Embaixador' }

const obj = (v: unknown): Obj => {
  if (typeof v === 'string') {
    try {
      const p: unknown = JSON.parse(v)
      return p && typeof p === 'object' ? (p as Obj) : {}
    } catch {
      return {}
    }
  }
  return v && typeof v === 'object' ? (v as Obj) : {}
}
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const dia = (v: unknown) => (typeof v === 'string' && v ? fmtDate(v.slice(0, 10), { day: '2-digit', month: '2-digit', year: 'numeric' }) : '')
const mes = (v: unknown) => (typeof v === 'string' && v ? monthLabel(v.slice(0, 7)) : '')
const join = (...parts: string[]) => parts.filter(Boolean).join(' · ')

/**
 * `rows` do mais novo para o mais antigo (como vem do banco).
 * `names`: id → nome atual das pessoas (para linhas que só guardam o id).
 */
export function simplifyAudit(rows: RawAudit[], names: Record<string, string>): AuditEntry[] {
  const nome = (id: unknown, fallback = '') => names[str(id)] ?? fallback
  // estado anterior de cada perfil, para saber o que mudou num "profiles.update"
  const antes = new Map<string, Obj>()
  const out: AuditEntry[] = []

  for (const r of [...rows].reverse()) {
    const d = obj(r.detail)
    let action: string | null = null
    let detail = ''

    if (!r.action.includes('.')) {
      // ação escrita pela API: o nome já é legível
      action = r.action
      const quem = nome(d.id, str(d.name))
      if (r.action === 'Creator convidado') detail = join(quem, ROLE[str(d.role)] ?? '', d.coupon ? `cupom ${str(d.coupon)}` : '')
      else if (r.action === 'Cupom sincronizado') detail = `Cupom ${str(d.code)}`
      else detail = quem || (d.code ? `Cupom ${str(d.code)}` : '')
    } else {
      const [table, op] = r.action.split('.')
      const quem = nome(d.creator_id)
      if (table === 'profiles') {
        const id = str(d.id)
        const prev = antes.get(id)
        antes.set(id, d)
        // criação e remoção já aparecem como "convidado"/"removida"; mudança sem pessoa = senha/link
        if (op === 'update' && r.byPerson && prev) {
          if (prev.active !== d.active) action = d.active ? 'Acesso reativado' : 'Acesso desativado'
          else if (JSON.stringify(prev.permissions) !== JSON.stringify(d.permissions)) {
            action = 'Permissões alteradas'
            const lista = Array.isArray(d.permissions) ? d.permissions.map((p) => PERM[str(p)] ?? '').filter(Boolean) : []
            detail = join(nome(id, str(d.name)), lista.length ? lista.join(', ') : 'sem permissões')
          }
          if (action && !detail) detail = nome(id, str(d.name))
        }
      } else if (table === 'rates' && r.byPerson && op !== 'delete') {
        const fixo = d.kind === 'fixed'
        action = fixo ? 'Valor fixo alterado' : 'Comissão alterada'
        const valor = fixo ? brl(Number(d.value)) : `${Number(d.value)}%`
        detail = join(quem, `${valor} a partir de ${dia(d.valid_from)}`)
      } else if (table === 'coupon_links' && r.byPerson) {
        if (op === 'insert') {
          action = 'Cupom vinculado'
          detail = join(`Cupom ${str(d.code)}`, quem, `desde ${dia(d.valid_from)}`)
        } else if (op === 'update' && d.valid_to) {
          action = 'Cupom encerrado'
          detail = join(`Cupom ${str(d.code)}`, quem, `em ${dia(d.valid_to)}`)
        } else if (op === 'delete') {
          action = 'Cupom desvinculado'
          detail = join(`Cupom ${str(d.code)}`, quem)
        }
      } else if (table === 'closures' && d.paid_at) {
        action = 'Comissão marcada como paga'
        detail = join(quem, mes(d.month), d.total != null ? brl(Number(d.total)) : '')
      } else if (table === 'fixed_payments') {
        action = 'Valor fixo marcado como pago'
        detail = join(quem, mes(d.month), d.value != null ? brl(Number(d.value)) : '')
      }
    }

    if (action) out.push({ id: r.id, at: r.at, actorName: r.actorName, action, detail })
  }
  return out.reverse()
}

/** ids de pessoas citados no registro (para buscar os nomes) */
export function auditPeopleIds(details: unknown[]): string[] {
  const ids = new Set<string>()
  for (const v of details) {
    const d = obj(v)
    for (const k of ['id', 'creator_id']) if (typeof d[k] === 'string' && /^[0-9a-f-]{36}$/i.test(d[k] as string)) ids.add(d[k] as string)
  }
  return [...ids]
}
