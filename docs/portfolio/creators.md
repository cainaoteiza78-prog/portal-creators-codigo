# Portal de Creators

> Documentação técnica preparada com assistência de IA a partir da leitura do código. Relato de autoria e contexto de negócio aguardam revisão do proprietário.

Aplicação web para organizar a operação de parcerias com creators: cadastro, cupons, calendário de conteúdo, entregas, vendas, comissões e pagamentos. A interface possui áreas distintas para a administração e os creators.

Estudo de caso: [Portal de Creators no portfólio](https://caina-portfolio-2027.vercel.app/projetos/portal-creators).

## Problema

Um cupom pode mudar de titular, um pedido pode ser cancelado depois de contabilizado e diferentes pessoas podem ter condições de remuneração distintas. O sistema reúne esses eventos e o fechamento mensal em um modelo de dados. A lógica de atribuição considera o vínculo do cupom na data do pedido.

O código foi examinado para documentar essa estrutura. Resultados comerciais, uso, escala e a motivação individual do desenvolvimento não foram validados nesta revisão.

## Funcionalidades identificadas no código

- Painel administrativo com métricas por período, cadastro, condições de remuneração e vínculos temporais de cupons.
- Calendário de conteúdo, destinatários, entregas, aprovação ou devolução com comentário.
- Áreas de acesso separadas para administrador, influencer e embaixador.
- Consulta de vendas quando prevista para o papel, histórico de pagamentos e registro de ações.
- Módulos de integração de pedidos e cupons com uma plataforma de comércio eletrônico.

## Tecnologias declaradas

| Camada | Tecnologias |
|---|---|
| Interface | React, TypeScript, Vite, Tailwind CSS, React Router, Recharts |
| Dados e sessão | Supabase, PostgreSQL |
| Empacotamento móvel | Capacitor |

A presença de dependências e módulos não comprova implantação, disponibilidade de integrações ou publicação em lojas de aplicativos.

## Arquitetura

```text
Telas por papel
      |
Provider (sessão, consultas, gravações)
      |
Contrato Repository
      |                         |
Adaptador Supabase        Adaptador de demonstração
(PostgreSQL)              (fixture local)
```

O contrato separa as telas dos mecanismos de persistência. O domínio inclui módulos para atribuição temporal de cupom, métricas e fechamento. O projeto também inclui rotas de servidor e migrações de banco; a autenticação, as políticas de acesso e as integrações externas ainda requerem validação específica.

## Avaliação segura

A demonstração vinculada ao estudo de caso é uma adaptação separada, com dados fictícios e integrações simuladas. Ela não representa o sistema original integralmente.

O sistema original não foi executado. A cópia sanitizada passou por instalação offline isolada, verificação TypeScript e build Vite, além de um teste unitário puro de auditoria; a suíte integral e o backend real permanecem sem execução. Consulte o README para o escopo exato. Não execute scripts de migração, carga de histórico, criação de contas, importação ou registro de integrações em ambientes reais para avaliar o projeto.

## Testes

O código original contém testes de contas, rotas, cupons, banco, repositório e texto de auditoria. A suíte integral do original não foi executada na revisão que fundamenta este documento.

A demonstração foi verificada separadamente com fixtures fictícias, incluindo atribuição de cupom, fechamento, navegação por papéis e ausência de chamadas a serviços reais durante os testes. Esses resultados não validam o backend, o banco, os pagamentos ou a segurança do original.

## Segurança e privacidade

- A interface separa os papéis e o código prevê controle de acesso no backend e no banco. As políticas RLS precisam de auditoria própria.
- Credenciais devem ser fornecidas pela configuração do ambiente, não incluídas no código ou nos exemplos.
- Registros pessoais, contratos, valores comerciais reais e mídias de terceiros não devem acompanhar materiais de divulgação.
- Esta publicação contém uma cópia seletiva e sanitizada do código, sem o histórico Git original. O histórico original não integra o material de avaliação. A publicação deste recorte não é uma auditoria integral do sistema original nem confirma a segurança em produção.

## Limitações

- O sistema original não foi executado nesta etapa.
- O registro de pagamento na interface não comprova uma transferência financeira.
- O cálculo de fechamento não substitui as condições contratuais.
- A atribuição depende da consistência dos vínculos temporais dos cupons.
- Não há mensuração de resultado comercial verificada nesta revisão.

## Licença

Nenhuma licença permissiva é atribuída por este documento. A disponibilidade do código, por si só, não concede autorização de uso, cópia ou redistribuição. Dependências e demais materiais de terceiros seguem suas próprias licenças e direitos.

## Autoria

A extensão da participação do proprietário e de outras pessoas, bem como as decisões de criação e o uso de assistentes de IA no desenvolvimento, será descrita pelo proprietário.
