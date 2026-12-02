# Revisão de fechamento da primeira etapa

## Resumo executivo

Revisão de código, validações, estados de carregamento, fluxos de interface em Chromium real, suíte SQL isolada e diagnóstico remoto **somente leitura**. Correções enviadas no mesmo PR da fundação PRO (#23).

**Resultado dentro deste escopo:** testes locais aprovados. Foram encontradas e corrigidas falhas de visibilidade e recuperação de erro. Isso **não certifica ausência de bugs em todo o sistema**, nem representa um E2E completo contra Supabase/serviços externos de produção. A homologação integrada real continua pendente, conforme o roteiro abaixo. Nenhuma conta, grupo, evento, cobrança, secret ou migração remota foi alterado nesta revisão.

## Achados corrigidos

| Problema observado no código/testes | Correção | Evidência |
| --- | --- | --- |
| Falha de consulta em início, grupos, agenda ou perfil podia ser confundida com lista vazia/zero | Verificação de `error`, captura de rejeições e ação **Tentar novamente**; não converter erro em dados vazios | Cenários de recuperação das quatro telas, desktop/mobile |
| Descoberta e criação de evento podiam ocultar falha de consulta como ausência de dados/permissão | Erro explícito e nova tentativa, sem redirecionar silenciosamente por falha de rede | Cenários explorar/criação de evento |
| Carregamento de enquetes podia mostrar “nenhuma enquete” antes da consulta ou quando ela falhava | Estado carregando separado de vazio, erro explícito e retry sem sair do grupo | Cenário de enquetes |
| Nomes contendo só espaços podiam chegar vazios ao servidor | Mensagem junto ao campo, borda vermelha, associação acessível e foco na tentativa de envio | Cadastro, grupo e evento/perfil usam validação compartilhada; cenários cadastro/grupo |
| Confirmação de senha incorreta aparecia apenas no rodapé | Mensagem no campo de confirmação e destaque vermelho, removido ao corrigir; senha opcional no perfil preservada | Cadastro, redefinição e edição do perfil |
| Horário já passado no dia atual tinha mensagem genérica no final | Mensagem e foco no horário; data inválida é indicada no campo de data | Cenário com relógio controlado e horário passado |
| Cadastro aguardando confirmação era apresentado em vermelho como erro | Estado informativo de confirmação, link de login, formulário removido para evitar novo envio acidental | Cenário de cadastro sem sessão |
| Recuperação de senha prometia envio e prazo fixo de uma hora sem verificar configuração real | Orientação condicional e neutra, com `role=status`, sem revelar existência de conta | Cenário de recuperação |
| Exceções em operações de autenticação, grupo, convite, perfil, mural, presença ou check-in podiam deixar o estado ocupado ativo | `try/catch/finally`, erro de conexão acionável e liberação do botão; texto digitado não é apagado ao falhar | Revisão de código e cenários de erro de login/grupo/perfil/check-in |
| Nome salvo seguido de senha recusada não atualizava o contexto do perfil | Atualizar o nome local assim que essa gravação tiver sucesso, mantendo mensagem de sucesso parcial | Cenário de edição de perfil com senha recusada |
| Mensagens do check-in não eram anunciadas como status/alerta; e-mail/tag do perfil sem associação label/input | Papéis semânticos e labels associados | Revisão e cenário de check-in inválido |
| Plural “mensagems” no mural | Corrigido para “mensagens” | Revisão de renderização do grupo |
| Dependência transitiva de desenvolvimento `cross-spawn` 7.0.6 sinalizada pelo npm audit | Atualização de lockfile para 7.1.2, mantendo os ranges compatíveis | `npm audit`: zero vulnerabilidades reportadas no momento da execução |

A validação de pagamentos por campo, solicitada anteriormente, também foi exercitada no navegador: chave longa da captura é o único campo marcado quando os demais são válidos; borda vermelha conferida por CSS nos temas claro e escuro; dinheiro não exige dados PIX. Nenhuma mudança na regra de cobrança manual ou confirmação bancária.

A indicação de erros de senha/nome ocorre ao tentar enviar (e em `invalid` do HTML), sem inserir alertas no `blur` antes do clique: isso evita deslocar o botão no meio da interação. Erros já visíveis são recalculados conforme a edição.

## Evidências automatizadas

### Aplicação e banco isolado

- `npm run check`: ESLint, TypeScript, testes e build Next aprovados.
- Gamificação: cinco blocos aprovados.
- Regressões helpers/React: quinze blocos aprovados.
- Banco: **51 cenários** aprovados no PGlite com migrações `0001`–`0015`, incluindo RLS, permissões, banimento, idempotência, horário, missões, pagamentos e expiração PRO.
- `npm audit`: zero vulnerabilidades reportadas. Não é auditoria completa de segurança.
- `git diff --check`: aprovado.

### Navegador real, backend simulado

Adicionados **17 cenários**, executados em Chromium desktop (1280 × 720) e viewport mobile (390 × 664), total **34 execuções aprovadas**, sem retries na execução local final. O perfil mobile é emulado em Chromium; **não é Safari/iPhone físico**.

A suíte final roda sobre **build de produção local (`next build` + `next start`)**, usando URL e chave fictícias, sessão fixture e interceptação das chamadas HTTP ao Supabase. Outros destinos externos são bloqueados. Verifica navegação, renderização, validação, foco de erro, CSS de destaque claro/escuro, recuperação após erro e ausência de exceções não tratadas. Mede overflow horizontal nas telas dos cenários aplicáveis; não equivale a auditoria WCAG completa.

Cobertura:
1. Início com falha de consulta e recuperação.
2. Grupos com falha de consulta e recuperação, sem falso vazio.
3. Agenda com falha de consulta e recuperação.
4. Perfil com falha nas contagens e recuperação, sem falsos zeros.
5. Cadastro com espaços, confirmação incorreta e orientação de confirmação de e-mail.
6. Login recusado e recuperação de senha.
7. Nome de grupo inválido e falha de gravação com botão liberado.
8. Criação de evento, falha de leitura, chave PIX inválida, foco/borda claro-escuro e salvar com dinheiro sem PIX.
9. Perfil com confirmação incorreta e sucesso parcial ao salvar nome/senha.
10. Página PRO gratuita, preços mensal/anual e contratação desabilitada.
11. Grupo com evento e confirmação de presença, sem disparar pagamento.
12. Check-in com payload inválido, sem chamar RPC.
13. Explorar com falha e recuperação.
14. Redefinição de senha com confirmação inválida e recusa do servidor.
15. Enquetes com falha de leitura, retry e estado vazio legítimo.
16. PRO com falha de leitura, benefícios bloqueados e nova leitura de acesso válido.
17. Horário de evento passado no mesmo dia, com indicação no campo correto.

Arquivos: `tests/browser/sistema.spec.ts` e `playwright.config.ts`. `npm run test:browser` cria um build separado com configuração fictícia; não rodar um build de publicação em paralelo na mesma pasta `.next`. No CI, o job `browser-ui` instala o Chromium e preserva traces/capturas **apenas de falha** por sete dias. `npm run check` permanece sem dependência de navegador.

Para reproduzir:

```sh
npm ci
npx playwright install --with-deps chromium
npm run check
npm run test:browser
npm audit
```

Não reutilizar um servidor local apontado para produção na porta 3100. Para Linux restrito, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` permite informar um Chromium já instalado; bibliotecas compartilhadas continuam sendo responsabilidade do ambiente. Binários e artefatos de execução não entram no Git.

## Diagnóstico remoto, sem alteração de dados

Projeto BORA2.0 (`prkvntobbkxjyefcvloe`):

- Auth, banco, REST e Storage responderam `ACTIVE_HEALTHY`.
- As **22 tabelas públicas** retornadas pelo catálogo estavam com RLS habilitado. Isso não prova que todas as políticas estejam corretas; os cenários de isolamento são executados separadamente no banco local.
- Bucket `avatars` público, limite de 5 MB: comportamento existente para fotos estáticas, não para imagens privadas PRO.
- Histórico remoto contém a migração de pagamentos `20261129230506` / `bora_0014_pagamentos_manuais`.
- **PRO ainda não está instalado**: `pro_acessos` ausente e sem bucket `pro-media` no diagnóstico. A migração `0015` está somente no PR e nos testes locais.
- Apenas metadados/saúde foram consultados; não foram lidos perfis, mensagens, pagamentos individuais ou tokens.

## Pendências e melhorias priorizadas

### Antes de publicar este PR com PRO

1. Aplicar somente a migração `0015` no ambiente apropriado **antes** do frontend, seguindo [plano-pro.md](plano-pro.md). Não reaplicar o histórico timestampado.
2. Executar homologação real isolada com pelo menos duas contas: organizador e participante, além de conta externa/banida para isolamento. O ambiente não tinha credenciais de staging na revisão; não foram solicitadas senhas pessoais nem criadas contas reais para testar.
3. Verificar upload real, geração/renovação/revogação de URLs assinadas e exibição das personalizações entre duas sessões. Pipeline de mídia servidor, quotas e retenção continuam limitações conhecidas da fundação, não resolvidas por testes de navegador com fixtures.
4. Conferir checks do PR e preview após o último commit; PR aprovado por CI não é deploy de produção. Esta revisão não inclui merge nem aplicação remota de SQL.

### Antes de declarar E2E integrado concluído

- Cadastro → recebimento real de e-mail → callback → sessão; recuperação com link válido/expirado e persistência após reload/logout.
- Criar grupo → convite → entrada da segunda conta → criar/editar evento → presença → mural realtime → enquete/voto → itens compartilhados → ranking/missões, em sessões diferentes e com permissões diferentes.
- Pagamento manual: PIX/dinheiro/ambos, declaração, revisão do organizador, recusa com motivo, reenvio e histórico; não efetuar transferência bancária para testar a interface.
- QR em câmera física (Android e iOS), janela de check-in, token rotacionado, participante removido e reenvio idempotente.
- Preferências de lembretes e entrega efetiva de push/e-mail com cron, sem disparar para usuários reais durante homologação.
- Expiração PRO e renovação sem/com lacuna, banner removido por organizador sem PRO, perda de vínculo, GIF/foto estática com movimento reduzido.

### Próximas melhorias, não bloqueios demonstrados pelos testes desta revisão

- Ampliar validação inline aos formulários secundários (enquetes, itens e ações administrativas), que ainda podem mostrar erro de servidor em alerta geral.
- Padronizar tratamento de erro e retry nos demais subcomponentes (lembretes, foto, listas de check-in/itens) e páginas de edição. A proteção contra estado ocupado preso foi aplicada aos handlers citados, não a todos os handlers existentes.
- Adicionar Firefox/WebKit, telas de 320 px, texto ampliado, leitores de tela, contraste de todas as paletas e testes de performance com grupos grandes. A suite atual não mede todas essas condições.
- Coleta de erros com contexto sem dados pessoais, paginação/consulta agregada das contagens de membros e observabilidade de falhas de Storage/cron.
- Antes de comercializar PRO: processamento/moderação de mídia no servidor, cotas, retenção/coleta de órfãos e ledger/webhooks de billing idempotentes. A contratação permanece desabilitada.

## Parecer

As falhas encontradas dentro dos cenários exercitados foram corrigidas e possuem cobertura automatizada. **Não foi identificado um bloqueio novo nos testes concluídos**, mas a falta de implantação da `0015` é um bloqueio conhecido para publicar o frontend PRO com benefícios operacionais. Aprovação final integrada depende da homologação real acima; os testes desta revisão não devem ser apresentados como prova de E2E completo em produção.

## Evolução posterior: organização da página do grupo

A página do grupo foi separada em Eventos, Mural, Enquetes, Pessoas e Atividade, sem remover funcionalidades. Eventos abrem como cartões compactos e expansíveis, inclusive no histórico. Recursos do cartão são montados só na primeira abertura, evitando consultar/gerar QR antes de abrir; recolher preserva formulários já abertos. Seções visitadas também preservam o rascunho do mural ao navegar entre elas. Editar/excluir grupo ficam em Gerenciar.

A suíte de navegador passou a ter **18 cenários / 36 execuções desktop-mobile**. O cenário adicional verifica tela inicial sem detalhes, abertura pelo teclado, fechamento/reabertura sem nova consulta de token, presença/pagamento/edição/QR nos detalhes, seções isoladas, preservação de rascunho, histórico com pagamento mas sem RSVP/edição e ausência de overflow horizontal. Somente o grupo usa o novo modo compacto; agenda e dashboard mantêm a apresentação expandida. Nenhuma mudança de schema ou de permissões foi necessária.
