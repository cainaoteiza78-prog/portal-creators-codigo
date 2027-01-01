import { handleAccessLink } from '../_lib/account.js'
import { guarded, lazyService, peopleDeps } from '../_lib/people.js'

// Novo link de acesso (primeiro acesso ou senha esquecida).
export async function POST(request: Request) {
  return guarded(() => handleAccessLink(request, peopleDeps(lazyService())))
}
