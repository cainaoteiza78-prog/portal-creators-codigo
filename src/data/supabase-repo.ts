import type { SupabaseClient, Session } from '@supabase/supabase-js'
import { RuleError, type Repository, type Profile, type Permission, type Role, type Post,
  type Delivery, type DeliveryStatus, type CreatorSummary, type Period, type CreatorRole,
  type OrderLine, type Invite, type StoreCoupon, type CreatorTerms, type DeliveryFile, MEDIA } from './contract'
import { browserClient, friendlyDbError } from './supabase'
import { abaSeparada } from './aba'
import { auditPeopleIds, simplifyAudit } from './audit-text'

interface ProfileRow {
  id: string; name: string; email: string; role: Role; active: boolean; handle: string|null;
  permissions: Permission[]; partner_since: string; contract_end: string|null; created_at: string;
  is_owner: boolean; password_set: boolean; username: string|null;
  pays_commission: boolean; pays_fixed: boolean; needs_approval: boolean;
  product_rule: CreatorTerms['productRule']; quota_stories: number; quota_reels: number; free_sales: number
}
interface PostRow {
  id: string; title: string; type_id: string; starts_on: string; ends_on: string; audience: CreatorRole; description: string; own?: boolean
}
interface DeliveryRow {
  post_id: string; creator_id: string; status: DeliveryStatus; link: string|null;
  sent_at: string|null; review_comment: string|null
}
const profile = (p: ProfileRow): Profile => ({ id:p.id,name:p.name,email:p.email,role:p.role,
  active:p.active,handle:p.handle,permissions:p.permissions,partnerSince:p.partner_since,contractEnd:p.contract_end ?? null,createdAt:p.created_at,
  isOwner:p.is_owner,passwordSet:p.password_set,username:p.username,
  terms:{ paysCommission:p.pays_commission,paysFixed:p.pays_fixed,needsApproval:p.needs_approval,
    productRule:p.product_rule,quotaStories:p.quota_stories,quotaReels:p.quota_reels,freeSales:p.free_sales } })
const post = (p: PostRow): Post => ({ id:p.id,title:p.title,typeId:p.type_id,startsOn:p.starts_on,
  endsOn:p.ends_on,audience:p.audience,description:p.description,own:p.own ?? false })
export function shownStatus(status: DeliveryStatus, endsOn: string, now = new Date()): Delivery['shownStatus'] {
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA',{ timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit' }).format(d)
  return status === 'pendente' && endsOn < day(now) ? 'atrasado' : status
}
interface FileRow { id: number; post_id: string; creator_id: string; path: string; mime: string; bytes: number; created_at: string }
const file = (f: FileRow): DeliveryFile => ({ id:String(f.id),path:f.path,mime:f.mime,bytes:Number(f.bytes),createdAt:f.created_at })
const delivery = (d: DeliveryRow,p: PostRow,name: string,files: FileRow[] = []): Delivery => ({ postId:d.post_id,creatorId:d.creator_id,
  creatorName:name,status:d.status,shownStatus:shownStatus(d.status,p.ends_on),link:d.link,
  sentAt:d.sent_at,reviewComment:d.review_comment,
  files:files.filter(f => f.post_id===d.post_id && f.creator_id===d.creator_id).map(file) })

/** nome de arquivo previsível e sem surpresa: <creator>/<post>/<hora>-<nome limpo> */
const storagePath = (creatorId: string,postId: string,name: string) => {
  const limpo = name.normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-zA-Z0-9.]+/g,'-').slice(-60).toLowerCase()
  return `${creatorId}/${postId}/${Date.now()}-${limpo || 'arquivo'}`
}
/** link do post: opcional, mas quando vem tem que ser uma URL https de verdade */
const linkValido = (link?: string) => {
  const valor = link?.trim() ?? ''
  if (!valor) return null
  try { const url = new URL(valor); if (url.protocol!=='https:' || !url.hostname.includes('.')) throw new Error() }
  catch { throw new RuleError('O link tem que começar com https://.') }
  return valor
}
const monthBounds = (month: string) => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new RuleError('Mês inválido.')
  const next = new Date(`${month}-01T12:00:00Z`)
  next.setUTCMonth(next.getUTCMonth()+1)
  const last = new Date(next.getTime()-864e5).toISOString().slice(0,10)
  return { first:`${month}-01`,last }
}
async function must<T>(query: PromiseLike<{ data:T|null; error:{ message:string;code?:string }|null }>): Promise<T> {
  const { data,error } = await query
  if (error) throw friendlyDbError(error)
  return data as T
}

// A injeção permite testar o adaptador offline; o front usa a fábrica sem argumentos.
export function createSupabaseRepository(injected?: SupabaseClient): Repository {
  const sb = () => injected ?? browserClient()
  const rpc = async <T>(name: string,args: Record<string,unknown> = {}): Promise<T> => must<T>(sb().rpc(name,args))
  const getSession = async () => {
    const session = await must<{ session:Session|null }>(sb().auth.getSession())
    if (!session.session) return null
    const p = await must<ProfileRow>(sb().from('profiles').select('*').eq('id',session.session.user.id).maybeSingle())
    return p?.active ? profile(p) : null
  }
  // Rotas do servidor (/api): convites, senha, links e remoção precisam da service role.
  const api = async <T extends object>(path: string,input: unknown,auth = true): Promise<T> => {
    const headers: Record<string,string> = { 'content-type':'application/json' }
    if (auth) {
      const { session } = await must<{ session:Session|null }>(sb().auth.getSession())
      if (!session) throw new RuleError('Entre novamente para continuar.')
      headers.Authorization = `Bearer ${session.access_token}`
    }
    let response: Response
    try { response = await fetch(path,{ method:'POST',headers,body:JSON.stringify(input) }) }
    catch { throw new RuleError('Sem conexão. Tente novamente.') }
    const result = await response.json().catch(() => null) as (T & { ok?:boolean;error?:string })|null
    if (!response.ok || !result?.ok) throw new RuleError(result?.error ?? 'Não foi possível concluir. Tente novamente.')
    return result
  }
  const invite = async (input: unknown): Promise<Invite> => {
    const r = await api<{ id:string;link:string }>('/api/admin/convidar',input)
    return { id:r.id,link:r.link }
  }
  const listPosts = async (month: string,audience: CreatorRole) => {
    const bounds = monthBounds(month)
    const posts = await must<PostRow[]>(sb().from('posts').select('*').eq('audience',audience)
      .lte('starts_on',bounds.last).gte('ends_on',bounds.first).order('starts_on').order('ends_on'))
    if (!posts.length) return []
    const rows = await must<(DeliveryRow & { profiles: { name:string } })[]>(sb().from('deliveries')
      .select('*,profiles!deliveries_creator_id_fkey(name)').in('post_id',posts.map(p => p.id)))
    const files = await must<FileRow[]>(sb().from('delivery_files').select('*').in('post_id',posts.map(p => p.id)))
    return posts.map(p => ({ ...post(p),deliveries:rows.filter(d => d.post_id === p.id).map(d => delivery(d,p,d.profiles.name,files)) }))
  }
  const repo: Repository = {
    mode:'supabase',getSession,
    async signIn(login,password) {
      const r = await api<{ access_token:string;refresh_token:string }>('/api/auth/entrar',{ login,password },false)
      await must(sb().auth.setSession({ access_token:r.access_token,refresh_token:r.refresh_token }))
    },
    async redeemAccessLink(token) {
      const { error } = await sb().auth.verifyOtp({ token_hash:token,type:'magiclink' })
      if (error) throw new RuleError('Este link já foi usado ou expirou. Peça um novo link ao ADM.')
    },
    async setPassword(password) { await api('/api/auth/senha',{ password }) },
    async accessLink(id) { return (await api<{ link:string }>('/api/admin/link',{ id })).link },
    async removeUser(id) { await api('/api/admin/remover',{ id }) },
    // aba separada: sai só desta sessão (não derruba o celular do creator que o ADM estava conferindo)
    async signOut() { const { error } = await sb().auth.signOut(abaSeparada() ? { scope:'local' } : undefined); if (error) throw friendlyDbError(error) },
    onSessionChange(cb) {
      let stopped = false; let generation = 0
      const { data } = sb().auth.onAuthStateChange(() => {
        const current = ++generation
        // Sair do callback evita deadlock do lock interno do Supabase Auth.
        setTimeout(() => { void getSession().then(p => { if (!stopped && current === generation) cb(p) })
          .catch(() => { if (!stopped && current === generation) cb(null) }) },0)
      })
      return () => { stopped=true; data.subscription.unsubscribe() }
    },
    getDashboard: (period,audience) => rpc('dashboard',{ p_from:period.from,p_to:period.to,p_audience:audience }),
    async exportOrders(period: Period,audience) {
      const result: (OrderLine & { creatorName:string })[] = []
      for (let offset=0;;offset+=500) {
        const rows = await rpc<typeof result>('export_orders',{ p_from:period.from,p_to:period.to,p_audience:audience,p_offset:offset })
        result.push(...rows)
        if (rows.length<500) return result
      }
    },
    async listCreators(role,month) {
      monthBounds(month)
      const rows = await rpc<(Omit<CreatorSummary,'profile'> & { profile:ProfileRow })[]>('list_creators',{ p_role:role,p_month:`${month}-01` })
      return rows.map(r => ({ ...r,profile:profile(r.profile) }))
    },
    async getCreator(id) {
      const p = await must<ProfileRow>(sb().from('profiles').select('*').eq('id',id).single())
      const rates = await must<{ id:number;kind:'pct'|'fixed';value:number;valid_from:string }[]>(sb().from('rates').select('*').eq('creator_id',id).order('valid_from'))
      const coupons = await must<{ id:number;code:string;creator_id:string;valid_from:string;valid_to:string|null }[]>(sb().from('coupon_links').select('*').eq('creator_id',id).order('valid_from'))
      return { profile:profile(p),rates:rates.map(r => ({ id:String(r.id),kind:r.kind,value:Number(r.value),validFrom:r.valid_from })),
        coupons:coupons.map(c => ({ id:String(c.id),code:c.code,creatorId:c.creator_id,validFrom:c.valid_from,validTo:c.valid_to })) }
    },
    inviteCreator:invite,inviteAdmin:input => invite({ ...input,role:'adm' }),
    async setActive(id,active) { await rpc('set_profile_access',{ p_id:id,p_active:active }) },
    async setPermissions(id,permissions) { await rpc('set_profile_access',{ p_id:id,p_permissions:permissions }) },
    async addRate(creatorId,kind,value,validFrom) {
      await must(sb().from('rates').upsert({ creator_id:creatorId,kind,value,valid_from:validFrom },{ onConflict:'creator_id,kind,valid_from' }))
    },
    async linkCoupon(creatorId,code,validFrom) {
      await must(sb().from('coupon_links').insert({ creator_id:creatorId,code:code.trim().toUpperCase(),valid_from:validFrom }))
    },
    async setTerms(creatorId,terms) { await rpc('set_creator_terms',{ p_id:creatorId,p_terms:terms }) },
    async endCoupon(linkId,validTo) { await rpc('end_coupon',{ p_id:linkId,p_to:validTo }) },
    async listAdmins() { return (await must<ProfileRow[]>(sb().from('profiles').select('*').eq('role','adm').order('name'))).map(profile) },
    async listAudit(limit=100) {
      if (!Number.isInteger(limit) || limit<1 || limit>500) throw new RuleError('Limite inválido.')
      // o registro bruto tem muitas cópias automáticas que somem na versão simplificada: busca a mais
      const rows = await must<{ id:number;at:string;actor_id:string|null;action:string;detail:unknown }[]>(sb().from('audit_log').select('*').order('at',{ ascending:false }).limit(Math.min(limit*4,1000)))
      const ids = [...new Set([...rows.flatMap(r => r.actor_id ? [r.actor_id] : []),...auditPeopleIds(rows.map(r => r.detail))])]
      const people = ids.length ? await must<{ id:string;name:string }[]>(sb().from('profiles').select('id,name').in('id',ids)) : []
      const names = Object.fromEntries(people.map(p => [p.id,p.name]))
      return simplifyAudit(rows.map(r => ({ id:String(r.id),at:r.at,actorName:r.actor_id ? names[r.actor_id] ?? null : null,
        byPerson:!!r.actor_id,action:r.action,detail:r.detail })),names).slice(0,limit)
    },
    getSales:(id,period,opts) => rpc('creator_sales',{ p_creator:id,p_from:period.from,p_to:period.to,p_limit:opts?.limit ?? 50,p_offset:opts?.offset ?? 0 }),
    async syncStoreCoupon(code,onProgress) {
      const start = await api<{ code:string;active:boolean;windows:{ from:string;to:string }[] }>('/api/admin/cupons',{ code,step:'start' })
      const total = start.windows.length
      let done = 0,orders = 0,paid = 0
      onProgress?.(0,total)
      const fila = [...start.windows]
      // 3 semanas por vez: cada semana é uma chamada curta ao servidor
      const trabalhador = async () => {
        for (let w = fila.shift(); w; w = fila.shift()) {
          let r: { matched:number;paid:number } | null = null
          for (let tentativa = 0; !r; tentativa++) {
            try { r = await api<{ matched:number;paid:number }>('/api/admin/cupons',{ code:start.code,step:'window',from:w.from,to:w.to }) }
            catch (e) { if (tentativa >= 2) throw e }
          }
          orders += r.matched; paid += r.paid
          onProgress?.(++done,total)
        }
      }
      await Promise.all([trabalhador(),trabalhador(),trabalhador()])
      return { code:start.code,active:start.active,orders,paid }
    },
    async listStoreCoupons(period,filter) {
      const rows = await rpc<StoreCoupon[]>('coupon_sales',{ p_from:period.from,p_to:period.to,p_audience:filter })
      const n = (v: unknown) => Number(v ?? 0)
      return rows.map(r => ({ ...r,discountValue:n(r.discountValue),orders:n(r.orders),gross:n(r.gross),discounts:n(r.discounts),
        cancelled:n(r.cancelled),net:n(r.net),shipping:n(r.shipping),total:n(r.total) }))
    },
    getMonthPayments:month => { monthBounds(month); return rpc('month_payments',{ p_month:`${month}-01` }) },
    getPaymentHistory:id => rpc('payment_history',{ p_creator:id }),
    async markPaid(id,month) {
      monthBounds(month)
      const p = await must<{ role:Role }>(sb().from('profiles').select('role').eq('id',id).single())
      if (p.role==='influencer') await rpc('mark_fixed_paid',{ p_creator:id,p_month:`${month}-01` })
      else {
        const k = await must<{ id:number }>(sb().from('closures').select('id').eq('creator_id',id).eq('month',`${month}-01`).maybeSingle())
        if (!k) throw new RuleError('Esse mês ainda não foi fechado.')
        await rpc('mark_closure_paid',{ p_closure:k.id })
      }
    },
    async listContentTypes() { return must(sb().from('content_types').select('id,name').order('name')) },
    listPosts,
    async listContractEnds(month) {
      const bounds = monthBounds(month)
      const rows = await must<ProfileRow[]>(sb().from('profiles').select('*').neq('role','adm')
        .gte('contract_end',bounds.first).lte('contract_end',bounds.last).order('contract_end'))
      if (!rows.length) return []
      const cupons = await must<{ code:string;creator_id:string;valid_to:string|null }[]>(sb().from('coupon_links')
        .select('code,creator_id,valid_to').in('creator_id',rows.map(r => r.id)).is('valid_to',null))
      return rows.map(r => ({ creator:{ id:r.id,name:r.name,role:r.role,handle:r.handle },
        contractEnd:r.contract_end as string,partnerSince:r.partner_since,
        coupon:cupons.find(c => c.creator_id===r.id)?.code ?? null,active:r.active }))
    },
    createPost:input => rpc('create_post',{ p_input:input }),
    async updatePost(id,input) { await rpc('update_post',{ p_id:id,p_input:input }) },
    async deletePost(id) { await rpc('delete_post',{ p_id:id }) },
    async myDeliveries() {
      const p = await getSession()
      if (!p) throw new RuleError('Entre novamente para continuar.')
      const rows = await must<(DeliveryRow & { posts:PostRow })[]>(sb().from('deliveries').select('*,posts!inner(*)').eq('creator_id',p.id))
      const files = await must<FileRow[]>(sb().from('delivery_files').select('*').eq('creator_id',p.id))
      return rows.map(d => ({ post:post(d.posts),delivery:delivery(d,d.posts,p.name,files) }))
    },
    async submitDelivery(postId,files,typeId,link) {
      const me = await getSession()
      if (!me) throw new RuleError('Entre novamente para continuar.')
      const url = linkValido(link)
      if (me.terms.needsApproval) { if (!files.length) throw new RuleError('Anexe pelo menos um arquivo.') }
      else if (!files.length && !url) throw new RuleError('Anexe o arquivo ou informe o link do post.')
      const enviados: { path:string;mime:string;bytes:number }[] = []
      for (const f of files) {
        if (!(MEDIA.types as readonly string[]).includes(f.type)) throw new RuleError(`${f.name}: só foto (JPG, PNG, HEIC) ou vídeo (MP4, MOV).`)
        if (f.size > MEDIA.maxBytes) throw new RuleError(`${f.name} tem mais de 100 MB. Mande um arquivo menor.`)
        const path = storagePath(me.id,postId,f.name)
        const { error } = await sb().storage.from('entregas').upload(path,f,{ contentType:f.type,upsert:false })
        if (error) throw new RuleError(`Não deu para enviar ${f.name}: ${error.message}`)
        enviados.push({ path,mime:f.type,bytes:f.size })
      }
      try {
        return await rpc<DeliveryStatus>('submit_delivery',{ p_post:postId,p_files:enviados,p_type:typeId ?? null,p_link:url })
      } catch (e) {
        // se o registro falhar, não deixa arquivo órfão no Storage
        if (enviados.length) await sb().storage.from('entregas').remove(enviados.map(x => x.path))
        throw e
      }
    },
    async launchOwnPost(input,files,typeId,link) {
      const me = await getSession()
      if (!me) throw new RuleError('Entre novamente para continuar.')
      if (me.role !== 'embaixador') throw new RuleError('Só embaixador lança post por conta própria.')
      if (!typeId) throw new RuleError('Escolha o que você postou (story, reels…)')
      // confere antes de criar, para não deixar post vazio por um erro simples
      if (me.terms.needsApproval) { if (!files.length) throw new RuleError('Anexe pelo menos um arquivo.') }
      else if (!files.length && !linkValido(link)) throw new RuleError('Anexe o arquivo ou informe o link do post.')
      const id = await rpc<string>('create_own_post',{ p_input:input })
      try {
        return await repo.submitDelivery(id,files,typeId,link)
      } catch (e) {
        await rpc('discard_own_post',{ p_id:id }).catch(() => undefined)
        throw e
      }
    },
    async reviewDelivery(postId,creatorId,ok,comment) {
      await rpc('review_delivery',{ p_post:postId,p_creator:creatorId,p_ok:ok,p_comment:comment ?? null })
    },
    async markPublished(postId,link) {
      await rpc('mark_published',{ p_post:postId,p_link:linkValido(link) })
    },
    async getQuota(creatorId,month) {
      monthBounds(month)
      return rpc('quota_status',{ p_creator:creatorId,p_month:`${month}-01` })
    },
    async listShipments(month) {
      monthBounds(month)
      return rpc('month_shipments',{ p_month:`${month}-01` })
    },
    async setShipment(creatorId,month,released) {
      monthBounds(month)
      await rpc('set_shipment',{ p_creator:creatorId,p_month:`${month}-01`,p_released:released })
    },
    async mediaUrl(path) {
      const { data,error } = await sb().storage.from('entregas').createSignedUrl(path,3600)
      if (error || !data) throw new RuleError('Não deu para abrir o arquivo.')
      return data.signedUrl
    },
  }
  return repo
}
