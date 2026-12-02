# BORA PRO — fundação sem cobrança

## Decisões e estado desta entrega

Escopo escolhido pelo responsável: **página + benefícios com estrutura de acesso, sem cobrança ainda**. Valores de apresentação: **R$ 10/mês** e **R$ 100/ano** (R$ 20 a menos do que 12 mensalidades). Ao final do período concedido/pago, sem renovação, a sequência contínua zera. Cancelar a renovação no futuro não deve interromper um período já pago. O responsável também pediu avisos antes do vencimento.

Esta entrega prepara o código e a migração `0015_pro_personalizacao.sql`. **Não aplica SQL ao Supabase remoto nem concede PRO a contas reais.** A página apresenta contratação "em breve", com botão desabilitado. Escolher mensal/anual só altera a apresentação local; não cria pedido, checkout, assinatura ou registro financeiro. Pagamentos manuais de eventos não concedem PRO.

Não há gateway, webhook, débito, renovação automática, cancelamento de assinatura, reembolso, impostos, nota fiscal, cupom, avaliação grátis ou painel administrativo de concessão nesta etapa. Bordas compradas avulsamente também não estão à venda. O lançamento comercial exige uma entrega separada.

## Funcionalidades preparadas

- `/pro`: página autenticada com comparação gratuito/PRO, valores, benefícios, regras e estúdio de prévia.
- Botão **PRO** ao lado do avatar do perfil no header, também acessível no mobile. Link no perfil.
- Catálogo de sete paletas (incluindo o padrão), com cores/gradientes e compatibilidade com claro/escuro. Catálogo fixo, sem CSS/HTML arbitrário do usuário.
- Quatro bordas PRO além de "sem borda", uma com pulso animado. Todas incluídas no catálogo PRO desta fase; nenhuma cobrança avulsa.
- GIF pequeno separado da foto estática gratuita. O componente `Avatar` compartilha o visual no header, perfil, mural/chat, lista de membros e ranking. Não altera nome, texto da mensagem ou pontuação.
- Banners de grupo e de evento com upload após a criação, na área **Personalizar banner · PRO** do próprio grupo/cartão de evento. Grupo exige admin ativo; evento exige criador ativo ou admin ativo. Não há upload no formulário inicial.
- Medalhas de início, 1, 3, 6 e 12 meses contínuos. Exibidas no perfil/página PRO e no título acessível do avatar (além do selo PRO). São meses civis com ajuste para fim de mês, não simplesmente blocos de 30 dias.
- Preferências ficam salvas após vencimento; sem acesso válido o tema volta ao padrão e GIF/borda/banner/medalha PRO deixam de ser exibidos. A foto estática, dados, mensagens e selos gratuitos não são apagados.

## Avisos e expiração

**Implementado: aviso dentro do app**, na última semana do acesso e após o vencimento. O aviso informa prazo, perda da exibição de visuais/medalhas e reset da sequência; linka a página PRO. Não há e-mails/push enviados nem cron de avisos nesta fase.

A validade no banco depende de `inicio <= now() AND fim > now()`, sem depender de cron para expirar. RPCs já negam alterações após o fim. Leituras públicas/contextuais mascaram recursos PRO vencidos, inclusive `sequencia_desde`.

No browser, o provider busca visuais em lotes de até 100 IDs de avatares montados, compartilha o resultado entre mensagens e revalida a cada minuto com aba visível, ao recuperar foco e ao voltar à aba. O tema do próprio usuário também agenda o retorno ao padrão no horário de fim. Visuais de terceiros e banners podem levar até o próximo ciclo de atualização (aproximadamente um minuto) para refletir perda de vínculo ou acesso. Abas suspensas pelo navegador atualizam ao voltar. Não é uma promessa de revogação instantânea de bytes já baixados.

O formulário de personalização sempre confere acesso no servidor antes de persistir. A prévia local é liberada a todos, claramente identificada, sem concessão de direito no banco. Falha de consulta remove os visuais cacheados e mostra erro na página PRO; não infere assinatura ativa.

## Contrato de dados

### `pro_acessos`

Período de acesso, ciclo e início da sequência. Usuário só lê a própria linha; não insere/atualiza/exclui. `service_role` é autoridade de confiança.

`definir_periodo_pro(p_usuario, p_inicio, p_fim, p_ciclo)` só tem EXECUTE para `service_role` (e proprietário do banco). Usa advisory lock por usuário, valida período/ciclo e não reduz períodos já concedidos. Durante acesso contínuo, conserva `sequencia_desde`; após interrupção, uma nova concessão começa a sequência na hora atual, sem restaurar retroativamente a sequência antiga.

A RPC **não representa prova de pagamento**: é uma fundação administrativa/para futuro webhook. O sistema não tem tela que a chame. O futuro provedor deve autenticar e deduplicar os eventos, relacionar o comprador, verificar valor/moeda/produto/período e conciliar falhas/chargebacks antes de conceder ou revogar acesso. Não usar o PIX manual dos eventos para isso. Cancelamento no fim do período requer estado do provedor na etapa de billing, ainda não implementado.

O período histórico final pode permanecer na tabela após expirar, mas não autoriza os benefícios e seu contador efetivo é zero. A renovação após uma lacuna recomeça a sequência. Não há histórico de cobranças/concessões ou ledger de assinaturas nesta fase; é necessário adicioná-los antes de vender.

### `pro_visuais`

Catálogo fechado de tema/borda e caminho de GIF. Usuário lê suas preferências; writes só por `salvar_visual_pro`, que exige PRO e verifica mídia própria presente em Storage. `ler_visuais_pro` retorna visuais efetivos apenas do próprio usuário ou de colegas ativos de grupo compartilhado, limitando o lote a 100. Não expõe a preferência de tema pessoal dos colegas.

### `pro_banners`

Referência a um grupo ou evento, imagem e responsável PRO. Sem acesso direto de clientes. RPC de escrita exige organização e PRO para adicionar/substituir; remover continua permitido ao organizador mesmo sem PRO. Leitura exige participação ativa no grupo e o acesso/permissão de organização ainda válidos do responsável pelo banner. Grupo público não torna esse banner público nesta fase. Saída/banimento do responsável oculta o banner; outro organizador PRO pode substituí-lo.

## Mídia e acessibilidade

Bucket **privado** `pro-media`, tipos GIF/JPEG/PNG/WebP e máximo de **5 MB no Storage**. Pastas por usuário e nomes UUID, sem sobrescrita pelo formulário. Políticas de upload exigem titular PRO ativo; leitura é contextual por objeto. GIF de perfil precisa de extensão `.gif`; banner não aceita GIF ou SVG. A mídia só é exibida por URLs assinadas por 90 segundos, renovadas na revalidação. Uma URL já emitida pode continuar acessível durante esse prazo; nenhum sistema pode recolher um arquivo já baixado.

Validação adicional **no navegador**, não um sanitizador de backend: GIF até **2 MB e 512 × 512** com verificação de cabeçalho; banner até 5 MB com magic bytes JPEG/PNG/WebP. Esta validação UX não impede um cliente customizado de subir um GIF maior (até o limite geral do bucket), enviar arquivo malformado com MIME/extensão permitidos ou metadados enganosos. Antes da venda pública, adicionar processamento/decodificação e limites por usuário no backend, moderação, remoção de metadados, quotas e limite total de armazenamento. Não confiar apenas no MIME enviado.

Upload seguido de erro ao salvar a referência tenta remover o novo objeto. Substituir/remover uma referência não apaga automaticamente arquivos antigos, para não quebrar referências compartilhadas e permitir recuperação. **Retenção e coleta de órfãos precisam de rotina administrativa**; a política SELECT pode impedir cleanup pelo próprio usuário após expirar. Não tratar o bucket como arquivo permanente sem limites. Nunca criar bucket público para contornar assinatura de URL.

Com `prefers-reduced-motion: reduce`, GIF é substituído visualmente pela foto estática e pulso é desligado. Isso não garante que o navegador deixe de baixar o GIF escondido por CSS. Paletas vêm de catálogo controlado; contraste final, leitor de tela, movimento e performance em dispositivo real ainda precisam de validação manual. Não há garantia de acessibilidade baseada somente no build.

## Implantação segura

1. Aprovar publicação da fundação, confirmar projeto/ambiente, criar backup externo com restauração verificada e validar em staging isolado.
2. O banco já deve ter `0001`–`0014`. Aplicar somente o novo delta `0015`, com transação e `lock_timeout` de 5 segundos. O histórico remoto usa timestamps: reconciliar versões; **não reaplicar migrações antigas, não usar `db push --include-all` cegamente**.
3. Confirmar bucket privado, limites/MIMEs e grants de schemas `storage`/roles de infraestrutura do ambiente. No PGlite esses schemas são simulados.
4. Não conceder PRO em produção apenas para demonstrar a página. Em staging, um administrador confiável pode conceder acesso a conta descartável por `definir_periodo_pro` e verificar todas as regras abaixo. Nunca colocar `service_role`, credenciais ou chaves de pagamento no frontend.
5. Publicar frontend depois do SQL. Esta entrega não altera secrets, função de lembretes, cron, preço de eventos ou Auth.
6. Acompanhar erros de RPC/Storage, frequência de assinaturas de URL, custo de mídia e métricas de latência. Conferir o botão de contratação desabilitado e os textos de ausência de cobrança.
7. Rollback: preferir correção adiante. Frontend anterior ignora as novas tabelas, mas não apagar mídia/preferências/períodos. Nada foi cobrado por esta fundação. O provedor de cobrança futuro deve ter rollback e reconciliação próprios.

## Verificações automatizadas

`npm run check` executa lint, TypeScript, gamificação, regressões helpers/React, PGlite e build. Foram adicionados nove cenários SQL PRO: total **51 cenários**, com todas as migrações `0001`–`0015`, sem rede ou banco remoto. Regressões helpers/React: **15 blocos** no total.

Cobertura: ausência de autoativação/escrita direta, RPC só do serviço, validação de período, renovação contínua/reset pós-lacuna, catálogo fechado, mídia própria, isolamento de colegas/externos/banidos, expiração sem cron, banners condicionados a direitos e validade, política de Storage. Helpers cobrem preços/avisos, meses civis, vencimento exato, tipos/tamanhos/cabeçalhos e dimensões GIF; React cobre renderização compartilhada do avatar PRO versus gratuito e fallback de movimento reduzido.

Esses testes não comprovam PostgREST real, SDK Storage/URLs assinadas reais, processamento de imagens, concorrência em múltiplas conexões, pagamentos, rede do navegador ou entregas de mensagens. Não houve concessão remota de acesso nesta entrega.

### Smoke tests em staging antes de publicar

- Grátis abre `/pro`, compara mensal/anual, experimenta paletas/bordas; não consegue contratar, salvar visual, subir mídia ou conceder acesso via API.
- Conta PRO de staging salva tema/borda, recarrega e abre outra aba/dispositivo. Outro membro vê borda/GIF no chat/ranking/membros sem herdar o tema pessoal.
- Avatar gratuito segue aparecendo normalmente. Com movimento reduzido, foto estática substitui GIF e não há pulso.
- GIF válido, MIME falso, SVG, imagem grande e falha de upload/salvamento; conferir referências/cleanup e erro claro.
- Banner de grupo por admin, banner de evento por criador/admin, usuário sem permissão, grupo público visto por externo, substituição e remoção sem PRO.
- Vencer acesso: novas gravações negadas imediatamente no banco, tema/visuais/banners somem na atualização, preferências permanecem. Renovar sem lacuna mantém medalha; conceder após lacuna inicia em zero.
- Avisos de 7 dias, 1 dia e vencido mostram o que será perdido. Nenhuma promessa de e-mail/push ou renovação automática.
- Banir/remover responsável pelo banner e colega do GIF: ler/assinar novamente deve ser negado; URL emitida expira no prazo curto.
- Teclado, leitor de tela, largura mobile/header, contraste claro/escuro, latência e consumo com mural cheio de avatares.
