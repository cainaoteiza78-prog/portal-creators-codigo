import { TODAY } from './calc'
import type { Delivery, DeliveryStatus, Post } from './types'

export type ShownStatus = DeliveryStatus | 'atrasado'

/** Pendente depois do último dia do post = atrasado. */
export function shownStatus(d: Delivery, post: Post): ShownStatus {
  if (d.status === 'pendente' && post.endsOn < TODAY) return 'atrasado'
  return d.status
}

export const STATUS_UI: Record<ShownStatus, { label: string; tone: 'neutral' | 'sky' | 'ok' | 'warn' | 'bad' }> = {
  pendente: { label: 'Pendente', tone: 'neutral' },
  enviado: { label: 'Aguardando aprovação', tone: 'sky' },
  aprovado: { label: 'Aprovado', tone: 'ok' },
  devolvido: { label: 'Devolvido', tone: 'warn' },
  publicado: { label: 'Publicado', tone: 'ok' },
  atrasado: { label: 'Atrasado', tone: 'bad' },
}

export const TYPE_COLOR: Record<string, string> = {
  't-story': '#fdbcae',
  't-reels': '#75b8de',
  't-feed': '#86d9b0',
  't-tiktok': '#f2c46d',
}
