// Formatação de datas e valores. Datas sempre em horário de Brasília,
// para o app mostrar o mesmo que a loja, mesmo com o celular em outro fuso.

const TZ = 'America/Sao_Paulo'

export const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 })

/** "R$ 2,7 mil" — para cartões estreitos no celular. */
export const brlShort = (n: number) =>
  Math.abs(n) >= 1000 ? n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 }) : brl(n)

export const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`

const toDate = (v: string) => new Date(v.length === 10 ? `${v}T12:00:00-03:00` : v)

export const fmtDate = (v: string, opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short' }) =>
  toDate(v).toLocaleDateString('pt-BR', { timeZone: TZ, ...opts }).replace(/\./g, '')

export const fmtTime = (v: string) => toDate(v).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })

/** Dia ou período de um post: "15 set" · "15 – 20 set" · "28 set – 03 out" */
export const fmtRange = (from: string, to: string) => {
  if (from === to) return fmtDate(from)
  if (from.slice(0, 7) === to.slice(0, 7)) return `${dayOf(from)} – ${fmtDate(to)}`
  return `${fmtDate(from)} – ${fmtDate(to)}`
}

/** período por extenso, sem ambiguidade: "16 out a 28 out" */
export const fmtPeriodo = (from: string, to: string) => {
  const d = (v: string) => fmtDate(v).replace(' de ', ' ')
  return from === to ? d(from) : `${d(from)} a ${d(to)}`
}

/** dias entre duas datas AAAA-MM-DD, contando as duas pontas */
export const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1

/** "2026-09-15..." → "15" */
export const dayOf = (v: string) => fmtDate(v, { day: '2-digit' })

/** AAAA-MM → "Setembro de 2026" */
export const monthLabel = (ym: string) => {
  const s = new Date(`${ym}-15T12:00:00-03:00`).toLocaleDateString('pt-BR', { timeZone: TZ, month: 'long', year: 'numeric' })
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** AAAA-MM → "setembro" */
export const monthName = (ym: string) => new Date(`${ym}-15T12:00:00-03:00`).toLocaleDateString('pt-BR', { timeZone: TZ, month: 'long' })

/** data (AAAA-MM-DD) do "hoje" em Brasília */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

/** data (AAAA-MM-DD) de um instante, em Brasília */
export const dayIso = (v: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(toDate(v))

export const thisMonth = () => today().slice(0, 7)

export const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + n, 15)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export const monthPeriod = (ym: string) => {
  const [y, m] = ym.split('-').map(Number)
  return { from: `${ym}-01`, to: `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}` }
}
