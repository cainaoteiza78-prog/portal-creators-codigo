import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { OrderRow } from './nuvemshop.js'

// Acesso do SERVIDOR ao banco (service role). Nunca importar isto no navegador.

export function serviceClient(env: NodeJS.ProcessEnv = process.env): SupabaseClient {
  const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL
  const key = env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) throw new Error('SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são obrigatórios')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

export async function upsertOrders(sb: SupabaseClient, rows: OrderRow[]): Promise<number> {
  let n = 0
  for (let i = 0; i < rows.length; i += 500) {
    const { data, error } = await sb.rpc('upsert_orders', { p_orders: rows.slice(i, i + 500) })
    if (error) throw new Error(`upsert_orders: ${error.message}`)
    n += Number(data ?? 0)
  }
  return n
}

export async function runClosings(sb: SupabaseClient, today: string): Promise<number> {
  const { data, error } = await sb.rpc('run_closings', { p_today: today })
  if (error) throw new Error(`run_closings: ${error.message}`)
  return Number(data ?? 0)
}

export async function saveSyncState(sb: SupabaseClient, key: string, value: unknown) {
  const { error } = await sb.from('sync_state').upsert({ key, value, updated_at: new Date().toISOString() })
  if (error) throw new Error(`sync_state: ${error.message}`)
}

/** Mensagem legível para os erros de regra que vêm do banco. */
export function friendlyDbError(message: string) {
  if (message.includes('coupon_links_one_active_per_code')) return 'Esse cupom já está ativo com outra pessoa.'
  if (message.includes('coupon_links_one_active_per_creator')) return 'Cada creator tem um cupom. Encerre o cupom atual antes de vincular outro.'
  if (message.includes('profiles_email_key')) return 'Já existe alguém com esse e-mail.'
  if (message.includes('coupon_links_no_overlap')) return 'Esse cupom já pertence a alguém nesse período.'
  return message
}
