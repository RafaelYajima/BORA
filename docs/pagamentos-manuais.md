# Pagamento opcional — PIX e dinheiro

## Estado e escopo

Implementação na branch `arena/58bde9a9-bora`, PR #20, sobre a versão com migrações `0001`–`0013`. Após autorização explícita do responsável, **`0014_pagamentos_manuais.sql` foi aplicada em 29/11/2026 ao BORA2.0**, referência `prkvntobbkxjyefcvloe`, com versão remota `20261129230506` e nome `bora_0014_pagamentos_manuais`. A publicação do frontend é acompanhada pelos checks do PR/commit de merge. O registro `implantacao-2026-11-29.md` refere-se à entrega anterior.

Antes da migração foi preservada uma cópia lógica privada das 19 tabelas públicas e metadados de funções/policies/ACLs/triggers em `bora_backup_pagamentos_20261129`, com contagens conferidas e acesso negado aos clientes e `service_role`. Essa cópia no próprio banco não substitui backup externo/PITR, não inclui Auth/arquivos de Storage e não recria constraints/índices/defaults das tabelas CTAS. Não houve staging separado ou teste de restauração integral.

Após aplicar o SQL, foram conferidos RLS das três tabelas, ausência de writes diretos e acesso às RPCs somente por autenticados (com autorização interna). Um smoke transacional no PostgreSQL remoto passou para evento gratuito/pago, declaração PIX/dinheiro, valor canônico, idempotência, conferência/correção, versões desatualizadas, bloqueio de exclusão e isolamento de terceiros. Todas as escritas sintéticas foram revertidas; nenhum registro financeiro de teste persistiu, nenhuma conta foi criada e nenhuma transferência foi feita. As contagens de perfis/grupos/eventos existentes foram preservadas. Não houve alteração de secrets, Edge Functions ou cron.

Esses testes SQL não substituem navegação E2E/PostgREST autenticado no navegador, compatibilidade com bancos ou concorrência entre conexões. O roteiro manual abaixo permanece necessário.

O responsável escolheu **PIX com conferência manual e dinheiro**. Não se trata de gateway ou confirmação bancária: o BORA não recebe dinheiro, não lê extrato, não valida titularidade de conta/chave no DICT e não faz estorno. A sintaxe da chave e o BR Code são validados localmente, mas a validade bancária e a entrega de valores dependem do banco e da conferência humana. Sem cartão, parcelamento, divisão de valores, pagamentos parciais ou comprovantes anexados.

## Uso

1. Criador do evento ou admin ativo abre criar/editar evento.
2. Marca **Cobrar participação neste evento**, define valor fixo por participante de R$ 0,01 a R$ 999.999,99 e escolhe **PIX**, **dinheiro** ou **ambos** no seletor deslizante de formas aceitas. Isso define as opções disponíveis, não a forma usada por todos os participantes. Sem marcação, não há cobrança.
3. Para PIX, informa chave, nome e cidade do recebedor. CPF/CNPJ sem pontuação, telefone internacional com `+55`, e-mail ou chave aleatória. Nome/cidade são convertidos para caracteres alfanuméricos sem acentos (25/15 caracteres). Prefira chave aleatória para reduzir exposição de dados pessoais.
4. Participante ativo abre **Pagamento do evento**, inclusive no histórico de eventos. Pode ler/copiar o PIX ou escanear o QR **no aplicativo bancário**, conferindo destinatário e valor. Este QR não é o QR de check-in.
5. Somente depois de transferir ou entregar dinheiro, escolhe **uma única forma utilizada**, entre as aceitas pelo evento, e usa **Já fiz o PIX** / **Já entreguei o dinheiro**. Isso cria o status **Aguardando conferência**, nunca confirma recebimento.
6. Criador do evento ou admin ativo abre o mesmo painel e confere os registros (páginas de 50), verificando extrato ou dinheiro em mãos. Pode confirmar ou recusar com motivo.
7. Uma confirmação equivocada pode ser corrigida com motivo obrigatório, preservando histórico. Correção de status **não devolve dinheiro**. Após recusa, participante pode informar novamente, inclusive com a outra forma aceita. Não pagar duas vezes: contatar o organizador se já transferiu e houver divergência.

Sem pagamento cadastrado, o painel informa que não há cobrança. Chaves/códigos legados do PIX simulado não são reutilizados nem considerados prova de pagamento.

## Integridade e privacidade

- Configuração do recebedor em tabela separada: somente membros ativos do grupo podem ler, mesmo que o evento e grupo sejam públicos.
- Participante ativo lê apenas seu registro e histórico; organizador/admin ativo pode ler os registros do evento. Banimento/saída revogam esse acesso.
- Configuração, pagamentos e histórico não aceitam INSERT/UPDATE/DELETE diretos do navegador. RPCs validam sessão, vínculo, autoria e permissões.
- Evento e configuração são salvos na mesma transação: não deixar evento órfão se a configuração for inválida.
- Valor e usuário da declaração vêm do servidor. Retries de declaração/conferência não duplicam transições. O evento é bloqueado antes do registro de pagamento nas operações financeiras.
- Versões impedem declarar contra configuração antiga ou conferir registro alterado em outra aba. Se o recebedor mudou durante um pagamento externo, não repetir transferência; acertar com o organizador.
- Depois da primeira declaração, valor, formas e destinatário são imutáveis (mesmo em caso de recusa). Outros campos do evento futuro ainda podem ser editados. Para condições financeiras diferentes, criar outro evento e resolver manualmente quaisquer transferências anteriores.
- Registro mantém valor em centavos, forma, status, autor/data da revisão e observação. Histórico de transições é append-only para clientes; interface exibe as últimas 50 alterações por registro.
- Eventos com registros financeiros não podem ser excluídos. Exclusão em cascata de grupo/perfil também será bloqueada se apagar esses registros. Não apagar histórico para contornar essa restrição. Retenção, anonimização e fluxos LGPD exigem política posterior e operação administrativa revisada.
- Não há vínculo financeiro com RSVP, pontos, missões ou check-in. Pagamento não comprova comparecimento, nem check-in comprova pagamento.

Este controle é operacional/manual, não um livro contábil ou comprovante bancário. Admins de banco/service role continuam sendo autoridades de confiança; RLS não protege contra o administrador do projeto.

## Implantação

1. Revisar regras de retenção/exclusão acima e aprovar o rollout; backup externo e staging conforme o guia geral.
2. No ambiente alvo com `0011`–`0013`, aplicar somente `0014`, respeitando o histórico timestampado do remoto. Não executar `db push --include-all` nem reaplicar migrações antigas. A migração é transacional, com espera de lock limitada a cinco segundos.
3. Validar as tabelas/RLS/RPCs com contas descartáveis de staging. Não copiar dados de recebedores reais para testes.
4. Publicar o frontend da mesma entrega **depois do SQL**. A tela de salvar evento (inclusive gratuito) usa a nova RPC. A migração é aditiva e não habilita cobranças automaticamente em eventos antigos.
5. Não exige novos secrets, provedor, Edge Function ou alteração do cron. Apenas banco e frontend.
6. Em rollback, não apagar tabelas de pagamentos se houver registros. O frontend anterior ignora o recurso e perde acesso à conferência; preferir correção adiante e preservar os dados.

## Testes

`npm run check`: lint, TypeScript, testes de gamificação, regressões React/helpers, PGlite e build. Ao término desta implementação, **42 cenários SQL** (13 novos), **11 blocos de regressão** (incluindo BR Code/CRC, configuração das formas aceitas e escolha individual de PIX/dinheiro versus confirmação) e os testes anteriores passaram.

PGlite executa todas as migrações e testa configuração opcional/atômica, grants, privacidade em eventos públicos, banimentos, valor canônico, formas permitidas, idempotência, correções/histórico, bloqueio de edição/exclusão e versões desatualizadas. Não simula conexões PostgreSQL concorrentes nem HTTP PostgREST real.

O teste React usa fetch simulado, sem banco remoto ou transferências, e comprova que informar PIX não confirma o recebimento. Teste do gerador verifica TLV, valor, normalização, formatos de chave e o vetor conhecido `123456789 → 29B1` de CRC-16/CCITT-FALSE. Isso não substitui teste de compatibilidade bancária.

### Roteiro manual antes de liberar

- Evento gratuito, só dinheiro, só PIX e ambos; alternar pelo seletor, salvar, recarregar e editar. Ao escolher ambos, os dados PIX devem ser obrigatórios e o participante deve poder informar apenas PIX ou apenas dinheiro, nunca ambos.
- Valor inválido, nenhuma forma selecionada e chave inválida: recusar sem criar/alterar evento parcialmente.
- Duas contas participantes e uma de organizador: conferir isolamento entre participantes e acesso de pessoa externa/banida.
- Ler QR/Copia e Cola em banco de teste ou ambiente apropriado, conferir valor/destinatário **sem transferir dinheiro real só para validar UI**.
- Informar PIX/dinheiro, atualizar página, recusar com motivo, reenviar, confirmar duas vezes, corrigir confirmação; conferir histórico.
- Duas abas: mudar configuração antes de declarar e mudar registro antes de confirmar; ação antiga deve pedir atualização.
- Depois de declarar, impedir mudança de valor/destinatário e exclusão de evento/grupo; edição de nome futuro continua permitida.
- Evento passado continua permitindo declaração/conferência sem permitir edição do evento.
- Testar teclado, foco, cópia negada e conexão interrompida; falha de carregamento não deve exibir status financeiro antigo como atualizado.

## Formas aceitas versus forma utilizada

Após esclarecimento do responsável, a restrição temporária de uma forma por evento foi removida. **O organizador pode aceitar PIX, dinheiro ou ambos; cada participante escolhe uma só forma utilizada.**

O formulário do organizador usa um seletor deslizante com três posições (`pix`, `dinheiro`, `ambos`). O helper `formasAceitas` transforma essa escolha nos booleanos da configuração. Tanto PIX quanto ambos exibem/exigem os dados do recebedor; somente dinheiro os oculta, preservando o rascunho caso o organizador volte a habilitar PIX antes de salvar.

O painel do participante só oferece as formas habilitadas, em um grupo de radios exclusivo. Não existe a opção "ambos" para uma declaração individual. A RPC continua recebendo um único `p_forma`, e tanto dinheiro quanto PIX precisam de conferência manual. Trocar a opção antes de informar não cria uma transferência nem confirma recebimento.

Alteração somente de frontend, **sem nova migração ou modificação de dados remotos**: a API/tabelas da migração 0014 já aceitam essa combinação. Configurações existentes com ambas as formas carregam normalmente com "Ambos" selecionado.

Na edição, a existência de registros financeiros continua sendo consultada antes de liberar o formulário. Com registros, os campos de cobrança ficam desabilitados e a configuração original é enviada sem conversão. O servidor continua sendo a autoridade para bloquear alterações, inclusive se chegar uma declaração enquanto a tela está aberta.

Os seletores do organizador mantêm radios nativos, foco de teclado, área de toque de 44px e respeito a movimento reduzido. Regressões verificam as três combinações e suas flags, indicador/campos condicionais, bloqueio de cobranças registradas, exclusividade da escolha individual e envio de PIX/dinheiro em chamadas separadas (API simulada, sem valores reais).
