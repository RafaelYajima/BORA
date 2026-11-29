# Implantação das correções — 29/11/2026

## Estado desta entrega

**Atualização após autorização do responsável em 29/11/2026:** as migrações `0011`–`0013` foram aplicadas ao projeto BORA2.0 e a Edge Function foi atualizada para a versão 7. Consulte o [registro da implantação](implantacao-2026-11-29.md) para versões remotas, verificações, cópia lógica de segurança e limitações. As instruções abaixo continuam sendo o procedimento para outros ambientes; enviar código ao GitHub não aplica automaticamente as políticas do banco.

A auditoria original em `analise-tecnica-produto-2026-11-29.md` descreve a base anterior às correções; ela é um registro histórico, não o estado pretendido desta versão.

## O que foi implementado

### Segurança

- Revogação explícita de EXECUTE de funções administrativas para `PUBLIC`, `anon` e, quando indevido, `authenticated`; concessões específicas ao serviço.
- Entrada privada por `entrar_grupo_por_codigo`, com validação de convite e associação na mesma transação. Entrada pública validada e idempotente.
- Sem INSERT direto de membros; usuários banidos não podem apagar o próprio bloqueio.
- Leitura de membros/presenças limitada ao contexto autorizado.
- UPDATE por coluna para impedir troca de grupo, autoria, IDs, timestamps e parâmetros de missões pelo cliente.
- Proteção do último administrador com lock do grupo.
- FK composta para voto/opção da mesma enquete e validação imediata de prazo.
- Títulos do Leaflet como nós de texto; CSS e imagens do Leaflet servidos localmente.
- Upload de avatar limitado também no bucket: JPEG/PNG/WebP, 5 MB.
- Provedores de push restritos, redirects de envio bloqueados, timeout e cota de dez inscrições por conta.

### Integridade e uso

- Fonte única de token de check-in, sem usar coluna legada do evento. Revogação de acesso de organizadores removidos/banidos.
- Check-in idempotente, de 2h antes até 12h após o início. A janela é uma nova regra de produto explícita.
- PIX simulado removido do formulário e do componente de check-in. Campos legados são preservados no banco, sem assumir que representam pagamentos válidos.
- Datas/horários interpretados em `America/Sao_Paulo`; ICS em UTC e dobramento por bytes UTF-8. Não há mudança destrutiva de data/hora existentes.
- Eventos já iniciados aparecem como histórico; banco bloqueia edição de evento passado e mudança de presença após início.
- Lista de eventos acompanha troca de abas sem copiar o conjunto anterior para estado.
- Criador não admin encontra editar/excluir seu evento.
- Cliente Supabase singleton, observação de sessão, erro de perfil sem logout automático e tratamento de callback inválido.
- Convite preservado entre login/cadastro com destino interno validado.
- Modal de mapa nativo com foco/Escape, `aria-current`, progresso acessível, labels e redução de movimento.

### Missões

- Oferta, baseline, catálogo, recompensa e prazo definidos no servidor. Não há escrita direta nas tabelas de missões/logs pelo cliente.
- Política adaptativa explicável implementada no banco: perfis, probabilidade suavizada, dificuldade-alvo e ε-greedy sobre desafios elegíveis.
- Até três ofertas (duas trocas) e uma conclusão por semana/usuário/grupo, com semana iniciando segunda em São Paulo.
- Mural restrito e disponibilidade de eventos considerados na elegibilidade.
- Ofertas e transições serializadas; aceite/conclusão idempotentes.
- Resumo de ranking e progresso com contagens completas, independente das 150 mensagens exibidas ou de uma janela de 60 missões.
- Missões ativas anteriores são expiradas na migração, pois seus parâmetros vieram do cliente. **Histórico concluído e pontos legados são preservados e precisam de revisão caso haja suspeita de abuso.**
- O motor TypeScript e o experimento continuam como referência offline. Reproduzem a política da base acadêmica; o produto usa agora elegibilidade/cadência e autoridade no banco. Não apresentar os resultados sintéticos antigos como validação desta versão do produto.

### Lembretes

- Biblioteca `web-push` com VAPID/JWS correto e payload criptografado.
- Nome, horário, link e tag específicos do evento.
- Seleção por vencimento, sem lacuna entre execuções; horário explícito em São Paulo.
- Claim por lembrete/janela, lease de 2 minutos, retry em 5 minutos e máximo de cinco tentativas. Não reenviar a quem saiu/foi banido ou respondeu não vou.
- E-mail com chave de idempotência; serviço não registra conteúdo, e-mail ou token nos erros.
- Atualização do job já existente para `*/5 * * * *`; a migração não cria job nem secrets que não existam.
- Push é **at-least-once**, não exactly-once: crash após envio e antes de confirmação pode repetir. A tag reduz duplicidade visual; em múltiplos dispositivos, sucesso em um considera o lembrete entregue. Evolução futura: fila por dispositivo e observabilidade.

## Validação automatizada

Requer Node.js 22 e npm. Nenhuma credencial é necessária para estes testes:

```bash
npm ci
npm run check
```

`check` executa lint, TypeScript, testes do motor, regressões de datas/calendário/navegação/mapa/pontuação/push, teste de troca de props em React/JSDOM, integração SQL e build.

A integração SQL usa PostgreSQL em WASM (PGlite) inteiramente local e descartável. Executa tabelas, policies, grants, triggers e funções de negócio das migrações. Os únicos ajustes do bootstrap são: simular os schemas/roles de infraestrutura `auth`/`storage`, remover a extensão `pgcrypto` (UUID já é nativo) e não criar publicação realtime. **Não testa HTTP/PostgREST, GoTrue, Storage real, pg_cron ou concorrência entre conexões reais.** Esses pontos precisam de staging Supabase.

Resultado local desta entrega: `npm run check` passou, com cinco blocos do motor de gamificação, sete blocos de regressão e 29 cenários de banco; build concluído. A verificação Deno com lock congelado e o teste criptográfico de Web Push também passaram.

Também foi adicionado CI em `.github/workflows/qualidade.yml`, sem deploy nem secrets de produção.

Com Deno 2 instalado:

```bash
DENO_NO_PACKAGE_JSON=1 deno check --frozen --config supabase/functions/deno.json supabase/functions/enviar-lembretes/index.ts
DENO_NO_PACKAGE_JSON=1 deno test --frozen --allow-env=ECE_KEYLOG --config supabase/functions/deno.json supabase/functions/enviar-lembretes/push_test.ts
```

O teste de Web Push usa chaves sintéticas locais: verifica criptografia do payload e assinatura ES256 de 64 bytes com Web Crypto; não envia notificações reais. `--allow-env=ECE_KEYLOG` permite apenas a leitura feita pela dependência; não configurar `ECE_KEYLOG=1`, que habilitaria logs criptográficos da biblioteca.

## Ordem segura de implantação

1. **Obter aprovação para alterar o projeto Supabase.** Confirmar o projeto e um ambiente de staging isolado; não apontar testes de integração para produção.
2. Fazer backup/snapshot com restauração verificada. Exportar grants/default privileges, políticas e definições atuais. Identificar integrações externas que dependam das funções públicas, pois o endurecimento remove grants amplos.
3. Reconciliar o histórico de migrações. O remoto observado usava versões timestampadas e tinha uma entrada extra; o repositório usa `0001` etc. **Não executar `supabase db push --include-all` nem reaplicar `0001`–`0010` cegamente sobre o banco existente.** Instalações novas aplicam toda a sequência; ambientes existentes precisam aplicar somente os novos deltas, registrando/reconciliando as versões conforme o processo de migração adotado.
4. Em staging, aplicar **0011 → 0012 → 0013**, em ordem. São transações individuais; interromper se qualquer uma falhar. Não ignorar erros de policies com nomes divergentes: conferir o estado real.
5. Validar dados legados antes de validar a nova FK de votos:

   ```sql
   select count(*) as votos_inconsistentes
   from public.enquete_votos v
   join public.enquete_opcoes o on o.id=v.opcao_id
   where v.enquete_id<>o.enquete_id;
   ```

   A FK é `NOT VALID`: impede novos pares inválidos sem apagar dados antigos. Revisar/corrigir legados com aprovação e só então executar `alter table public.enquete_votos validate constraint voto_opcao_da_enquete;`. O CHECK de endpoints também é `NOT VALID`, com filtro adicional no sender para ignorar legados inseguros.
6. Conferir secrets existentes da função: `CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`; para e-mail, `RESEND_API_KEY` e `EMAIL_FROM`. Não colocar valores no Git. A chave pública em `push_config` precisa corresponder à privada configurada. Confirmar suporte do runtime Supabase à dependência npm/Deno usada.
7. Implantar a função: `supabase functions deploy enviar-lembretes --no-verify-jwt` no projeto correto. A autenticação é pelo `x-cron-secret`, não por JWT do usuário. Confirmar que o job faz **POST** e envia esse header; não imprimir o comando completo do job em logs, pois pode conter segredo.
8. Implantar o frontend desta mesma entrega e validar todos os fluxos com usuários descartáveis de staging. Versão nova do frontend depende das novas RPCs; versão antiga não funciona com os writes diretos revogados. **Planejar janela de manutenção** para não deixar versões incompatíveis no ar.
9. Para produção, pausar temporariamente o job de lembretes durante a troca SQL/função/frontend. O ajuste de frequência da migração preserva o estado ativo/inativo existente. Retomar somente após smoke test e verificação de autenticação do job.
10. Monitorar negações de RLS, falhas de RPC, jobs, tentativas esgotadas, entrega real em dispositivos e erros de frontend. Nunca considerar só `cron succeeded` como prova de entrega.

### Smoke tests obrigatórios em staging

- Conta externa não enumera membros/presenças privados, não entra só com UUID e não executa RPC administrativa via API.
- Convite correto entra uma vez; inválido e banido são rejeitados. Último admin não consegue se remover; grupo inteiro continua podendo ser excluído por admin.
- Criar/editar evento futuro, inclusive de madrugada; evento iniciado vai ao histórico e não aceita edição/resposta.
- Troca entre agenda e histórico; mapa com marcadores na primeira carga; título com marcação exibido literalmente.
- Voto em opção de outra enquete e voto após prazo recusados no banco.
- Missão sem parâmetros do cliente, até três ofertas, conclusão repetida sem log duplicado; progresso após mensagem/presença.
- QR de organizador aceito na janela; QR antigo recusado após rotação; ex-organizador bloqueado; retry sem duplicar check-in.
- Push em Android/Chrome, Firefox e Safari compatível, com permissão negada e endpoint expirado; testar logout e troca de conta no dispositivo.
- E-mail, falha do provedor, retries, concorrência de workers e link da notificação após login.
- Navegação mobile/teclado, foco/Escape do modal, contraste e leitor de tela em dispositivo real.

## Rollback e limites

Não voltar somente o frontend antigo após aplicar o SQL: ele depende de permissões deliberadamente removidas. Preferir correção adiante. Se houver falha grave, manter modo de manutenção e recuperar o snapshot/processo de rollback previamente testado; não reabrir permissões amplas como atalho.

Esta entrega não afirma concluir todos os itens da auditoria. Permanecem para ciclos posteriores:

- Tipos completos gerados do banco e verificação automatizada de drift com o projeto real.
- Migração para `inicio_em/fim_em` com fuso por evento e estados cancelado/em andamento; contrato atual é São Paulo para todos.
- Busca espacial paginada no servidor, paginação de agenda/histórico, cache e otimização das contagens para grupos grandes.
- Avaliação dos termos/provedor de autocomplete, cache/rate limit central, fontes locais e CSP completa.
- Fluxos LGPD de exportação/exclusão/transferência de titularidade, política de retenção e documentos legais.
- Analytics consentido, monitoramento de erros, métricas de entrega, testes E2E reais e testes de concorrência em PostgreSQL multi-conexão.
- Pagamentos reais via PSP/webhook; nenhuma cobrança é implementada nesta versão.
- Hardening adicional de sessão/SMTP/CAPTCHA/confirmação de e-mail, sujeito à configuração real do ambiente.
