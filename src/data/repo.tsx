import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createDemoRepository } from './demo-repo'
import type { Profile, Repository } from './contract'

// Liga as telas ao repositório: Supabase quando houver chave, senão demonstração.
async function createRepository(): Promise<Repository> {
  if (import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY) {
    const { createSupabaseRepository } = await import('./supabase-repo')
    return createSupabaseRepository()
  }
  return createDemoRepository()
}

interface Ctx {
  repo: Repository
  me: Profile | null
  /** sobe a cada gravação: as consultas se refazem sozinhas */
  revision: number
  refresh: () => void
}

const RepoCtx = createContext<Ctx | null>(null)

export function RepoProvider({ children, loading }: { children: ReactNode; loading: ReactNode }) {
  const [repo, setRepo] = useState<Repository | null>(null)
  const [me, setMe] = useState<Profile | null>(null)
  const [ready, setReady] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let alive = true
    let unsubscribe = () => {}
    createRepository().then(async (r) => {
      if (!alive) return
      unsubscribe = r.onSessionChange((p) => {
        setMe(p)
        setRevision((v) => v + 1)
      })
      setMe(await r.getSession())
      setRepo(r)
      setReady(true)
    })
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])

  const value = useMemo<Ctx | null>(
    () =>
      repo
        ? {
            repo,
            me,
            revision,
            refresh: () => {
              setRevision((v) => v + 1)
              // o próprio perfil pode ter mudado (ex.: senha definida)
              repo.getSession().then(setMe, () => {})
            },
          }
        : null,
    [repo, me, revision],
  )

  if (!ready || !value) return <>{loading}</>
  return <RepoCtx.Provider value={value}>{children}</RepoCtx.Provider>
}

export function useRepo() {
  const ctx = useContext(RepoCtx)
  if (!ctx) throw new Error('RepoProvider ausente')
  return ctx
}

export interface QueryState<T> {
  data: T | undefined
  loading: boolean
  error: string | null
  reload: () => void
}

/** Consulta simples: refaz quando as chaves mudam ou depois de uma gravação. */
export function useQuery<T>(run: (repo: Repository) => Promise<T>, keys: unknown[]): QueryState<T> {
  const { repo, revision } = useRepo()
  const [data, setData] = useState<T>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const runRef = useRef(run)
  runRef.current = run
  const key = JSON.stringify(keys)

  useEffect(() => {
    let alive = true
    setLoading(true)
    runRef.current(repo)
      .then((d) => {
        if (!alive) return
        setData(d)
        setError(null)
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setLoading(false))
    return () => {
      alive = false
    }
  }, [repo, key, revision, tick])

  return { data, loading, error, reload: useCallback(() => setTick((t) => t + 1), []) }
}

/** Gravação: devolve `run` (com estado de envio e erro) e atualiza as telas ao terminar. */
export function useAction() {
  const { repo, refresh } = useRepo()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = useCallback(
    async (fn: (repo: Repository) => Promise<unknown>, onDone?: () => void) => {
      setBusy(true)
      setError(null)
      try {
        await fn(repo)
        refresh()
        onDone?.()
        return true
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
        return false
      } finally {
        setBusy(false)
      }
    },
    [repo, refresh],
  )

  return { run, busy, error, setError }
}
