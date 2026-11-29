# Registro da implantação — 29/11/2026

Projeto: **BORA2.0**, referência `prkvntobbkxjyefcvloe`. Implantação autorizada pelo responsável na conversa. Código de aplicação: commit `d0a2b8f`, PR #19. Este registro não contém valores de secrets, dados de usuários nem comandos de cron com credenciais.

## Banco

Aplicados apenas os novos deltas, pela API de migrações, preservando o histórico remoto anterior. Cada delta usou transação e `lock_timeout = '5s'`. Não foi executado `db push`, `--include-all`, reset ou reaplicação de `0001`–`0010`.

| Arquivo do repositório | Versão remota | Nome remoto |
| --- | --- | --- |
| `0011_seguranca_integridade.sql` | `20261129212022` | `bora_0011_seguranca_integridade` |
| `0012_missoes_confiaveis.sql` | `20261129212119` | `bora_0012_missoes_confiaveis` |
| `0013_lembretes_confiaveis.sql` | `20261129212144` | `bora_0013_lembretes_confiaveis` |

Os corpos das 21 funções alteradas foram comparados com os arquivos locais via hash, desconsiderando comentários de linha/espaços; todos corresponderam. Foram confirmados os grants restritos, INSERT direto de membros bloqueado, writes diretos de missões revogados, autoria protegida, RLS da fila e configuração do bucket de avatares.

Uma missão legada ativa foi expirada conforme a regra da migração. Os registros de perfis, grupos e eventos foram preservados, com contagens conferidas contra a cópia prévia. Nenhuma conta foi criada ou excluída.

## Cópia lógica e limites de recuperação

Antes das migrações, foi criada a área privada `bora_backup_20261129`, sem acesso de `PUBLIC`, `anon`, `authenticated` ou `service_role`:

- Cópias das 18 tabelas públicas prévias (CTAS), com contagens de origem/cópia conferidas.
- Tabela `snapshot` com 290 registros de metadados: funções, policies, ACLs de tabelas/colunas, default privileges, triggers, constraints, bucket e configuração original do job de lembretes.
- Os metadados do job podem conter credenciais: **não exportar essa tabela para Git, chat ou logs públicos**.

É uma cópia operacional no mesmo banco, **não um backup externo/PITR**. CTAS não recria constraints, índices ou defaults. Não inclui `auth.users`, arquivos do Storage nem prova restauração integral. Não foi criado ambiente de staging separado nem validado restore completo nesta execução; os testes de negócio remotos foram transacionais e revertidos. Manter a cópia restrita até definir retenção/backup externo. Recuperação exige administrador e revisão, não restauração automática de permissões inseguras.

## Função de lembretes

`enviar-lembretes` atualizada de v6 para **v7**, status `ACTIVE`, `verify_jwt=false`. A autenticação continua exclusivamente por `x-cron-secret`; chamadas sem segredo são rejeitadas. Para a interface de deploy de arquivo único, o conteúdo de `_shared/push.ts` foi incorporado ao corpo de `index.ts`, sem mudar sua lógica. O fonte modular permanece no repositório para deploy pela CLI.

Os secrets VAPID e `CRON_SECRET` existentes foram preservados, sem leitura de valores ou rotação. `RESEND_API_KEY` e `EMAIL_FROM` não estavam configurados; **o canal de e-mail permanece indisponível até configuração segura do provedor**. Não foram inventadas credenciais.

O job `bora-lembretes` foi pausado durante a troca. A migração alterou sua frequência de horária para `*/5 * * * *`, preservando o comando e as credenciais existentes. Após o smoke test da função, o estado ativo original foi restaurado e confirmado: job ativo a cada cinco minutos.

### Smoke tests remotos executados

- Criação temporária de grupo, admin inicial, evento futuro e token canônico.
- Resumo de engajamento, oferta repetida da mesma missão, aceite repetido sem log duplicado e conclusão sem progresso recusada.
- Remoção do último admin recusada; RPC administrativa e alteração de autoria bloqueadas para `authenticated`.
- Conta sem vínculo não lê token, membros privados nem resumo.
- Todas as escritas desses testes foram revertidas por `ROLLBACK`; não ficaram dados sintéticos de produto.
- Chamada real da função pelo comando autenticado existente do cron: **HTTP 200**, `processados=0`, `enviados=0`, `erros=0`.
- GET: **405**. POST sem segredo: **401**.
- Não havia lembretes cadastrados no momento do probe; nenhuma notificação ou e-mail foi enviado.

Os testes não comprovam entrega em dispositivo, navegação E2E no navegador ou concorrência entre conexões. Continuam pendentes os smoke tests manuais do guia geral e a configuração de e-mail. O merge/publicação do frontend é acompanhado pelos checks do PR e do Vercel; sucesso de build não equivale a validação desses fluxos reais.
