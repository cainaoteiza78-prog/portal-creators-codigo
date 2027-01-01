import { runClosings, saveSyncState, serviceClient, upsertOrders } from '../_lib/db.js'
import { handleDaily } from '../_lib/handlers.js'
import { listOrders, nsConfigFromEnv } from '../_lib/nuvemshop.js'

// Vercel Cron (vercel.json), todo dia 06:00 de Brasília:
// confere os pedidos dos últimos dias e, depois, roda o fechamento do 3º dia útil.
export async function GET(request: Request) {
  return handleDaily(request, {
    cronSecret: process.env.CRON_SECRET,
    now: () => new Date(),
    listOrdersUpdatedSince: (iso) => listOrders(nsConfigFromEnv(), { updated_at_min: iso }),
    saveOrders: (rows) => upsertOrders(serviceClient(), rows),
    runClosings: (today) => runClosings(serviceClient(), today),
    saveState: (key, value) => saveSyncState(serviceClient(), key, value),
  })
}
