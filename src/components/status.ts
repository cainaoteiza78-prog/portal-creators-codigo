import type { PayState, ShownDeliveryStatus } from '../data/contract'
import type { Tone } from './ui'

export const DELIVERY_UI: Record<ShownDeliveryStatus, { label: string; tone: Tone }> = {
  pendente: { label: 'Pendente', tone: 'neutral' },
  enviado: { label: 'Aguardando aprovação', tone: 'brand' },
  aprovado: { label: 'Aprovado', tone: 'success' },
  devolvido: { label: 'Devolvido', tone: 'warning' },
  publicado: { label: 'Publicado', tone: 'success' },
  atrasado: { label: 'Atrasado', tone: 'danger' },
}

export const PAY_UI: Record<PayState, { label: string; adm: string; tone: Tone }> = {
  aberto: { label: 'Em aberto', adm: 'Em aberto', tone: 'neutral' },
  'a receber': { label: 'A receber', adm: 'A pagar', tone: 'warning' },
  pago: { label: 'Recebido', adm: 'Pago', tone: 'success' },
}

/** cor da tarja por tipo de conteúdo */
export const TYPE_COLOR: Record<string, string> = {
  livre: '#8c6a4f',
  't-story': '#456578',
  't-reels': '#f5a894',
  't-feed': '#27ae60',
  't-tiktok': '#22333d',
  story: '#456578',
  reels: '#f5a894',
  feed: '#27ae60',
  tiktok: '#22333d',
}

export const typeColor = (id: string) => TYPE_COLOR[id] ?? '#728591'
