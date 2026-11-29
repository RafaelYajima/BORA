# BORA 2.0 — análise técnica e de produto

**Data:** 29/11/2026  
**Base analisada:** commit `1a8b2fe`, branch `arena/60ec8df7-bora`.  
**Escopo:** código Next.js/React/TypeScript, migrações SQL, função de lembretes, testes, documentação e metadados do projeto Supabase BORA2.0 conectado.

## 1. Parecer executivo

O BORA já tem um conjunto funcional relevante: grupos, convites, eventos, agenda, presença, mural realtime, enquetes, itens, check-in, descoberta e gamificação explicável. Não recomendo reescrever o aplicativo nem trocar de stack. A prioridade é **tornar confiável o que já existe**, antes de ampliar funcionalidades.

O maior problema não é visual: existe distância entre as regras apresentadas pela interface e as permissões efetivamente aceitas pelo banco. A aplicação usa acesso direto do navegador ao Supabase; essa arquitetura é válida, mas exige que o banco seja a autoridade de autorização e integridade, inclusive quando alguém ignora completamente a interface.

**Recomendação:** tratar os itens P0 antes de expandir o acesso público; em seguida corrigir integridade de missões, datas, check-in e sincronização de estado. Só depois investir em crescimento, pagamentos e refinamentos visuais maiores.

### Prioridades

| Prioridade | Significado | Itens principais |
|---|---|---|
| P0 | Corrigir antes de ampliar exposição | Privilégios das RPCs de lembretes; convites/banimento; XSS nos mapas |
| P1 | Corrigir no ciclo seguinte | Privacidade de membros/presenças; missões manipuláveis; alterações entre grupos; votos; fuso; check-in/PIX; estado da agenda; schema divergente |
| P2 | Consolidar qualidade e escala | Consultas e paginação; sessões; erros; acessibilidade; métricas; operação e LGPD |

**Não há evidência coletada de exploração ou incidente.** Foram identificadas permissões e caminhos vulneráveis; não foram realizados ataques contra usuários reais.

## 2. Método, evidências e limites

### Executado

- Leitura dos fluxos principais em `src/app`, componentes e bibliotecas.
- Leitura das dez migrações versionadas e da Edge Function.
- Instalação reproduzível com `npm ci --ignore-scripts`.
- `npm run lint`, `npx tsc --noEmit`, `npm run build`.
- `npm run gamificacao:testar` e `npm run gamificacao:avaliar`.
- Reprodução local de erro de data com relógio controlado e `TZ=America/Sao_Paulo`.
- Verificação do comportamento de HTML da versão instalada do Leaflet.
- Consultas **somente de leitura** a políticas, grants, definições de funções, colunas, histórico de migrações, bucket, fuso e agendamentos no Supabase conectado.
- Leitura da implementação publicada da função de lembretes, sem acessar valores de secrets.

### Limites importantes

- Não fiz alterações no banco, não criei usuários e não modifiquei dados de produção.
- Não consultei o conteúdo das mensagens, e-mails de usuários nem tokens de check-in.
- Não executei RPCs de negócio contra dados reais para demonstrar abuso.
- Não executei uma sessão E2E autenticada nem uma auditoria visual de navegador/dispositivos. Observações de UX são derivadas do código, não de entrevistas ou testes de usabilidade.
- Não medi Core Web Vitals, carga, tempos de consulta em produção ou entrega real de push/e-mail.
- Configurações atuais de SMTP, confirmação de e-mail, CAPTCHA, backups e recuperação não foram verificadas. O README não comprova seu estado atual.
- Grants e RLS foram confirmados no banco; a exposição HTTP exata também deve ser coberta por testes em staging com os papéis reais.

**Classificação de evidência:** “confirmado no banco” = metadados/definição atuais; “confirmado no código” = caminho identificado estaticamente; “reproduzido localmente” = resultado observado; “a validar” = depende de ambiente, concorrência ou decisão de produto.

## 3. Pontos fortes a preservar

1. **Escopo coerente:** o app resolve a coordenação de encontros, não apenas um CRUD de eventos.
2. **Stack adequada ao estágio:** Next.js + Supabase + Postgres é suficiente para evoluir sem microserviços.
3. **TypeScript strict habilitado**, build íntegro e componentes reutilizáveis de UI.
4. **RLS habilitado nas 18 tabelas públicas** encontradas no banco conectado. O problema está na precisão de algumas regras, não na ausência total de proteção.
5. Uso de `auth.uid()`, chaves estrangeiras, unicidade e `search_path` definido em funções privilegiadas.
6. Separação original do token de check-in em tabela própria — boa decisão que precisa voltar a ser a única fonte de verdade.
7. Código de convite gerado com `crypto.getRandomValues`, em vez de depender de `Math.random`.
8. Motor adaptativo puro, com aleatoriedade injetável, testes determinísticos e experimento reproduzível.
9. Documentação explicita limitações de dados sintéticos e não depende de um modelo opaco de IA.
10. Tema claro/escuro, navegação mobile, estados vazios, calendário e compartilhamento já oferecem boa base de produto.

## 4. Segurança e privacidade — achados prioritários

### SEG-01 — RPCs administrativas de lembretes executáveis por `anon` e `authenticated` — P0

**Evidência:** confirmado no banco conectado via `pg_proc.proacl` e `information_schema.routine_privileges`.

As funções `buscar_lembretes_pendentes()` e `marcar_lembrete_enviado(uuid,text)` possuem `EXECUTE` para `anon`, `authenticated` e `service_role`. Ambas são `SECURITY DEFINER`. A primeira consulta `auth.users` e retorna e-mail, usuário, nome/local/horário do evento e identificadores de lembretes elegíveis nas janelas de envio. Não exige `auth.uid()` nem papel de serviço dentro do corpo. A segunda pode registrar um lembrete como enviado sem validar o chamador.

**Impacto:** risco de exposição de dados dos lembretes elegíveis, inclusive de encontros privados, e de supressão de notificações. Não significa exposição irrestrita de toda a tabela de usuários; a consulta tem filtros de janela temporal. Nenhum dado pessoal foi consultado para testar esse caminho.

**Causa relevante:** `0007_lembretes.sql` revoga de `PUBLIC`, mas isso não revoga grants explícitos já existentes para `anon`/`authenticated`. A intenção documentada de “somente service_role” não corresponde ao estado atual.

**Correção:** nova migração revogando explicitamente dos papéis indevidos e concedendo apenas ao executor necessário; revisar default privileges e todas as funções privilegiadas. Adicionar defesa no corpo das funções quando apropriado. `encerrar_enquetes_expiradas` e `expirar_missoes_adaptativas` também têm execução pública ampla e devem ser restritas ao agendador; isso não implica que possam alterar qualquer estado arbitrariamente, mas amplia superfície e custo desnecessariamente.

**Aceite:** testes de catálogo e de API comprovam negação para anônimo e usuário comum; job autorizado continua funcionando. Não chamar essas RPCs com dados reais como teste de segurança.

### SEG-02 — Entrada em grupo privado não depende de convite no banco; banimento pode ser contornado — P0

**Evidência:** `0001_init.sql:168–184`, `entrar-grupo-form.tsx`; políticas atuais confirmadas no banco.

A policy de INSERT em `grupo_membros` aceita o próprio usuário com `status='ativo'` e `is_admin=false`, sem exigir código nem grupo público. O formulário consulta o código primeiro, mas essa etapa não é uma condição do INSERT no banco.

Além disso, o próprio usuário pode apagar seu vínculo mesmo quando banido. Apagado o registro que preservava o bloqueio, a política de INSERT permite uma nova associação ativa.

**Impacto:** quebra da fronteira de grupos privados e da efetividade do banimento. Não é necessário tornar-se administrador para ler o conteúdo reservado a membros. A leitura ampla de `grupo_membros` facilita descobrir IDs de grupos.

**Correção:** entrada privada por RPC transacional que recebe/valida o convite; entrada pública pela RPC específica; remover INSERT direto genérico. Preservar banimentos em estrutura que o usuário não possa apagar; separar “sair” de “apagar registro de bloqueio”. Convites com expiração, revogação e limitação de tentativas podem vir em seguida.

**Aceite:** conhecer somente o UUID não permite entrar; usuário banido não volta por código, entrada pública ou remoção do próprio vínculo; não membro não lê conteúdo privado.

### SEG-03 — XSS persistente em popups do Leaflet — P0

**Evidência:** `mapa-descoberta.tsx` usa `.bindPopup(ponto.nome)`; `mapa.tsx`, em `MapaModal`, usa `.bindPopup(titulo)`. São nomes de eventos controláveis por usuários. A versão instalada do Leaflet insere conteúdo string em `innerHTML` (`node_modules/leaflet/src/layer/DivOverlay.js:279–280`).

**Impacto:** ao abrir o popup, um nome contendo HTML ativo pode executar código na origem do app. React escapa textos no JSX, mas essa proteção não se aplica ao HTML inserido pela biblioteca. Como a sessão está no localStorage, o impacto potencial inclui acesso à sessão/dados e ações em nome da vítima.

**Correção:** criar um elemento DOM e atribuir o nome via `textContent`, passando o elemento ao Leaflet. Se HTML fosse um requisito real, usar sanitização com allowlist; não é necessário para um título simples. CSP é defesa adicional, não substituta.

**Aceite:** um título de teste com marcação aparece como texto literal nos dois mapas, sem criar elementos ativos. Validar em navegador isolado/staging. Não foi executado payload malicioso contra o app conectado.

### SEG-04 — Listas de membros e presenças são globalmente legíveis para usuários autenticados — P1

**Evidência:** SELECT de `grupo_membros` e `presencas` com `USING (true)` em `0001_init.sql`; confirmado no banco.

Qualquer conta autenticada pode consultar vínculos de grupos, status ativo/banido, privilégio administrativo e respostas a eventos de terceiros, mesmo sem participar desses grupos. Não é o mesmo que liberar todos os nomes e perfis: `profiles` tem política própria mais restrita. Ainda assim, IDs e relacionamentos já são dados sensíveis de participação.

**Correção:** visibilidade contextual por grupo ativo e, quando necessário, acesso ao próprio registro. Para descoberta, fornecer contagens agregadas ou projeções públicas mínimas. A frase da interface “membros continuam privados” não corresponde à policy atual.

**Aceite:** matriz com dois grupos privados independentes, membro, não membro, banido e administrador. Cada papel vê somente as linhas autorizadas.

### SEG-05 — UPDATE de linha não protege colunas estruturais — P1

**Evidência:** políticas de UPDATE de `eventos`, `enquetes`, `presencas`, `evento_itens` e `missoes_adaptativas`.

Diversas policies validam autoria/posse da linha, mas não impedem alteração de campos estruturais. Exemplos:

- Criador de um evento continua satisfazendo `criador_id=auth.uid()` se tentar mudar `grupo_id`; falta validar associação ao grupo de destino e imutabilidade do vínculo.
- UPDATE da própria presença não refaz as validações do INSERT para `evento_id`, associação ao grupo ou horário.
- UPDATE de item valida responsável, mas não garante que `evento_id` e autoria da sugestão permaneçam imutáveis.
- Criadores removidos/banidos ainda satisfazem regras baseadas apenas em autoria em alguns fluxos.

**Impacto:** integridade entre grupos, adulteração de histórico e possíveis efeitos cruzados. O alcance exato de cada mutação deve ser testado com grants reais em staging; não se deve assumir que RLS de SELECT substitui invariantes de UPDATE.

**Correção:** grants por coluna, triggers de imutabilidade ou RPCs de ação com campos permitidos. Reavaliar membership ativo em ações de ex-membros conforme a regra desejada.

### SEG-06 — Votos não garantem correspondência entre enquete e opção — P1

**Evidência:** `0004_enquetes_itens.sql:105–112`; expressão expandida no banco mostra `o.enquete_id = o.enquete_id`, não comparação com a linha externa.

A referência não qualificada `enquete_id` resolve para a tabela interna e torna essa parte da condição tautológica. No UPDATE, o `WITH CHECK` valida somente o usuário, não a associação opção/enquete nem a abertura da enquete de destino. As FKs independentes não garantem que o par pertença à mesma enquete.

**Correção:** FK composta para `(opcao_id, enquete_id)` contra chave correspondente em `enquete_opcoes`; qualificar referências; validar membership, enquete aberta e `encerra_em` tanto no INSERT quanto no UPDATE. Não depender do job de dez em dez minutos para bloquear votos após o prazo.

**Aceite:** tentar associar opção de outra enquete deve falhar no banco em inserção e troca de voto; prazo vencido deve ser efetivo imediatamente.

### SEG-07 — Limites de upload existem só no navegador — P2

**Evidência:** `foto-upload.tsx` limita a 5 MB e `image/*`; bucket `avatars` público, com `file_size_limit=null` e `allowed_mime_types=null` no projeto conectado.

A validação do navegador pode ser ignorada por chamadas diretas. Aplicam-se os limites globais da plataforma, mas não o contrato específico de avatar do app.

**Correção:** configurar limite e MIME no bucket, preferindo JPEG/PNG/WebP; redimensionar/reencodar e remover metadados quando possível; limpar uploads órfãos se a atualização do perfil falhar. Avaliar se avatar público é uma decisão explícita de privacidade. URL arbitrária de foto no perfil também merece validação de origem.

### SEG-08 — Endpoint de push controlável pelo cliente vira destino de `fetch` privilegiado — P2, risco a validar

**Evidência:** usuário pode cadastrar `push_subscriptions.endpoint`; a Edge Function envia requisições para esse valor sem validação de protocolo/destino.

**Impacto potencial:** requisições servidor-servidor indesejadas/SSRF e consumo de recursos. O acesso a redes internas depende das restrições do runtime e não foi testado. Não há envio da chave de serviço no fetch para esse endpoint, portanto não confundir esse risco com vazamento direto desse segredo.

**Correção:** validação HTTPS, bloqueio de destinos privados/locais e redirects inseguros, timeouts e política de provedores compatíveis, idealmente dentro de biblioteca de Web Push madura.

## 5. Gamificação — integridade, validade e experiência

### GAM-01 — Recontar no banco não basta se baseline e recompensa vêm do cliente — P1

**Evidência:** `0010_gamificacao_adaptativa.sql`, policies de INSERT/UPDATE e `concluir_missao`; `missao-adaptativa.tsx`.

O navegador fornece `baseline`, `meta`, `recompensa`, dificuldade e prazo. A policy valida usuário, membership e status, mas não reconstrói esses valores no servidor. O CHECK de baseline exige apenas as chaves; não garante contagens verdadeiras, não negativas ou formato numérico seguro. UPDATE permite alterar outros campos além de aceitar/recusar.

**Impacto:** um membro pode propor uma missão com baseline artificial, meta baixa e recompensa máxima dentro dos CHECKs; a RPC compara contadores reais contra uma referência manipulável. Também não há unicidade por semana: há somente uma missão ativa por vez, permitindo sucessões de missões no mesmo período.

**Correção:** gerar missão em RPC/servidor com catálogo versionado; calcular baseline e prazo no banco; tornar parâmetros imutáveis; aceitar e recusar por ações restritas. Definir explicitamente limite semanal, tentativas/trocas e disponibilidade de desafios.

**Aceite:** adulterar recompensa, baseline, prazo ou grupo é rejeitado; ações antigas não satisfazem uma missão nova; limite de cadência é garantido pelo banco.

### GAM-02 — Concorrência e expiração não são plenamente idempotentes — P1

`concluir_missao` lê sem `FOR UPDATE` e depois atualiza somente por ID. Duas requisições concorrentes podem observar status aceito e inserir dois eventos de conclusão. Isso não duplica automaticamente a recompensa no ranking atual, que soma linhas de missões, mas corrompe telemetria e inviabiliza um futuro ledger ingênuo.

O índice único de missão ativa não considera prazo: uma missão vencida, ainda não marcada pelo job diário, bloqueia a próxima. O frontend ignora missões vencidas, tenta criar outra, ignora erro `23505` e pode ficar em “Preparando um desafio”.

**Correção:** transições atômicas condicionadas, locks quando necessários, unicidade de eventos relevantes; expirar/substituir no mesmo fluxo transacional da oferta. Não esperar apenas o cron.

### GAM-03 — Histórico parcial e contadores incompatíveis — P1

- Grupo carrega **as primeiras 150 mensagens**, mas a RPC conta todas as mensagens. Isso pode fazer uma missão parecer incompleta ou começar com baseline inferior ao total real.
- Consulta de missões limita a 60 linhas **do grupo**, misturando missões próprias e concluídas de outros membros. A missão ativa pessoal e o histórico pessoal podem ficar fora dessa janela.
- Ranking soma bônus somente das missões carregadas; bônus mais antigos podem desaparecer à medida que o grupo cresce.
- Presença e chat atualizam estado dentro de componentes filhos, mas não atualizam automaticamente os sinais e ranking do pai.
- Perfil usa fórmula distinta: inclui pontos por grupos e não inclui bônus de antecedência/missões da mesma forma. É preciso definir se são métricas diferentes ou unificar a fonte.
- `calcularPontuacao` recria registros para autores de eventos/mensagens ausentes da lista de membros ativos; portanto filtrar membros antes do cálculo não garante excluir banidos/ex-membros do ranking.

**Correção:** contadores canônicos agregados no banco; consulta separada da missão ativa, histórico pessoal paginado e totais de bônus; invalidar estado após ações. Definir política de ranking para ex-membros.

### GAM-04 — O motor precisa considerar a possibilidade real de concluir a missão — P2

O catálogo não filtra mural restrito para não administradores nem disponibilidade de eventos confirmáveis antes do prazo. Pode oferecer “envie mensagens” a quem não pode escrever, ou “confirme eventos” em grupo sem oportunidades suficientes.

A interface promete “engajamento recente”, mas boa parte dos sinais é cumulativa. Tempo de membership melhora o índice mesmo sem atividade recente; a entrada de novos eventos no denominador pode reduzir o índice sem mudança de comportamento. Isso não é necessariamente errado, mas deve ser uma decisão explícita e explicável.

**Melhorias:** filtro de elegibilidade, janela móvel de atividade, desconto temporal e opção “pausar missões”. Não criar missão só por abrir a página se o usuário optou por não participar.

### GAM-05 — Evidência acadêmica promissora, não prova de retenção real

A simulação foi reproduzida sem alterar os resultados versionados:

| Política | Aceite | Conclusão | Pontos/usuário | Arrependimento |
|---|---:|---:|---:|---:|
| Fixa | 0,572 | 0,341 | 27,3 | 9,47 |
| Aleatória | 0,579 | 0,349 | 37,2 | 8,56 |
| Adaptativa | 0,586 | 0,355 | 42,4 | 8,06 |

A conclusão cresce **1,4 ponto percentual** contra a fixa, cerca de 4,1% relativamente. Pontos ganhos não são, sozinhos, melhor participação: as políticas oferecem recompensas diferentes. A adequação de dificuldade adaptativa ficou abaixo da aleatória; não há base para afirmar superioridade em todas as dimensões.

Para fortalecer artigo/produto: intervalos de confiança por semente/usuário, comparações pareadas, sensibilidade a parâmetros, baseline de maior recompensa esperada sem adaptação, ablações de perfil/dificuldade/ε e estudo real consentido. Avaliação off-policy precisará registrar propensão de escolha, conjunto elegível, versão da política e contexto; os logs atuais não guardam tudo isso. Consertar primeiro os eventos adulteráveis e duplicáveis.

## 6. Datas, agenda e funcionamento dos eventos

### FUN-01 — Não há uma única interpretação de horário — P1

**Evidências:** banco em UTC; `validar_data_evento` compara `data_evento`/`hora_evento` com `current_date`/`localtime`; formulário interpreta horário fixo `-03:00`; ranking usa fuso do dispositivo; lembretes fazem conversão implícita para timestamptz; agenda usa `toISOString()`.

**Exemplo:** às 18h de São Paulo, banco UTC está às 21h. Um evento para 19h local é futuro na interface, mas a trigger pode rejeitar porque compara 19h com 21h. Lembretes podem ficar deslocados em três horas pela conversão implícita. O ICS não declara TZID nem UTC.

**Erro reproduzido:** com relógio em `2026-11-29T01:00:00-03:00`, `hojeISO()` devolveu `2026-11-28`. A função ajusta offset e depois usa getters locais, aplicando o deslocamento duas vezes.

**Outro erro reproduzido:** `formatarData('26/11/112026')` devolveu dia 25. Há uma correção hardcoded que transforma qualquer texto contendo `112026` em 25/11/2026. Isso mascara dados inválidos.

**Correção:** `inicio_em timestamptz` como instante canônico e timezone IANA explícito do evento, ou contrato único e bem testado de interpretação de data/hora local. Centralizar parsing/formatação, rejeitar entrada inválida e remover hardcodes. Testar madrugada, virada de dia/mês/ano e dispositivos em outros fusos.

### FUN-02 — Trocar aba da agenda pode preservar eventos da aba anterior — P1

**Evidência:** `CronogramaView` troca a prop `eventos`, mas `ListaEventos` usa `useState(eventos)` sem sincronização nem key nessa tela.

Ao trocar próximos/histórico, a instância pode conservar os itens antigos e apenas mudar o modo de apresentação. Eventos futuros podem aparecer como realizados ou o histórico conservar a lista anterior. É um problema de estado identificado no código, ainda sem execução E2E.

**Correção:** fonte única de estado no pai e callbacks de mutação, ou reset deliberado por identidade de conjunto. Preferir não copiar props para estado sem um contrato de sincronização.

### FUN-03 — Eventos passados são definidos pelo dia, não pelo horário — P1

Grupo, dashboard e agenda incluem eventos cujo horário já passou no mesmo dia. A edição bloqueia por data em parte da UI; o banco só dispara a trigger em INSERT/UPDATE dos campos de data/hora. Um UPDATE direto de outros campos de evento antigo não passa por esse bloqueio.

**Correção:** definir estados agendado/em andamento/encerrado/cancelado, preferencialmente com início e fim. Aplicar regra temporal no banco. Cancelamento deve preservar histórico e comunicar participantes, em vez de depender sempre de exclusão em cascata.

### FUN-04 — Criador do evento não encontra as ações de edição/exclusão — P2

A página de edição e o banco permitem criador ou admin. `ListaEventos` mostra os botões apenas quando `podeGerenciar` é verdadeiro, embora já calcule `organizador = podeGerenciar || evento.criador_id===usuarioId` para check-in. O criador não admin pode criar um evento, mas não encontrar o caminho para gerenciá-lo.

**Aceite:** membro autor encontra ações sobre o próprio evento; membro não autor não encontra e tampouco consegue executar; administrador tem ações apropriadas em todas as telas.

## 7. Check-in e pagamento

### CHK-01 — Duas fontes de token incompatíveis — P1

`checkin-evento.tsx:42–64` busca `eventos.codigo_presenca` e, em paralelo, `obter_token_checkin`. O QR pode usar o campo de eventos, mas `registrar_checkin` valida exclusivamente `evento_checkin_tokens.token`. Não foi encontrada na função de registro sincronização entre essas fontes. A resolução paralela também pode sobrescrever um token válido por null ou por valor diferente.

Expor `codigo_presenca` na linha de eventos ainda contraria o isolamento original do segredo, porque membros podem ler a linha do evento. Não foi verificado se os valores estão preenchidos; nenhum token foi consultado.

**Correção:** uma única fonte de token, acessível ao organizador via RPC, sem cópia em coluna legível por participantes. Explicitar janela de validade, rotação e atualização da lista de check-ins. A RPC atual valida membership/token, mas não restringe horário; um QR compartilhado permite check-in remoto/antecipado. Isso só é aceitável se for a regra do produto.

### CHK-02 — Fluxo PIX apresentado não implementa cobrança PIX — P1

`rotacionarPagamento` gera `pix-${eventoId}-${Math.random()...}`. Esse texto não é payload BR Code/EMV nem cobrança emitida por um PSP. O componente o transforma em QR e escreve “Escaneie para pagar”. Também não há valor, recebedor validado, transação, expiração ou webhook nesse fluxo. Participantes não organizadores retornam antes da seção de pagamento.

**Correção imediata:** ocultar/remover o fluxo simulado de pagamento da experiência real. Se houver necessidade de cobrança, implementar integração própria com PSP, segredo no servidor, webhook autenticado/idempotente e estado financeiro auditável. Não marcar pagamento como liquidado por leitura do QR ou confirmação do cliente.

### CHK-03 — Compatibilidade e atualização em tempo real — P2

A câmera depende de `BarcodeDetector`, sem fallback por biblioteca; existe entrada manual, mas copiar um payload UUID longo é pouco amigável. A lista de check-ins carrega na montagem e não assina atualizações; organizador pode precisar recarregar.

**Melhorias:** fallback compatível de leitura, deep link de check-in que preserve destino no login, feedback acessível e atualização realtime ou refetch controlado. Cobrir câmera negada, dispositivo sem API e cliques concorrentes; a RPC faz SELECT e INSERT separados, então duplicidade simultânea deve retornar resultado idempotente em vez de erro de unicidade.

## 8. Lembretes e operação assíncrona

### NOT-01 — Assinatura VAPID está em formato inadequado — P1

**Evidência:** implementação local e publicada de `jwtVapid` convertem a assinatura Web Crypto para DER antes de incorporá-la ao JWT. ES256 em JWS usa assinatura P1363 de 64 bytes, não DER. Teste local de Web Crypto confirmou retorno de 64 bytes.

**Impacto:** provedores compatíveis podem rejeitar a autenticação do envio. Não foi feito teste de entrega em dispositivos, portanto não afirmo taxa observada de falha.

**Correção:** preferir biblioteca Web Push mantida, com assinatura e criptografia do payload corretas, testes de integração e tratamento dos erros do provedor.

### NOT-02 — Janela de 1h é menor do que o intervalo do cron — P1

Job ativo roda `0 * * * *`. Consulta de 1h seleciona eventos entre +30 e +70 minutos: janela de 40 minutos para execução a cada 60. Há horários que não entram em nenhuma execução — por exemplo, evento às 14h20 não é selecionado às 13h (+80 min) nem às 14h (+20 min), desconsiderando aqui o problema adicional de fuso.

**Correção:** execução mais frequente e seleção por lembrete vencido ainda não processado, com tolerância definida e idempotência; não usar apenas uma faixa futura que pode ser pulada.

### NOT-03 — Conteúdo genérico, corrida e pouca evidência de entrega — P2

- Função envia push sem payload; `p256dh`/`auth` são consultados mas não utilizados. O Service Worker mostra texto genérico e abre dashboard, sem contexto do evento.
- A mesma tag `bora-lembrete` pode substituir notificações de encontros distintos.
- Duas execuções podem consultar o mesmo pendente e enviar antes de marcar. Falha ao marcar também não é conferida.
- Processamento sequencial e sem timeout aumenta risco com muitos destinatários.
- Preferência de lembrete pode permanecer após saída/banimento; a consulta não revalida membership ativo nem se a pessoa mudou a resposta para “não vou”. A regra desejada precisa ser definida.
- Reutilizar a mesma inscrição de push por contas diferentes no dispositivo pode conflitar com RLS de ownership. Logout não equivale a desinscrever o dispositivo.

**Correção:** outbox com claim/lock, tentativas, backoff, chave idempotente por evento/usuário/canal/janela e, se necessário, dispositivo. Validar contexto de privacidade no envio; payload criptografado com deep link; métricas por provedor.

**Operação observada:** três jobs ativos: lembretes por hora, enquetes a cada dez minutos e missões às 03h. O histórico consultado dos últimos sete dias retornou execuções `succeeded` para dois IDs de jobs (113 e 679). Não foi encontrado nesse resultado histórico do terceiro; isso não comprova falha, pois ele pode ser recente. Sucesso do job SQL/HTTP agendado **não comprova entrega de notificação ou e-mail**.

## 9. Arquitetura, dados e desempenho

### ARQ-01 — Schema aplicado não é reproduzível somente pelas migrações do repositório — P1

Banco conectado contém `eventos.formas_pagamento`, `codigo_pagamento` e `codigo_presenca`; essas colunas são usadas pelo código atual, mas não aparecem nas dez migrações versionadas. Histórico remoto tem onze entradas, sendo a última sem nome.

**Impacto:** build passa porque tipos são manuais e consultas não verificam schema, mas um banco criado apenas pelo repositório falha em criação/edição de eventos e na leitura desses campos. Não é correto dizer que as colunas faltam no banco atual: elas existem nele; faltam na reprodução versionada.

**Correção:** reconciliar histórico remoto/local sem reaplicar cegamente as migrações; versionar mudanças legítimas, retirar campos que forem descartados e gerar tipos do banco. Validar instalação em banco vazio isolado. Não editar migrações antigas já aplicadas como única forma de correção.

### ARQ-02 — Cliente Supabase recriado repetidamente e sessão sem observador central — P2

`src/lib/supabase/client.ts` chama `createClient` do SDK puro em cada uso, sem singleton. Isso multiplica instâncias de Auth e gerenciamento de canais. `AuthProvider` consulta usuário/perfil uma vez, sem `onAuthStateChange`; erro transitório ao ler perfil é tratado como ausência e causa logout. Callback ignora erros de troca/verificação e redireciona mesmo assim.

Há ainda `src/lib/supabase/proxy.ts` com lógica SSR/cookies sem entrypoint `src/proxy.ts`. No modelo atual com localStorage ela está desconectada e não protege rotas no servidor. Isso **não é por si só uma falha de autorização de dados**, desde que RLS esteja correta.

**Correção:** singleton browser, contrato único de autenticação SPA ou SSR, tratamento explícito de sessão expirada e falhas transitórias. Assinar eventos de Auth e limpar dados/cache no logout. Callback deve explicar link inválido/expirado. Se optar por SSR, migrar o armazenamento de sessão deliberadamente; não ativar o proxy antigo às cegas.

### ARQ-03 — Consultas crescem com quantidade de eventos/grupos — P2

Dashboard faz contagem individual por grupo. Cada card de evento monta componentes que consultam itens, check-ins e lembretes mesmo quando seções estão recolhidas. Agenda e página de grupo carregam grandes conjuntos sem paginação explícita. O limite da API pode truncar silenciosamente contadores e ranking.

Explorar baixa os primeiros 100 eventos ordenados por data e só depois calcula distância no navegador. Um evento próximo pode ficar fora dos primeiros 100 e nunca aparecer. Não é busca geográfica completa.

**Correção:** resumo agregado por grupo/evento, consultas sob demanda, paginação por cursor, projeções de campos mínimas e cache com invalidação. Para descoberta em escala, busca geográfica no banco com bounding box/índice espacial e paginação. Medir planos e latência antes de criar índices indiscriminadamente.

### ARQ-04 — Mapas têm corrida de inicialização — P2

Em `MapaDescoberta`, import dinâmico inicializa refs de mapa/camada, mas o efeito de marcadores depende apenas de `pontos`. O efeito pode rodar antes do import concluir e não rodar novamente quando o mapa ficar pronto. Resultado possível: mapa inicial sem marcadores até uma alteração de props.

**Correção:** estado explícito de prontidão ou sincronização dos pontos dentro da inicialização; testar primeira renderização sem interações. Conferir também assets de marker da distribuição Leaflet e pontos em latitude/longitude zero, pois há condições por truthiness em `MapaPicker`.

### ARQ-05 — Fontes/CSS externos e geocodificação — P2

Leaflet CSS vem de CDN globalmente, e fontes de Google Fonts por `@import`. Isso adiciona dependências de terceiros, bloqueios e implicações de privacidade. Autocomplete chama diretamente o endpoint público Nominatim com debounce de 450 ms. Não há limitação global por aplicação nem cache compartilhado; o cabeçalho `User-Agent` definido no browser não é garantia confiável de identificação em todos os navegadores.

**Correção:** CSS local da dependência, fontes locais quando possível, política de terceiros documentada. Verificar termos atuais do provedor de geocodificação e escolher serviço que permita o padrão de autocomplete; cache/rate limit e fallback manual. Cancelar requisições é positivo, mas não elimina requisições já recebidas pelo serviço. Não foi feito teste de disponibilidade ou consulta aos termos atuais durante esta análise.

## 10. UX, acessibilidade e proposta de produto

### Priorizar o fluxo central

A promessa principal deve ser algo como: **“Tire os encontros do grupo de mensagens e transforme em presença real.”** O fluxo prioritário é:

**receber convite → entrar/criar conta → acessar grupo → entender próximo encontro → confirmar → receber lembrete → comparecer.**

Hoje o app já tem muitas funções, mas detalhes de continuidade ainda precisam atenção:

- `AuthProvider` manda para `/login` sem preservar destino. Um convite ou check-in aberto sem sessão perde continuidade.
- Grupo reúne agenda, enquete, chat, ranking, missão e membros; em mobile pode haver muita competição por atenção. Priorizar próximo encontro e confirmação, deixando recursos secundários progressivos.
- Botão “Próximos” no dashboard mostra `dados.eventos.length`, mas a consulta limita a cinco. Esse número não é o total real quando há mais eventos. Corrigir contagem ou rotular “em destaque”.
- Estados vazios devem diferenciar ausência real, filtro sem resultados, acesso negado e falha de rede. Diversas leituras ignoram `error` e convertem falha em lista vazia.
- `window.confirm` funciona, mas diálogos próprios acessíveis ajudam a explicar exclusões irreversíveis e evitar cliques acidentais.
- Explicitar o que “público” revela. Grupo público de entrada livre permite que qualquer conta entre e, então, veja conteúdo de membro; isso precisa ser compreensível, mesmo após corrigir RLS.
- Oferecer cancelar evento com aviso, copiar evento e transformar opção vencedora de enquete em evento. São evoluções mais alinhadas ao problema central do que adicionar várias áreas novas.

### Acessibilidade identificada no código

Há bons fundamentos: `html lang=pt-BR`, labels em vários formulários, botões com nomes acessíveis em partes da UI e `role=alert` em erros reutilizados.

Melhorias:

1. Modal de mapa: `role=dialog`, nome, `aria-modal`, foco inicial, trap de foco, Escape e restauração do foco.
2. Menu de perfil: estado expandido, relação com painel e fechamento por teclado.
3. Navegação: `aria-current=page`; abas com semântica e comportamento de teclado consistente.
4. Inputs de chat/itens: labels explícitos, não apenas placeholder.
5. Progresso de missão com semântica de progressbar e anúncios de atualização/sucesso.
6. Respeitar `prefers-reduced-motion`; revisar scroll automático do chat para não deslocar a página desnecessariamente.
7. Testar contraste, zoom de 200%, leitor de tela e alvos de toque em dispositivo real. Não foram medidas conformidade WCAG nem razões de contraste nesta etapa.

## 11. Engenharia, testes e operação

### Resultado das verificações

| Verificação | Resultado | O que significa |
|---|---|---|
| `npm ci --ignore-scripts` | Passou; auditoria de instalação: 0 vulnerabilidades reportadas | Não substitui revisão de lógica ou monitoramento futuro |
| `npm run lint` | 0 erros, 1 warning | Dependência `tokenPresenca` ausente em effect de `checkin-evento.tsx:71` |
| `npx tsc --noEmit` | Passou | Tipos locais válidos; não garante compatibilidade com schema remoto |
| `npm run build` | Passou | Bundle e geração das rotas sem erro de compilação |
| `npm run gamificacao:testar` | 5 blocos passaram | Cobertura concentrada no motor, não no app inteiro |
| `npm run gamificacao:avaliar` | Passou, reproduziu resultados versionados | Evidência sintética, não experimento de campo |
| Data local controlada | Falha reproduzida | `hojeISO` devolveu dia anterior às 01h em São Paulo |
| Inspeção RLS/grants | Problemas confirmados | RLS presente não garante isolamento correto |

### Lacunas

- Não encontrei pipeline `.github/workflows` nem suíte E2E/integrada de autorização no repositório.
- `tsconfig.json` exclui `supabase/functions`: build/tsc do Next não validam a função Deno.
- Tipos do banco são manuais; casts frequentes `as unknown as` ocultam contratos não verificados.
- Não há camada padronizada de erros, retry, telemetria e rastreamento por operação identificável.
- Não encontrei fluxos de exclusão de conta/exportação de dados nem documentos de privacidade/termos nas rotas versionadas. Isso é lacuna de produto/LGPD, não parecer jurídico definitivo.
- Excluir conta pode disparar cascatas de grupos/eventos pelo schema atual; desenhar transferência de titularidade e retenção/anomização antes de expor a ação.
- A proteção do último administrador está, quando presente, na experiência de UI, não em uma invariável explícita do banco. Testar saída/rebaixamento/banimento/removal concorrentes de administradores e distinguir dono de admin.
- README descreve `@supabase/ssr`/`createBrowserClient`, mas implementação usa SDK puro/localStorage. Variável `NEXT_PUBLIC_SITE_URL` documentada não é a fonte utilizada em recuperação. Sincronizar documentação e implementação.

### Estratégia de testes recomendada

**Unidade:** datas/fusos, calendário, distância, parsing de check-in, pontuação, elegibilidade de missão e transições.

**Banco/RLS em ambiente descartável:** anônimo, membro de A, membro de B, admin, banido e ex-membro; cobrir SELECT/INSERT/UPDATE/DELETE/RPC, alterações de FKs, colunas protegidas, banimento persistente e grants. Usar papéis reais; testes executados apenas como `postgres` podem esconder falhas.

**Integração:** cadastro/login/recuperação com links inválidos, criação de grupo e convite, evento, voto, reivindicação de item, check-in concorrente, missão adulterada e conclusão duplicada.

**E2E:** convite deslogado até confirmação de presença; edição do próprio evento; alternância agenda/histórico; mapa na primeira carga; desconexão/reconexão; QR em navegadores com e sem detector.

**Operação:** lembrete com relógio fixo e fuso; provedor rejeitando assinatura; retry; concorrência; token expirado; deploy em banco vazio; restauração de backup em ambiente isolado.

## 12. Plano de melhoria por entregas

Estimativas abaixo são relativas, não compromissos de prazo: P = pequena, M = média, G = grande. Dependem da disponibilidade de staging e das decisões de produto.

| Ordem | Entrega | Prioridade | Porte | Critério de sucesso |
|---:|---|---|---|---|
| 1 | Restringir RPCs administrativas e revisar grants | P0 | P/M | Anônimo e usuário comum sem execução; cron continua autorizado |
| 2 | Convites/entrada/saída/banimento transacionais | P0 | M | Nenhuma entrada privada só com UUID; banimento não apagável pelo alvo |
| 3 | Remover HTML ativo dos popups | P0 | P | Título tratado como texto em todos os mapas |
| 4 | Restringir visibilidade de vínculos e presenças | P1 | M | Matriz de isolamento entre grupos passa |
| 5 | Reconciliar schema e gerar tipos | P1 | M | Projeto funciona em banco vazio e valida schema no CI |
| 6 | Proteger FKs, votos e invariantes de UPDATE | P1 | M | Ações inválidas rejeitadas pelo banco, não só pela UI |
| 7 | Gerar/aceitar/concluir missões no banco | P1 | M/G | Parâmetros não manipuláveis e transições idempotentes |
| 8 | Unificar modelo temporal e corrigir agenda | P1 | M/G | Fusos, madrugada, aba e eventos encerrados testados |
| 9 | Unificar check-in e ocultar PIX simulado | P1 | M | QR emitido é o mesmo validado; nenhuma promessa de cobrança falsa |
| 10 | Corrigir Web Push e processamento de lembretes | P1 | M/G | Entrega medida, janela sem lacunas e retries controlados |
| 11 | Contadores/estado/cache e paginação | P2 | M | Dados consistentes após ações e histórico crescente |
| 12 | Acessibilidade, continuidade de convite e estados de erro | P2 | M | Jornada principal completa por teclado e mobile |
| 13 | Observabilidade, privacidade e métricas de produto | P2 | M | Erros e funil acompanhados sem coleta excessiva |

### Sequência sugerida de ciclos

- **Ciclo A — contenção e isolamento:** itens 1–4, testes de regressão e revisão de permissões.
- **Ciclo B — integridade e previsibilidade:** itens 5–9, priorizando compatibilidade de schema e tempo.
- **Ciclo C — lembretes e estabilidade:** item 10, sessão, erros e CI.
- **Ciclo D — experiência e crescimento:** itens 11–13 e validação com usuários reais.

## 13. Como medir se o app melhorou

Não foram coletados analytics nesta análise, portanto os indicadores abaixo são propostas, não resultados observados.

**Métrica principal sugerida:** encontros efetivamente realizados com participação, sem incentivar check-ins artificiais. Ex.: eventos com ao menos duas pessoas distintas com check-in válido, acompanhados de retenção dos grupos.

**Funil:** convite aberto → cadastro/login concluído → grupo acessado → primeira presença confirmada → comparecimento → retorno na semana seguinte.

**Qualidade:** sucesso por ação, erros por rota/RPC, latência p50/p95, entrega de lembretes, abandono por etapa, inconsistências de calendário e tickets de privacidade.

**Gamificação:** taxa de elegibilidade, aceite, conclusão, troca e expiração; atividade útil incremental; check-in/comparecimento e retenção por coorte. Usar pontos apenas como métrica secundária. Não confundir aumento de mensagens repetitivas com valor entregue.

**Privacidade por padrão:** não registrar conteúdo de mensagens, códigos de convite, tokens, endpoint completo de push ou localização precisa em analytics. Usar IDs pseudônimos, agregação, retenção curta e consentimento/base legal apropriada.

## 14. Conclusão

O BORA tem base suficiente para evoluir de forma incremental. O maior retorno imediato não virá de uma nova tela ou reescrita: virá de **permissões corretas, dados confiáveis e um fluxo de encontro que não surpreenda o usuário**.

A ordem recomendada é: **proteger → reconciliar contratos e dados → estabilizar → medir → ampliar**. Este relatório não altera o funcionamento do app nem aplica migrações. As correções devem entrar em entregas pequenas, revisáveis e testadas, com validação em staging antes de produção.
