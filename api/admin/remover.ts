import { handleRemove } from '../_lib/account.js'
import { guarded, lazyService, peopleDeps } from '../_lib/people.js'

// Só o dono do portal remove pessoas.
export async function POST(request: Request) {
  return guarded(() => handleRemove(request, peopleDeps(lazyService())))
}
