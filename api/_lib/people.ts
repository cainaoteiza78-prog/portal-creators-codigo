import { createClient } from '@supabase/supabase-js'
import type { PeopleDeps } from './account.js'
import { accessLinkUrl } from './auth.js'
import { serviceClient } from './db.js'
import type { Caller } from './handlers.js'

// Dependências reais (Supabase) das rotas de conta. Só no servidor.

export type Service = ReturnType<typeof serviceClient>

export const lazyService = () => {
  let instance: Service | undefined
  return () => (instance ??= serviceClient())
}

export const must = (error: { message: string } | null) => {
  if (error) throw new Error(error.message)
}

export async function callerFromJwt(sb: Service, jwt: string): Promise<Caller | null> {
  const { data, error } = await sb.auth.getUser(jwt)
  if (error || !data.user) return null
  const { data: p, error: e } = await sb.from('profiles').select('id, role, active, permissions, is_owner').eq('id', data.user.id).maybeSingle()
  must(e)
  return p ? { id: p.id, role: p.role, active: p.active, permissions: p.permissions, isOwner: p.is_owner } : null
}

export async function magicToken(sb: Service, email: string): Promise<string> {
  const { data, error } = await sb.auth.admin.generateLink({ type: 'magiclink', email })
  must(error)
  const token = data.properties?.hashed_token
  if (!token) throw new Error('Não foi possível gerar o link')
  return token
}

export function linkUrl(token: string) {
  if (!process.env.APP_URL) throw new Error('APP_URL não configurada')
  return accessLinkUrl(process.env.APP_URL, token)
}

export async function audit(sb: Service, actorId: string, action: string, detail: Record<string, unknown>) {
  must((await sb.from('audit_log').insert({ actor_id: actorId, action, detail })).error)
}

/** cliente com a chave pública: faz o login como a própria pessoa faria */
export function anonClient() {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) throw new Error('SUPABASE_URL e a chave anon são obrigatórias')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}

export function peopleDeps(sb: () => Service): PeopleDeps {
  return {
    getCaller: (jwt) => callerFromJwt(sb(), jwt),
    async getTarget(id) {
      const { data, error } = await sb().from('profiles').select('id, name, email, role, is_owner').eq('id', id).maybeSingle()
      must(error)
      return data ? { id: data.id, name: data.name, email: data.email, role: data.role, isOwner: data.is_owner } : null
    },
    magicToken: (email) => magicToken(sb(), email),
    linkUrl,
    async deleteUser(id) {
      must((await sb().auth.admin.deleteUser(id)).error)
    },
    audit: (actorId, action, detail) => audit(sb(), actorId, action, detail),
  }
}

/** erro inesperado vira 500 com mensagem genérica (sem detalhes internos) */
export async function guarded(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn()
  } catch (e) {
    console.error(e)
    return new Response(JSON.stringify({ ok: false, error: 'Não foi possível concluir. Tente novamente.' }), { status: 500, headers: { 'content-type': 'application/json; charset=utf-8' } })
  }
}
