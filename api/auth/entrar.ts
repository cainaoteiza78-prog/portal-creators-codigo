import { handleSignIn } from '../_lib/account.js'
import { anonClient, guarded, lazyService, must } from '../_lib/people.js'

// Login com usuário/e-mail e senha. Bloqueia depois de tentativas erradas.
export async function POST(request: Request) {
  const sb = lazyService()
  return guarded(() =>
    handleSignIn(request, {
      now: () => new Date(),
      async findAccount({ email, username }) {
        const q = sb().from('profiles').select('id, email, active, password_set')
        const { data, error } = await (email ? q.eq('email', email) : q.eq('username', username!)).maybeSingle()
        must(error)
        return data ? { id: data.id, email: data.email, active: data.active, passwordSet: data.password_set } : null
      },
      async getAttempts(key) {
        const { data, error } = await sb().from('login_attempts').select('failures, locked_until').eq('key', key).maybeSingle()
        must(error)
        return data ? { failures: data.failures, lockedUntil: data.locked_until ? new Date(data.locked_until) : null } : null
      },
      async saveAttempts(key, a) {
        must(
          (await sb().from('login_attempts').upsert({ key, failures: a.failures, locked_until: a.lockedUntil?.toISOString() ?? null, updated_at: new Date().toISOString() }))
            .error,
        )
      },
      async signIn(email, password) {
        const { data, error } = await anonClient().auth.signInWithPassword({ email, password })
        if (error || !data.session) return null
        return { access_token: data.session.access_token, refresh_token: data.session.refresh_token }
      },
    }),
  )
}
