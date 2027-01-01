import { createHmac } from 'node:crypto'

// Senhas do portal.
//
// A senha que a pessoa digita pode ser curta (4 dígitos). Para ela não poder ser
// testada direto no Supabase Auth (a chave anon é pública), o Auth guarda só
// HMAC(PASSWORD_PEPPER, id:senha). Quem não tem o PEPPER (só o servidor tem)
// não consegue montar a senha do Auth; o único caminho é /api/auth/entrar,
// que bloqueia depois de tentativas erradas.

export const MIN_PASSWORD = 4
export const MAX_PASSWORD = 72

export function authPassword(userId: string, password: string, pepper = process.env.PASSWORD_PEPPER): string {
  if (!pepper || pepper.length < 32) throw new Error('PASSWORD_PEPPER não configurada')
  return createHmac('sha256', pepper).update(`${userId}:${password}`).digest('base64url')
}

export function passwordProblem(password: unknown): string | null {
  if (typeof password !== 'string') return 'Digite a senha'
  if (password.length < MIN_PASSWORD) return `A senha precisa ter pelo menos ${MIN_PASSWORD} caracteres`
  if (password.length > MAX_PASSWORD) return 'Senha longa demais'
  if (/^\s|\s$/.test(password)) return 'A senha não pode começar nem terminar com espaço'
  return null
}

// Controle de acesso administrativo do portal.
export const normalizeUsername = (v: string) =>
  v.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()

/** Link de primeiro acesso: o app troca o token por uma sessão (hash router). */
export const accessLinkUrl = (appUrl: string, hashedToken: string) =>
  `${appUrl.replace(/\/+$/, '')}/#/primeiro-acesso?t=${encodeURIComponent(hashedToken)}`

// ------------------------------------------------------------ bloqueio

export const LOCK_EVERY = 5

/** depois de 5 erros: 15 min; 10 erros: 1 h; a cada 5 erros seguintes: mais 1 h */
export function lockFor(failures: number): number {
  if (failures < LOCK_EVERY || failures % LOCK_EVERY !== 0) return 0
  return failures === LOCK_EVERY ? 15 * 60_000 : 60 * 60_000
}

export function waitMessage(until: Date, now = new Date()) {
  const min = Math.max(1, Math.ceil((until.getTime() - now.getTime()) / 60_000))
  return `Muitas tentativas erradas. Tente de novo em ${min} ${min === 1 ? 'minuto' : 'minutos'} ou peça um novo link ao ADM.`
}
