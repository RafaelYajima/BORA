# BORA 2.0

Versão nova do sistema de grupos e eventos, migrada do PHP + MySQL para **Next.js 16 + TypeScript + Supabase**.

## O que mudou em relação ao PHP

| Antes (PHP) | Agora (BORA 2.0) |
| --- | --- |
| Tabelas MySQL (`usuarios`, `grupos`, `eventos`...) | Postgres no Supabase com `profiles`, `grupos`, `grupo_membros`, `eventos`, `presencas`, `mensagens` |
| Senhas bcrypt e tokens de recuperação próprios | Supabase Auth (recuperação de senha nativa) |
| Fotos em `uploads/` | Supabase Storage (bucket público `avatars`) |
| Chat via polling AJAX | Realtime do Supabase |
| Sessão PHP | Sessão JWT do Supabase no navegador (cliente singleton) |
| SQL sem permissões | Row Level Security (RLS) em todas as tabelas |
| CSS próprio | Tailwind CSS + tema claro/escuro |

## Funcionalidades

- Cadastro/login e recuperação de senha.
- Criação de grupos com código de convite; entrada por código; administradores podem promover/remover/banir membros, gerar novo código, editar e excluir o grupo.
- Eventos com data, hora, endereço e ponto no mapa (Leaflet/OpenStreetMap); criação, edição e exclusão. Novos eventos só aceitam data/hora futuras e eventos encerrados não podem ser editados.
- Confirmação de presença (vou / não vou) com contagem.
- Cronograma com próximos eventos e histórico; eventos já realizados mostram apenas informações básicas (nome, data, local e resumo de confirmações), sem ações de presença, calendário ou convite.
- Gamificação leve: pontos por criar evento, confirmar presença (bônus de antecedência) e participar do mural, com selos e ranking dentro de cada grupo.
- **Diferencial acadêmico:** missões adaptativas geradas e validadas no banco, com perfil de engajamento, escolha ε-greedy explicável, elegibilidade, até três ofertas e uma conclusão por semana. O motor TypeScript mantém a avaliação offline de referência (ver `docs/artigo-gamificacao-adaptativa.md`).
- Enquetes de encontro para votar em datas/horários, com prazo opcional, encerramento automático ou manual pelo criador/admin e opção de excluir a enquete.
- Lista “Quem traz o quê” em cada evento, com sugestão de itens, autoria da sugestão e opção de assumir cada um.
- Check-in de participantes pelo QR exibido pelo organizador, com token renovável, registro automático pela câmera ou código digitado e status visível para quem já fez check-in.
- Exploração de encontros públicos próximos no mapa, com filtro de distância, entrada direta em grupos públicos e privacidade controlada por organizador/grupo.
- Lembretes automáticos 24h e 1h antes do evento por push (Web Push/Service Worker) e e-mail, complementando o arquivo `.ics`.
- Mural de mensagens em tempo real, com opção de restringir o envio a administradores (a leitura permanece aberta a todos os membros).
- Perfil com nome, tag, foto e resumo de participação.
- Convite para grupos por link/código, com compartilhamento nativo, WhatsApp e cópia rápida; o link já preenche o código na tela de entrada.
- Eventos exportáveis para calendário (.ics) com lembretes 1 dia e 1 hora antes, além de compartilhamento do convite com local e data.
- Interface responsiva (navbar no desktop, bottom nav no mobile) e modo escuro persistente.

## Stack

- Next.js 16 (App Router), React 19, TypeScript
- Tailwind CSS 4
- Supabase: Auth, Postgres (RLS), Storage e Realtime
- Leaflet para mapas, Nominatim/OpenStreetMap para autocomplete e geocodificação reversa, e ViaCEP para buscar endereços brasileiros pelo CEP (sem chave de API)
- lucide-react para ícones

> **Nota de arquitetura:** as consultas ao Supabase acontecem no navegador (`@supabase/supabase-js`, singleton com sessão em localStorage). Assim o app funciona em qualquer host sem precisar de um backend intermediary, e as regras de acesso ficam no RLS do banco. Para adicionar pagamentos depois (Stripe/Asaas), crie route handlers em `src/app/api/` com a chave secreta apenas no servidor; os webhooks podem usar o cliente de serviço do Supabase para dar acesso ao comprador.

## Rodando localmente

```bash
npm install
cp .env.example .env.local   # preencha com URL e chave publishable do seu projeto
npm run dev
```

Abra http://localhost:3000.

Validação completa: `npm run check` (lint, TypeScript, testes unitários, regressões React/JSDOM, integração SQL descartável e build). Requer Node.js 22. CI executa a mesma validação e verifica a Edge Function com Deno 2.

> **Atualização de segurança (29/11/2026):** esta versão depende das migrações `0011`–`0013` e do novo deploy da função de lembretes. Leia **[o guia de implantação](docs/implantacao-correcoes.md)** antes de publicar. O código no GitHub não aplica alterações ao Supabase automaticamente; bancos existentes precisam reconciliar seu histórico antes de executar `db push`.

## Banco de dados

As migrações estão em `supabase/migrations/`:
- `0001_init.sql` — tabelas, triggers, RLS inicial, Storage e realtime;
- `0002_security.sql` — perfis visíveis só para o próprio usuário e companheiros de grupo, grupos visíveis só para membros e RPC `buscar_grupo_por_codigo` para entrar sem expor a tabela;
- `0003_grupos_mensagens.sql` — corrige a leitura do grupo recém-criado pelo criador e faz o “mural restrito” limitar envio a administradores (todos os membros continuam lendo).
- `0004_enquetes_itens.sql` — enquetes/opções/votos e itens de evento, com RLS por membro do grupo.
- `0005_checkin.sql` — tokens de check-in por evento e registros de presença, com RPCs validadas por token e associação ao grupo.
- `0006_descoberta.sql` — sinalizadores de grupo/evento público, RLS de leitura por privacidade e RPC de entrada em grupo público.
- `0007_lembretes.sql` — inscrições push, preferências por evento, controle de envios e RPCs usadas pela Edge Function.
- `0008_refinamentos.sql` — prazo das enquetes com fechamento automático e autoria dos itens sugeridos no evento.
- `0009_validar_evento.sql` — trigger que bloqueia criação/alteração de eventos para datas ou horários passados.
- `0010_gamificacao_adaptativa.sql` — schema original de missões e logs;
- `0011_seguranca_integridade.sql` — grants, convites transacionais, banimentos, RLS contextual, colunas protegidas, votos, fuso, check-in e bucket;
- `0012_missoes_confiaveis.sql` — catálogo/baseline no servidor, elegibilidade, limites semanais, contagens completas e transições idempotentes;
- `0013_lembretes_confiaveis.sql` — fila com claim/retry, seleção por vencimento, destinos de push restritos e ajuste do cron existente;
- `0014_pagamentos_manuais.sql` — cobrança opcional por evento, PIX/dinheiro, conferência manual e histórico privado (veja [o guia](docs/pagamentos-manuais.md)).

### Lembretes

A Edge Function `enviar-lembretes`, após o deploy e a migração `0013`, roda a cada cinco minutos no job existente via `pg_cron` e envia notificações Web Push criptografadas com `web-push`; para e-mail, configure os secrets `RESEND_API_KEY` e `EMAIL_FROM` no Supabase. O ambiente anterior tinha o job `bora-lembretes` e os secrets `VAPID_*`/`CRON_SECRET`; confirme a configuração no projeto de destino. A migração não provisiona secrets nem cria um job ausente. O job `bora-enquetes-expiradas` (a cada 10 minutos) encerra automaticamente as enquetes cujo prazo venceu. O job `bora-missoes-expiradas` (diário às 03:00) expira as missões adaptativas antigas.

Para um projeto novo, aplique os arquivos em ordem. Para banco existente, não reaplique as migrações iniciais: siga o guia de implantação e reconciliação de histórico.

O projeto atual foi criado com:
- cadastro sem confirmação de e-mail (`mailer_autoconfirm = true`);
- bucket `avatars` público;
- tabela `mensagens` publicada no realtime;
- redirect URLs permitidas para localhost e para o host do preview.

Para produção, configure um SMTP próprio no Supabase (Authentication → SMTP), desative `autoconfirm` e ajuste Site URL/Redirect URLs para o domínio final.

## Diferencial — gamificação adaptativa

O BORA 2.0 inclui um motor de missões semanais personalizadas. No produto, a escolha e a validação são feitas no banco (`oferecer_missao`, `responder_missao`, `concluir_missao`), sem confiar em recompensas ou baseline do navegador. O motor de referência TypeScript calcula um índice de engajamento a partir de contagens já existentes, classifica o membro em iniciante, participante, organizador ou embaixador, ajusta a dificuldade conforme o desempenho recente e escolhe a missão com ε-greedy e probabilidade bayesiana de sucesso. A interface explica a escolha e permite trocar até duas vezes na semana. A RPC `concluir_missao()` confirma a meta e aplica transição idempotente; a nova cobrança opcional PIX/dinheiro é manual, independente das missões e do check-in (veja `docs/pagamentos-manuais.md`).

- Artigo: `docs/artigo-gamificacao-adaptativa.md`
- Resultados: `docs/resultados-gamificacao.json`
- Testes do motor: `npm run gamificacao:testar`
- Experimento offline: `npm run gamificacao:avaliar`

O experimento sintético comparou as políticas fixa, aleatória e adaptativa com 60.000 observações por condição. A política adaptativa obteve 42,375 pontos por usuário e 8,065 de arrependimento médio, contra 27,283 pontos e 9,469 da política fixa. Limitações e ameaças à validade estão detalhadas no artigo.

## Estrutura

```
src/app/(auth)/       login, cadastro, recuperação e nova senha
src/app/(app)/        dashboard, grupos, cronograma, perfil
src/app/auth/callback troca de código/token do Supabase no navegador
src/components/       shell, cards, formulários, chat, mapa, lista de eventos
src/lib/supabase/     cliente browser do Supabase
supabase/migrations/  schema + RLS + Storage
scripts/              testes unitários e simulação do motor adaptativo
docs/                 artigo acadêmico e resultados do experimento
```

O projeto PHP original continua no repositório `RafaelYajima/BORA`, intacto.

## Pagamento opcional dos eventos

Ao criar/editar um evento, marque **Cobrar participação neste evento**, informe o valor e selecione **PIX**, **dinheiro** ou **ambos** no seletor deslizante de formas aceitas. O participante escolhe apenas uma forma ao informar o pagamento. PIX gera QR e Copia e Cola a partir dos dados do recebedor. No evento, abra **Pagamento do evento**: o participante informa o pagamento realizado; criador do evento ou admin ativo confere o recebimento manualmente. Não há gateway, verificação bancária, cartão ou estorno automático.

**Depende da migração `0014` antes de publicar este frontend**, inclusive para salvar eventos gratuitos. Alterações de valor/destinatário e exclusões são bloqueadas após registros financeiros. Procedimento, limites e roteiro de testes: [docs/pagamentos-manuais.md](docs/pagamentos-manuais.md).

## BORA PRO — fundação sem cobrança

Página `/pro` com botão ao lado do avatar no header, valores de apresentação **R$ 10/mês ou R$ 100/ano**, estúdio de temas/bordas e contratação desabilitada. A migração **`0015_pro_personalizacao.sql`** prepara acesso controlado pelo serviço, catálogo de visuais, GIF separado da foto gratuita e banners privados. O avatar personalizado é compartilhado pelo chat, membros, ranking, perfil e header. Avisos de vencimento são **dentro do app**, na última semana e após o prazo; ainda não há cobrança, renovação, e-mail/push de assinatura nem bordas avulsas à venda.

**Não confundir fundação implementada com lançamento comercial.** Exige migração 0015 antes do frontend e validação de Storage/PostgREST em staging. Nenhum usuário recebe PRO automaticamente. Política de sequência, mídia e implantação: [docs/plano-pro.md](docs/plano-pro.md).

### Revisão de fluxos no navegador

- `npx playwright install --with-deps chromium` (primeira execução)
- `npm run test:browser` — 18 cenários em desktop e mobile (36 execuções), com API **simulada**, sem contas ou dados reais. O Playwright inicia o app com URL/chave fictícias e bloqueia acessos externos nos cenários.
- Esses testes rodam no job `browser-ui`, separado de `npm run check`. Traces e capturas de falha ficam como artefato do CI por 7 dias (fixtures fictícias; não apontar os testes para produção).
- Diagnóstico, correções, evidências e pendências para teste integrado real: [revisão de fechamento da primeira etapa](docs/revisao-primeira-etapa.md).

### Página do grupo

A entrada do grupo abre em **Eventos**, com cartões compactos (nome, resumo e data/horário). Clique em **Ver detalhes** para acessar presença, local, compartilhamento, itens, pagamento, banner, check-in e lembretes conforme as permissões e o período do evento. O histórico mantém acesso aos pagamentos, sem reabrir RSVP/edição.

**Mural**, **Enquetes**, **Pessoas** e **Atividade** ficam em seções próprias. Missões/ranking estão em Atividade; membros/convite em Pessoas. As seções e os detalhes carregam seus recursos na primeira abertura e preservam o estado ao recolher/trocar de seção na mesma página. Dashboard e agenda continuam no formato anterior.
