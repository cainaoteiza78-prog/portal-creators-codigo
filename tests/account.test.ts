import test from 'node:test'
import assert from 'node:assert/strict'
import { handleAccessLink, handleRemove, handleSetPassword, handleSignIn, type Attempts, type PeopleDeps, type SignInDeps } from '../api/_lib/account'
import { accessLinkUrl, authPassword, lockFor, normalizeUsername, passwordProblem } from '../api/_lib/auth'
import type { Caller } from '../api/_lib/handlers'

const PEPPER = 'p'.repeat(40)
const ID = '00000000-0000-0000-0000-000000000001'
const post = (body: unknown, jwt?: string) =>
  new Request('https://portal.test', { method: 'POST', headers: { 'content-type': 'application/json', ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) }, body: JSON.stringify(body) })

test('senha do Auth: derivada com segredo, por pessoa, e regras da senha digitada', () => {
  const a = authPassword(ID, '5821', PEPPER)
  assert.notEqual(a, '5821')
  assert.ok(a.length >= 40)
  assert.equal(a, authPassword(ID, '5821', PEPPER))
  assert.notEqual(a, authPassword('00000000-0000-0000-0000-000000000002', '5821', PEPPER))
  assert.notEqual(a, authPassword(ID, '5821', 'q'.repeat(40)))
  assert.throws(() => authPassword(ID, '5821', 'curto'))
  assert.equal(passwordProblem('5821'), null)
  assert.match(passwordProblem('123') ?? '', /4 caracteres/)
  assert.ok(passwordProblem(' 1234'))
  assert.ok(passwordProblem(12345))
  assert.equal(normalizeUsername(" fixture-owner-01 "), "fixture-owner-01")
  assert.equal(accessLinkUrl("https://portal.example.invalid/", 'a/b'), "https://portal.example.invalid/#/primeiro-acesso?t=a%2Fb")
  assert.deepEqual([4, 5, 6, 10, 15].map(lockFor), [0, 15 * 60_000, 0, 60 * 60_000, 60 * 60_000])
})

test('entrar: usuário ou e-mail, senha derivada, bloqueio após erros, sem revelar quem existe', async () => {
  let now = new Date('2026-09-17T12:00:00Z')
  const store = new Map<string, Attempts>()
  const logins: { email: string; password: string }[] = []
  const deps: SignInDeps = {
    now: () => now,
    pepper: PEPPER,
    async findAccount({ email, username }) {
      if (username === "fixture-owner-01" || email === "fixture-test-01@example.invalid") return { id: ID, email: "fixture-test-01@example.invalid", active: true, passwordSet: true }
      if (email === 'novo@example.test') return { id: 'x', email, active: true, passwordSet: false }
      return null
    },
    getAttempts: async (k) => store.get(k) ?? null,
    saveAttempts: async (k, a) => void store.set(k, a),
    async signIn(email, password) {
      logins.push({ email, password })
      return password === authPassword(ID, '5821', PEPPER) ? { access_token: 'at', refresh_token: 'rt' } : null
    },
  }
  const ok = await handleSignIn(post({ login: "fixture-owner-01", password: '5821' }), deps)
  assert.equal(ok.status, 200)
  assert.deepEqual(await ok.json(), { ok: true, access_token: 'at', refresh_token: 'rt' })
  assert.equal(logins[0].email, "fixture-test-01@example.invalid")
  assert.notEqual(logins[0].password, '5821')
  assert.equal((await handleSignIn(post({ login: "fixture-test-01@example.invalid", password: '5821' }), deps)).status, 200)

  // conta inexistente e senha errada dão a mesma resposta
  const ghost = await handleSignIn(post({ login: 'ninguem', password: '5821' }), deps)
  const wrong = await handleSignIn(post({ login: "fixture-owner-01", password: '0000' }), deps)
  assert.equal(ghost.status, 401)
  assert.deepEqual(await ghost.json(), await wrong.json())
  // quem ainda não definiu senha não entra por aqui (nem chega a testar no Auth)
  const before = logins.length
  assert.equal((await handleSignIn(post({ login: 'novo@example.test', password: 'qualquer' }), deps)).status, 401)
  assert.equal(logins.length, before)

  for (let i = 0; i < 3; i++) assert.equal((await handleSignIn(post({ login: "fixture-owner-01", password: '0000' }), deps)).status, 401)
  const locked = await handleSignIn(post({ login: "fixture-owner-01", password: '0000' }), deps)
  assert.equal(locked.status, 429)
  assert.match((await locked.json()).error, /15 minutos/)
  // bloqueado: nem a senha certa passa, e o Auth nem é consultado
  const n = logins.length
  assert.equal((await handleSignIn(post({ login: "fixture-owner-01", password: '5821' }), deps)).status, 429)
  assert.equal(logins.length, n)
  now = new Date(now.getTime() + 15 * 60_000 + 1)
  assert.equal((await handleSignIn(post({ login: "fixture-owner-01", password: '5821' }), deps)).status, 200)
  assert.equal(store.get(`id:${ID}`)?.failures, 0)

  assert.equal((await handleSignIn(post({ login: "fixture-owner-01", password: '5821' }), { ...deps, findAccount: async () => ({ id: ID, email: 'j@x.test', active: false, passwordSet: true }) })).status, 403)
  assert.equal((await handleSignIn(post({ login: '', password: '' }), deps)).status, 400)
  assert.equal((await handleSignIn(new Request('https://portal.test', { method: 'POST', body: 'x' }), deps)).status, 400)
})

test('definir senha: exige sessão ativa e grava só a senha derivada', async () => {
  const done: string[] = []
  const deps = {
    pepper: PEPPER,
    getUser: async (jwt: string) => (jwt === 'ok' ? { id: ID, active: true } : jwt === 'off' ? { id: ID, active: false } : null),
    updatePassword: async (_: string, p: string) => void done.push(`pw:${p}`),
    markPasswordSet: async () => void done.push('set'),
    clearAttempts: async (k: string) => void done.push(`clear:${k}`),
    audit: async () => void done.push('audit'),
  }
  assert.equal((await handleSetPassword(post({ password: '5821' }), deps)).status, 401)
  assert.equal((await handleSetPassword(post({ password: '5821' }, 'bad'), deps)).status, 401)
  assert.equal((await handleSetPassword(post({ password: '5821' }, 'off'), deps)).status, 403)
  assert.equal((await handleSetPassword(post({ password: '12' }, 'ok'), deps)).status, 400)
  assert.equal(done.length, 0)
  assert.equal((await handleSetPassword(post({ password: '5821' }, 'ok'), deps)).status, 200)
  assert.deepEqual(done, [`pw:${authPassword(ID, '5821', PEPPER)}`, 'set', `clear:id:${ID}`, 'audit'])
})

test('link de acesso e remoção: permissões e proteção do dono', async () => {
  const OWNER = '00000000-0000-0000-0000-00000000000a'
  const ADM = '00000000-0000-0000-0000-00000000000b'
  const CREATOR = '00000000-0000-0000-0000-00000000000c'
  const callers: Record<string, Caller> = {
    owner: { id: OWNER, role: 'adm', active: true, permissions: [], isOwner: true },
    adm: { id: ADM, role: 'adm', active: true, permissions: ['gerir_creators', 'gerir_admins'] },
    semperm: { id: 'y', role: 'adm', active: true, permissions: [] },
    creator: { id: CREATOR, role: 'embaixador', active: true, permissions: [] },
  }
  const deleted: string[] = []
  const deps: PeopleDeps = {
    getCaller: async (jwt) => callers[jwt] ?? null,
    getTarget: async (id) =>
      ({
        [OWNER]: { id: OWNER, name: "fixture-owner-01", email: 'j@x', role: 'adm' as const, isOwner: true },
        [ADM]: { id: ADM, name: 'Ana', email: 'a@x', role: 'adm' as const, isOwner: false },
        [CREATOR]: { id: CREATOR, name: 'Cami', email: 'c@x', role: 'embaixador' as const, isOwner: false },
      })[id] ?? null,
    magicToken: async (email) => `tok-${email}`,
    linkUrl: (t) => `L:${t}`,
    deleteUser: async (id) => void deleted.push(id),
    audit: async () => {},
  }
  const link = (jwt: string | undefined, id: string) => handleAccessLink(post({ id }, jwt), deps)
  assert.equal((await link(undefined, CREATOR)).status, 403)
  assert.equal((await link('creator', CREATOR)).status, 403)
  assert.equal((await link('semperm', CREATOR)).status, 403)
  assert.equal((await link('adm', OWNER)).status, 403)
  assert.equal((await link('adm', 'nao-e-uuid')).status, 404)
  const r = await link('adm', CREATOR)
  assert.equal(r.status, 200)
  assert.equal((await r.json()).link, 'L:tok-c@x')
  assert.equal((await link('owner', OWNER)).status, 200)

  const remove = (jwt: string, id: string) => handleRemove(post({ id }, jwt), deps)
  assert.equal((await remove('adm', CREATOR)).status, 403)
  assert.equal((await remove('owner', OWNER)).status, 400)
  assert.equal((await remove('owner', ADM)).status, 200)
  assert.equal((await remove('owner', CREATOR)).status, 200)
  assert.deepEqual(deleted, [ADM, CREATOR])
})
