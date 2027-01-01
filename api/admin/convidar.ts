import { friendlyDbError } from '../_lib/db.js'
import { handleInvite } from '../_lib/handlers.js'
import { brDate } from '../_lib/nuvemshop.js'
import { audit, callerFromJwt, lazyService, linkUrl, magicToken, must } from '../_lib/people.js'

// Cadastro de admins e creators pelo próprio ADM. Devolve o link de primeiro acesso
// (o ADM manda por WhatsApp/e-mail); nesse acesso a pessoa define a senha.
// Criar usuário no Auth exige a service role, por isso passa pelo servidor.
export async function POST(request: Request) {
  const sb = lazyService()
  return handleInvite(request, {
    today: () => brDate(new Date().toISOString()),
    friendly: friendlyDbError,
    getCaller: (jwt) => callerFromJwt(sb(), jwt),
    async inviteUser(email) {
      const { data, error } = await sb().auth.admin.createUser({ email, email_confirm: true })
      if (error?.message.toLowerCase().includes('already')) throw new Error('profiles_email_key')
      must(error)
      return data.user!.id
    },
    magicToken: (email) => magicToken(sb(), email),
    linkUrl,
    async deleteUser(id) {
      must((await sb().auth.admin.deleteUser(id)).error)
    },
    async insertProfile(p) {
      must((await sb().from('profiles').insert(p)).error)
    },
    async insertRate(r) {
      must((await sb().from('rates').insert(r)).error)
    },
    async insertCoupon(c) {
      must((await sb().from('coupon_links').insert(c)).error)
    },
    async couponHistoryStart(code) {
      const { data, error } = await sb().rpc('coupon_history_start', { p_code: code })
      must(error)
      return (data as string | null) ?? null
    },
    audit: (actorId, action, detail) => audit(sb(), actorId, action, detail),
  })
}
