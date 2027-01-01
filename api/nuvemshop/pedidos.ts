import { serviceClient, upsertOrders } from '../_lib/db.js'
import { handleOrderWebhook } from '../_lib/handlers.js'
import { fetchOrder, nsConfigFromEnv } from '../_lib/nuvemshop.js'

// Webhook da Nuvemshop (app 38654): order/created, order/updated, order/paid, order/cancelled.
export async function POST(request: Request) {
  return handleOrderWebhook(request, {
    secret: process.env.NUVEMSHOP_CLIENT_SECRET,
    storeId: process.env.NUVEMSHOP_STORE_ID ?? '3804568',
    fetchOrder: (id) => fetchOrder(nsConfigFromEnv(), id),
    saveOrders: (rows) => upsertOrders(serviceClient(), rows),
  })
}
