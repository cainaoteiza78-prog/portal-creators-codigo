import { handleSetPassword } from '../_lib/account.js'
import { audit, guarded, lazyService, must } from '../_lib/people.js'

// A pessoa logada (pelo link de acesso ou pela senha) define a própria senha.
export async function POST(request: Request) {
  const sb = lazyService()
  return guarded(() =>
    handleSetPassword(request, {
      async getUser(jwt) {
        const { data, error } = await sb().auth.getUser(jwt)
        if (error || !data.user) return null
        const { data: p, error: e } = await sb().from('profiles').select('id, active').eq('id', data.user.id).maybeSingle()
        must(e)
        return p
      },
      async updatePassword(id, password) {
        must((await sb().auth.admin.updateUserById(id, { password })).error)
      },
      async markPasswordSet(id) {
        must((await sb().from('profiles').update({ password_set: true }).eq('id', id)).error)
      },
      async clearAttempts(key) {
        must((await sb().from('login_attempts').delete().eq('key', key)).error)
      },
      audit: (actorId, action, detail) => audit(sb(), actorId, action, detail),
    }),
  )
}
