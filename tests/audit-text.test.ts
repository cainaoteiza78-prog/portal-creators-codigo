import test from 'node:test'
import assert from 'node:assert/strict'
import { auditPeopleIds, simplifyAudit, type RawAudit } from '../src/data/audit-text'

const ID='f611edba-ca23-4c5e-a9e8-d14f0a7a9848'
const row=(n:number,action:string,detail:unknown,byPerson=false):RawAudit => ({ id:String(n),at:`2026-09-17T12:0${n}:00Z`,actorName:byPerson ? "fixture-owner-01" : null,byPerson,action,detail })

test('histórico: sem ids nem JSON, sem cópias automáticas repetidas',() => {
  const perfil={ id:ID,name:'Teste',role:'influencer',active:true,permissions:[] }
  // do mais novo para o mais antigo, como vem do banco
  const rows=[
    row(6,'profiles.update',{ ...perfil,active:false },true),
    row(5,'rates.insert',{ id:2,kind:'fixed',value:1200,creator_id:ID,valid_from:'2026-10-01' },true),
    row(4,'Senha definida',{ id:ID }),
    row(3,'profiles.update',{ ...perfil,password_set:true }),
    row(2,'Creator convidado',{ id:ID,name:'Teste',role:'influencer',coupon:'TESTE10' },true),
    row(1,'profiles.insert',perfil),
    row(0,'coupon_links.insert',{ id:1,code:'TESTE10',creator_id:ID,valid_from:'2026-09-16' }),
  ]
  const out=simplifyAudit(rows,{ [ID]:'Teste Portal' })
  assert.deepEqual(out.map(e => e.action),['Acesso desativado','Valor fixo alterado','Senha definida','Creator convidado'])
  assert.match(out[1].detail,/^Teste Portal · R\$\s1\.200,00 a partir de 01\/10\/2026$/)
  assert.equal(out[3].detail,'Teste Portal · Influencer · cupom TESTE10')
  for (const e of out) assert.doesNotMatch(e.detail,/[{}]|[0-9a-f]{8}-[0-9a-f]{4}/)
  assert.deepEqual(auditPeopleIds(rows.map(r => r.detail)),[ID])
})
