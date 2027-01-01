import { upsertOrders } from '../_lib/db.js'
import { handleCouponSync } from '../_lib/coupon-sync.js'
import { brDate, findCouponByCode, listOrdersBetween, nsConfigFromEnv } from '../_lib/nuvemshop.js'
import { audit, callerFromJwt, guarded, lazyService, must } from '../_lib/people.js'

// Botão "Sincronizar cupom" (só ADM): adiciona o cupom à lista e traz as vendas, uma semana por chamada.
export async function POST(request: Request) {
  const sb = lazyService()
  return guarded(() =>
    handleCouponSync(request, {
      today: () => brDate(new Date().toISOString()),
      getCaller: (jwt) => callerFromJwt(sb(), jwt),
      findCoupon: (code) => findCouponByCode(nsConfigFromEnv(), code),
      async saveCoupon(c) {
        must((await sb().from('store_coupons').upsert(c, { onConflict: 'code' })).error)
      },
      async isTracked(code) {
        const { data, error } = await sb().from('store_coupons').select('code').eq('code', code).maybeSingle()
        must(error)
        return !!data
      },
      listOrders: (from, to) => listOrdersBetween(nsConfigFromEnv(), from, to),
      saveOrders: (rows) => upsertOrders(sb(), rows),
      audit: (actorId, action, detail) => audit(sb(), actorId, action, detail),
    }),
  )
}
