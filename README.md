# Portal de Creators — código de portfólio

Cópia seletiva e sanitizada do código do sistema original, publicada para avaliação técnica. Não contém o histórico Git do repositório original, registros de produção, credenciais ou mídias de clientes. A demonstração interativa é separada e usa dados fictícios.

- [Estudo de caso e demonstração no portfólio](https://caina-portfolio-2027.vercel.app/projetos/portal-creators)
- [Arquitetura, funcionalidades e limitações](docs/portfolio/creators.md)

O portal organiza as áreas de administração e creators, cupons, calendário, entregas, comissões e registros de pagamento. O código selecionado inclui a interface, contratos de domínio, adaptadores, rotas e arquivos de esquema SQL; dados e identificadores foram substituídos por exemplos sintéticos ou omitidos. Os ícones são geométricos sintéticos e as fontes são do sistema.

## Escopo e avaliação segura

Este recorte não é um espelho integral da produção. Foram omitidos scripts operacionais e configurações de implantação, o service worker foi desativado, e a configuração de ambiente contém apenas nomes de variáveis, sem valores. As integrações reais e os arquivos SQL são materiais de leitura técnica. Não execute rotas, integrações, migrações ou a suíte integral contra serviços ou bancos reais.

Em uma cópia isolada, a instalação offline com scripts de pacote desativados verificou 194 dependências; TypeScript frontend/backend e build Vite passaram. Um teste unitário puro de formatação de auditoria passou (1/1), em JavaScript compilado isoladamente. Seis arquivos de testes que abrangem autenticação/credenciais, APIs, SQL/banco, rotas e adaptadores não foram executados por limitação de escopo. Uma tentativa anterior com TSX foi interrompida pelo bloqueio de rede; não foi considerada aprovada. Nenhuma validação de funcionamento em produção, segurança integral ou operação financeira foi realizada. O build e suas dependências instaladas não fazem parte deste repositório.

## Autoria e licença

Documentação técnica preparada com assistência de IA, a partir da leitura do código. A narrativa pessoal e a extensão da participação de cada colaborador aguardam revisão do proprietário. Nenhuma licença permissiva é concedida por esta publicação. A leitura pública do código não autoriza automaticamente sua cópia, uso ou redistribuição. Dependências de terceiros conservam suas licenças próprias.\n