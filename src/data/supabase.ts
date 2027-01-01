import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { RuleError } from './contract'
import { abaSeparada } from './aba'

let client: SupabaseClient | undefined

export function browserClient(): SupabaseClient {
  if (client) return client
  const env = (import.meta as ImportMeta & { env?: Record<string,string> }).env ?? {}
  const url = env.VITE_SUPABASE_URL
  const key = env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) throw new RuleError('O acesso ao portal ainda não foi configurado.')
  // aba separada: sessão só dela (sessionStorage + chave própria), para não trocar a conta das outras abas
  const aba = abaSeparada()
  client = createClient(url,key,{ auth: { persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,
    ...(aba ? { storage:sessionStorage,storageKey:`portfolio-creators-original-r6-creators-aba-${aba}` } : {}) } })
  return client
}

export function friendlyDbError(error: { message: string; code?: string }): RuleError {
  const message = error.message
  if (message.includes('coupon_links_one_active_per_code')) return new RuleError('Esse cupom já está ativo com outra pessoa.')
  if (message.includes('coupon_links_one_active_per_creator')) return new RuleError('Encerre o cupom atual antes de vincular outro.')
  if (message.includes('profiles_email_key')) return new RuleError('Já existe alguém com esse e-mail.')
  if (error.code === '23P01') return new RuleError('Esse cupom já pertence a alguém nesse período.')
  if (error.code === 'P0001') return new RuleError(message)
  if (error.code === '42501') return new RuleError(message.startsWith('permission denied') ? 'Você não tem permissão para essa operação.' : message)
  if (error.code === '23505') return new RuleError('Esse registro já existe.')
  if (error.code === '23503') return new RuleError('O registro relacionado não existe ou está em uso.')
  if (error.code === '23514' || error.code === '22007' || error.code === '22P02') return new RuleError('Confira os valores e as datas informados.')
  return new RuleError('Não foi possível concluir a operação. Tente novamente.')
}
