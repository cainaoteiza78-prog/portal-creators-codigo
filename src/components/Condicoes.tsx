import type { CreatorTerms } from '../data/contract'
import { REGRA_PRODUTO, resumoCondicoes } from '../data/terms'
import { Field, Input, Select } from './ui'

export { resumoCondicoes }

/** Uma linha de sim/não, com alvo de toque grande no celular. */
function Marcar({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-start gap-3">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-[#456578]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="text-caption">
        <b className="font-semibold">{label}</b>
        {hint && <span className="block text-micro text-muted">{hint}</span>}
      </span>
    </label>
  )
}

/**
 * Condições de contrato de um creator. O tipo escolhe o padrão; aqui dá para fugir dele
 * (contratos antigos, quem recebe só produtos, quem tem as primeiras vendas de graça).
 */
export function Condicoes({ value, onChange }: { value: CreatorTerms; onChange: (t: CreatorTerms) => void }) {
  const set = <K extends keyof CreatorTerms>(k: K, v: CreatorTerms[K]) => onChange({ ...value, [k]: v })

  return (
    <div className="space-y-3">
      <Marcar label="Recebe comissão das vendas" hint="% da receita líquida do cupom dele" checked={value.paysCommission} onChange={(v) => set('paysCommission', v)} />
      <Marcar label="Recebe valor fixo mensal" checked={value.paysFixed} onChange={(v) => set('paysFixed', v)} />
      <Marcar
        label="Conteúdo passa por aprovação"
        hint="Ele manda o arquivo e só publica depois do OK"
        checked={value.needsApproval}
        onChange={(v) => set('needsApproval', v)}
      />

      <Field label="Recebe produtos">
        {(id) => (
          <Select
            id={id}
            value={value.productRule}
            onChange={(e) => {
              const rule = e.target.value as CreatorTerms['productRule']
              const cota = rule === 'cota' && !value.quotaStories && !value.quotaReels
              onChange({ ...value, productRule: rule, ...(cota ? { quotaStories: 4, quotaReels: 1 } : {}) })
            }}
          >
            {(Object.keys(REGRA_PRODUTO) as CreatorTerms['productRule'][]).map((r) => (
              <option key={r} value={r}>
                {REGRA_PRODUTO[r]}
              </option>
            ))}
          </Select>
        )}
      </Field>

      {value.productRule === 'cota' && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Stories por mês">
            {(id) => <Input id={id} type="number" inputMode="numeric" min="0" max="100" value={value.quotaStories} onChange={(e) => set('quotaStories', Number(e.target.value))} />}
          </Field>
          <Field label="Reels por mês">
            {(id) => <Input id={id} type="number" inputMode="numeric" min="0" max="100" value={value.quotaReels} onChange={(e) => set('quotaReels', Number(e.target.value))} />}
          </Field>
        </div>
      )}

      {value.paysCommission && (
        <Field label="Primeiras vendas sem comissão" hint="Contrato antigo: 5 (a comissão começa na 6ª venda paga da parceria). 0 = conta desde a primeira.">
          {(id) => <Input id={id} type="number" inputMode="numeric" min="0" max="1000" value={value.freeSales} onChange={(e) => set('freeSales', Number(e.target.value))} />}
        </Field>
      )}
    </div>
  )
}
