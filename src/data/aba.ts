// Aba separada: o login vale só para ESTA aba, sem mexer nas outras.
// Serve para o ADM abrir o painel de um creator ao lado do painel dele.
//
// As abas normais dividem a mesma sessão (localStorage): entrar com outra conta troca todas.
// A aba separada guarda a sessão no sessionStorage, com uma chave só dela.
//
// Não há botão: o ADM abre uma aba nova e clica em Sair. Se outra aba normal do portal
// estiver aberta, essa aba vira separada (vai pro login) em vez de deslogar todas.

const MARCA = "portfolio-creators-original-tab-r4"
const PARAMETRO = 'aba'

let lido: string | null | undefined

/** Código desta aba separada, ou null se for uma aba normal. */
export function abaSeparada(): string | null {
  if (lido !== undefined) return lido
  lido = null
  try {
    if (typeof window === 'undefined') return lido
    const url = new URL(window.location.href)
    if (url.searchParams.get(PARAMETRO) === 'separada') {
      // chegou pelo link: marca a aba e limpa o endereço (recarregar continua separada)
      if (!sessionStorage.getItem(MARCA)) sessionStorage.setItem(MARCA, Math.random().toString(36).slice(2, 10))
      url.searchParams.delete(PARAMETRO)
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`)
    }
    lido = sessionStorage.getItem(MARCA)
  } catch {
    /* sem sessionStorage: segue como aba normal */
  }
  return lido
}

/** Onde a sessão desta aba fica guardada. */
export function guardaDaSessao(): Storage {
  return abaSeparada() ? sessionStorage : localStorage
}

// abas normais respondem a um "tem alguém aí?" para a aba que vai sair
const CANAL = "portfolio-creators-original-channel-r4"
let canal: BroadcastChannel | null = null
try {
  if (typeof BroadcastChannel !== 'undefined' && !abaSeparada()) {
    canal = new BroadcastChannel(CANAL)
    canal.onmessage = (e) => {
      if (e.data === 'ping') canal?.postMessage('pong')
    }
  }
} catch {
  /* sem BroadcastChannel: Sair desloga normalmente */
}

/** Há outra aba normal do portal aberta (dividindo esta sessão)? */
export function outraAbaAberta(): Promise<boolean> {
  if (!canal) return Promise.resolve(false)
  const pergunta = new BroadcastChannel(CANAL)
  return new Promise((resolve) => {
    const fim = (sim: boolean) => {
      pergunta.close()
      resolve(sim)
    }
    const espera = setTimeout(() => fim(false), 250)
    pergunta.onmessage = (e) => {
      if (e.data === 'pong') {
        clearTimeout(espera)
        fim(true)
      }
    }
    pergunta.postMessage('ping')
  })
}

/** Transforma esta aba em aba separada e abre o login; as outras abas seguem logadas. */
export function separarEstaAba() {
  sessionStorage.setItem(MARCA, Math.random().toString(36).slice(2, 10))
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/login`)
  window.location.reload()
}
