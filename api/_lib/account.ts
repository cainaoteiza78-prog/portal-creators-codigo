import { authPassword, lockFor, normalizeUsername, passwordProblem, waitMessage } from './auth.js'
import type { Caller } from './handlers.js'

// Entrar, definir senha, gerar link de acesso e remover pessoa.
// A lógica fica aqui com dependências injetadas (testável sem rede); as rotas só ligam o Supabase. (nota técnica)

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })

const bearer = (request: Request) => (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')

async function body(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const b = (await request.json()) as unknown
    return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : null
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ entrar

export interface Account {
  id: string
  email: string
  active: boolean
  passwordSet: boolean
}

export interface Attempts {
  failures: number
  lockedUntil: Date | null
}

export interface SignInDeps {
  now(): Date
  pepper?: string
  /** e-mail (com @) ou nome de usuário já normalizado */
  findAccount(login: { email?: string; username?: string }): Promise<Account | null>
  getAttempts(key: string): Promise<Attempts | null>
  saveAttempts(key: string, a: Attempts): Promise<void>
  signIn(email: string, password: string): Promise<{ access_token: string; refresh_token: string } | null>
}

const WRONG = 'Usuário ou senha incorretos'

export async function handleSignIn(request: Request, deps: SignInDeps): Promise<Response> {
  if (request.method !== 'POST') return json({ ok: false, error: 'use POST' }, 405)
  const b = await body(request)
  const login = typeof b?.login === 'string' ? b.login.trim() : ''
  const password = typeof b?.password === 'string' ? b.password : ''
  if (!login || !password) return json({ ok: false, error: 'Preencha usuário e senha' }, 400)
  if (login.length > 254 || password.length > 200) return json({ ok: false, error: WRONG }, 401)

  const query = login.includes('@') ? { email: login.toLowerCase() } : { username: normalizeUsername(login) }
  const account = await deps.findAccount(query)
  // mesmo sem conta, conta as tentativas: não revela quem existe
  const key = account ? `id:${account.id}` : `login:${query.email ?? query.username}`
  const now = deps.now()
  const attempts = (await deps.getAttempts(key)) ?? { failures: 0, lockedUntil: null }
  if (attempts.lockedUntil && attempts.lockedUntil > now) return json({ ok: false, error: waitMessage(attempts.lockedUntil, now) }, 429)

  const fail = async () => {
    const failures = attempts.failures + 1
    const ms = lockFor(failures)
    await deps.saveAttempts(key, { failures, lockedUntil: ms ? new Date(now.getTime() + ms) : null })
    return json({ ok: false, error: ms ? waitMessage(new Date(now.getTime() + ms), now) : WRONG }, ms ? 429 : 401)
  }

  if (!account || !account.passwordSet) return fail()
  const session = await deps.signIn(account.email, authPassword(account.id, password, deps.pepper))
  if (!session) return fail()
  if (!account.active) return json({ ok: false, error: 'Seu acesso está desativado. Fale com o ADM.' }, 403)
  if (attempts.failures) await deps.saveAttempts(key, { failures: 0, lockedUntil: null })
  return json({ ok: true, access_token: session.access_token, refresh_token: session.refresh_token })
}

// ------------------------------------------------------------ definir senha

export interface SetPasswordDeps {
  pepper?: string
  getUser(jwt: string): Promise<{ id: string; active: boolean } | null>
  updatePassword(id: string, authPassword: string): Promise<void>
  markPasswordSet(id: string): Promise<void>
  clearAttempts(key: string): Promise<void>
  audit(actorId: string, action: string, detail: Record<string, unknown>): Promise<void>
}

export async function handleSetPassword(request: Request, deps: SetPasswordDeps): Promise<Response> {
  if (request.method !== 'POST') return json({ ok: false, error: 'use POST' }, 405)
  const jwt = bearer(request)
  const user = jwt ? await deps.getUser(jwt).catch(() => null) : null
  if (!user) return json({ ok: false, error: 'Link expirado. Peça um novo link ao ADM.' }, 401)
  if (!user.active) return json({ ok: false, error: 'Seu acesso está desativado. Fale com o ADM.' }, 403)
  const b = await body(request)
  const problem = passwordProblem(b?.password)
  if (problem) return json({ ok: false, error: problem }, 400)
  await deps.updatePassword(user.id, authPassword(user.id, b!.password as string, deps.pepper))
  await deps.markPasswordSet(user.id)
  await deps.clearAttempts(`id:${user.id}`)
  await deps.audit(user.id, 'Senha definida', { id: user.id })
  return json({ ok: true })
}

// ------------------------------------------------------------ gerir pessoas

export interface Target {
  id: string
  name: string
  email: string
  role: Caller['role']
  isOwner: boolean
}

export interface PeopleDeps {
  getCaller(jwt: string): Promise<Caller | null>
  getTarget(id: string): Promise<Target | null>
  /** gera link mágico de uso único; devolve o token (hashed_token) */
  magicToken(email: string): Promise<string>
  linkUrl(token: string): string
  deleteUser(id: string): Promise<void>
  audit(actorId: string, action: string, detail: Record<string, unknown>): Promise<void>
}

async function callerAndTarget(request: Request, deps: PeopleDeps) {
  if (request.method !== 'POST') return { error: json({ ok: false, error: 'use POST' }, 405) }
  const jwt = bearer(request)
  const caller = jwt ? await deps.getCaller(jwt).catch(() => null) : null
  if (!caller || caller.role !== 'adm' || !caller.active) return { error: json({ ok: false, error: 'Só ADM pode fazer isso' }, 403) }
  const b = await body(request)
  const id = typeof b?.id === 'string' ? b.id : ''
  const target = /^[0-9a-f-]{36}$/i.test(id) ? await deps.getTarget(id) : null
  if (!target) return { error: json({ ok: false, error: 'Pessoa não encontrada' }, 404) }
  return { caller, target }
}

export async function handleAccessLink(request: Request, deps: PeopleDeps): Promise<Response> {
  const r = await callerAndTarget(request, deps)
  if (r.error) return r.error
  const { caller, target } = r
  if (target.isOwner && caller.id !== target.id) return json({ ok: false, error: 'Só o dono do portal gera o próprio link' }, 403)
  const need = target.role === 'adm' ? 'gerir_admins' : 'gerir_creators'
  if (caller.id !== target.id && !caller.isOwner && !caller.permissions.includes(need)) {
    return json({ ok: false, error: 'Você não tem permissão para isso' }, 403)
  }
  const token = await deps.magicToken(target.email)
  await deps.audit(caller.id, 'Link de acesso gerado', { id: target.id, name: target.name })
  return json({ ok: true, link: deps.linkUrl(token) })
}

export async function handleRemove(request: Request, deps: PeopleDeps): Promise<Response> {
  const r = await callerAndTarget(request, deps)
  if (r.error) return r.error
  const { caller, target } = r
  if (!caller.isOwner) return json({ ok: false, error: 'Só o dono do portal remove pessoas' }, 403)
  if (target.isOwner || target.id === caller.id) return json({ ok: false, error: 'O dono do portal não pode ser removido' }, 400)
  await deps.deleteUser(target.id)
  await deps.audit(caller.id, 'Pessoa removida', { id: target.id, name: target.name, email: target.email, role: target.role })
  return json({ ok: true })
}
