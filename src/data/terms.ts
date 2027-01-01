// Texto das condições de contrato, compartilhado pelas telas e pelo histórico.

import type { CreatorTerms } from './contract'

export const REGRA_PRODUTO: Record<CreatorTerms['productRule'], string> = {
  sempre: 'Todo mês',
  cota: 'Pela cota de conteúdo',
  manual: 'O ADM decide',
}

/** Resumo em uma frase, para listas e fichas. */
export function resumoCondicoes(t: CreatorTerms) {
  const partes = [
    t.paysCommission ? 'comissão' : null,
    t.paysFixed ? 'valor fixo' : null,
    !t.paysCommission && !t.paysFixed ? 'só produtos' : null,
    `produtos: ${t.productRule === 'cota' ? `${t.quotaStories} stories + ${t.quotaReels} reels/mês` : REGRA_PRODUTO[t.productRule].toLowerCase()}`,
    t.needsApproval ? 'conteúdo aprovado antes de postar' : 'sem aprovação',
    t.freeSales ? `${t.freeSales} primeiras vendas sem comissão` : null,
  ]
  return partes.filter(Boolean).join(' · ')
}

