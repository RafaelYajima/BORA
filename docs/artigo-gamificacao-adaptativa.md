> **Nota de versão — 29/11/2026:** este artigo e seus resultados descrevem o motor TypeScript de referência e o experimento sintético original. A entrega de segurança subsequente move a autoridade de oferta/baseline/recompensa para o banco, adiciona elegibilidade e cadência semanal e remove writes diretos. Consulte `implantacao-correcoes.md`. Os resultados sintéticos não constituem avaliação empírica da nova versão em produção.

# Gamificação adaptativa explicável em uma plataforma de encontros presenciais: o caso BORA 2.0

**Autoria:** equipe de desenvolvimento do BORA 2.0  
**Data de referência:** 18 de novembro de 2026  
**Área:** Engenharia de Software / Sistemas Adaptativos  
**Tipo:** artigo técnico de conclusão de curso (versão para apresentação)

---

## Resumo

Plataformas de organização de encontros presenciais costumam adotar gamificação estática: pontos e selos idênticos para todos os usuários, independentemente do histórico de participação. Esse modelo ignora que usuários iniciantes, participantes frequentes e organizadores possuem motivações diferentes. Este trabalho propõe e avalia um **motor de gamificação adaptativa explicável** integrado ao BORA 2.0. O motor infere um perfil de engajamento a partir de sinais já presentes no produto, gera missões semanais com dificuldade ajustada e escolhe entre elas com uma política ε-greedy cuja utilidade combina uma estimativa bayesiana de sucesso, recompensa e custo da missão. A conclusão é validada no banco de dados por uma rotina atômica, evitando fraudes do lado do cliente. Um experimento offline determinístico com 30 sementes, 200 usuários por semente e 10 semanas (60.000 observações por condição) comparou a política adaptativa com uma política fixa e uma aleatória. A política adaptativa obteve 0,586 de taxa de aceite, 0,355 de conclusão, 42,375 pontos por usuário e 8,065 de arrependimento médio, contra 27,283 pontos e 9,469 de arrependimento da política fixa. Os resultados indicam que personalizar o desafio aumenta o retorno percebido sem exigir modelos de aprendizado de máquina opacos ou serviços externos.

**Palavras-chave:** gamificação adaptativa; sistemas explicáveis; bandits contextuais; engenharia de software; engajamento de usuários.

---

## 1. Introdução

O BORA 2.0 é uma aplicação web para grupos que desejam agendar encontros, confirmar presença, conversar, votar em enquetes e organizar a participação com itens e check-in por QR Code. A versão anterior já continha pontos por eventos criados, presenças confirmadas e mensagens, além de selos estáticos e um ranking por grupo. Embora funcional, esse esquema trata todos os membros da mesma forma: quem está entrando no grupo recebe a mesma pontuação de quem já organizou dezenas de encontros.

A hipótese deste trabalho é que **missões curtas, ajustadas ao histórico e ao perfil de cada pessoa, produzem mais engajamento do que recompensas fixas**, desde que a escolha seja transparente e a conclusão seja verificável. O diferencial proposto não é apenas “mais pontos”, mas um mecanismo de personalização com decisões auditáveis: a interface informa por que aquela missão foi escolhida, o usuário pode recusá-la ou trocá-la, e o servidor valida se a meta foi realmente atingida.

Os objetivos específicos foram:

1. modelar sinais de engajamento a partir de dados já coletados pelo produto, sem introspectar conteúdo privado;
2. classificar usuários em perfis interpretáveis e gerar um catálogo finito de missões;
3. implementar uma política de escolha que equilibre exploração e exploração do conhecimento disponível;
4. avaliar a política offline frente a baselines fixo e aleatório;
5. integrar a solução ao BORA 2.0 com privacidade, explicabilidade e validação server-side.

---

## 2. Fundamentação teórica

A gamificação é o uso de elementos de jogos em contextos não recreativos para influenciar comportamento [Werbach e Hunter, 2012]. Para que ela não se torne apenas uma camada de recompensas extrínsecas, a Teoria da Autodeterminação destaca a importância de competência, autonomia e pertencimento [Deci e Ryan, 1985; Ryan e Deci, 2000]. Na proposta aqui apresentada:

- **competência** é estimulada por missões cuja dificuldade acompanha o desempenho recente;
- **autonomia** é preservada pela possibilidade de recusar ou trocar o desafio;
- **pertencimento** aparece quando missões de convivência (mensagens e presenças) são selecionadas conforme o contexto do grupo.

O conceito de *flow* [Csikszentmihalyi, 1990] também orienta o ajuste de dificuldade: desafios muito fáceis não geram progresso perceptível e desafios muito difíceis geram abandono. Do ponto de vista algorítmico, o problema se assemelha a um *multi-armed bandit* contextual, no qual cada tipo de missão é um braço e o objetivo é maximizar a recompensa acumulada [Sutton e Barto, 2018; Lattimore e Szepesvári, 2020]. Em vez de um modelo neural opaco, adota-se aqui uma política ε-greedy com suavização bayesiana, adequada a um produto que precisa explicar suas decisões aos usuários.

---

## 3. Metodologia

### 3.1 Arquitetura

A funcionalidade foi dividida em quatro camadas:

1. **Motor puro (`src/lib/gamificacao-adaptativa.ts`)** — funções sem React nem Supabase, responsáveis por calcular o índice de engajamento, classificar perfis, estimar probabilidades, escolher missões e calcular progresso. Por ser puro, o motor é diretamente testável e simulável.
2. **Persistência (`missoes_adaptativas`, `missao_eventos`)** — tabelas com Row Level Security no Supabase/Postgres. Cada pessoa lê suas próprias missões; o grupo lê apenas missões concluídas para compor o ranking. Eventos de exposição, aceite, recusa e conclusão ficam registrados para auditoria e avaliações futuras.
3. **Validação (`concluir_missao`)** — função PL/pgSQL `SECURITY DEFINER` que compara os contadores atuais com o *baseline* salvo no momento da oferta. O cliente não consegue marcar uma missão como concluída diretamente: a política de UPDATE permite apenas aceite e recusa.
4. **Interface (`MissaoAdaptativa`)** — cards no grupo com perfil, missão, progresso, recompensa, botões de aceite/troca e um painel “Por que essa missão?”, que expõe a justificativa e a lógica ε-greedy em linguagem simples.

### 3.2 Sinais e índice de engajamento

Para o usuário *u* no grupo *g*, consideram-se contagens já disponíveis no produto:

- `eventos_criados`;
- `presencas_confirmadas`;
- `presencas_antecipadas` (confirmação com pelo menos 24 horas de antecedência);
- `mensagens`;
- `tempo_de_grupo` em dias;
- `total_eventos_grupo`;
- `is_admin`.

O índice de engajamento é:

\[
E(u) = 0{,}25\,P + 0{,}20\,C + 0{,}20\,A + 0{,}15\,M + 0{,}20\,T
\]

em que:

- \(P = \min(1, presenças/total\ de\ eventos)\);
- \(C = \min(1, eventos\ criados/max(1,total\ de\ eventos))\);
- \(A = antecipadas/max(1,confirmadas)\);
- \(M = \min(1, mensagens/10)\);
- \(T = \min(1, dias\ no\ grupo/60)\).

Todos os termos são limitados ao intervalo [0, 1]. Não há leitura de conteúdo das mensagens nem localização em tempo real: apenas contagens agregadas.

### 3.3 Perfis

As regras de classificação são explícitas:

| Perfil | Critério principal |
| --- | --- |
| Iniciante | sem eventos criados, sem mensagens e menos de 2 presenças |
| Participante constante | 2 ou mais presenças ou índice ≥ 0,45 |
| Organizador | admin do grupo, 1 evento criado ou 6 mensagens |
| Embaixador | 3 eventos criados com índice ≥ 0,60 |

A ordem das regras importa: perfis mais avançados prevalecem. Cada perfil tem uma faixa de dificuldade permitida: iniciante 1, participante 1–2, organizador 1–3 e embaixador 2–3.

### 3.4 Catálogo de missões

O catálogo contém oito missões distribuídas em três níveis. Cada missão possui tipo, métrica, meta, dificuldade e recompensa:

| Tipo | Nível 1 | Nível 2 | Nível 3 |
| --- | --- | --- | --- |
| Confirmar presença | 1 presença / 8 pts | — | 3 presenças / 32 pts |
| Confirmar com antecedência | 1 / 10 pts | 2 / 20 pts | — |
| Criar evento | — | 1 / 24 pts | 2 / 45 pts |
| Enviar mensagem | 2 / 10 pts | 4 / 20 pts | — |

O *baseline* da missão é salvo no momento da oferta. Assim, se o usuário já tinha três mensagens antes de receber uma missão de duas mensagens, ele precisa chegar a cinco — e não apenas escrever duas em outro contexto.

### 3.5 Escolha adaptativa

Para cada tipo de missão, a probabilidade de sucesso é estimada com um prior Beta(1, 1):

\[
\hat{p}(tipo) = \frac{sucessos + 1}{tentativas + 2}
\]

A dificuldade-alvo é derivada das cinco missões mais recentes das últimas seis semanas: taxa de conclusão ≥ 0,8 aumenta um nível; taxa ≤ 0,2 diminui um nível; valores intermediários mantêm o nível 2, sempre limitado à faixa do perfil.

A utilidade de uma candidata é:

\[
U = \hat{p}(tipo) \times \frac{recompensa}{10 \times dificuldade} \times a
\]

em que \(a = 1{,}15\) quando a dificuldade coincide com a dificuldade-alvo e \(a = 1\) caso contrário. A política escolhe a maior utilidade com probabilidade \(1-\epsilon\) e uma candidata aleatória com probabilidade \(\epsilon\). No produto, \(\epsilon = \max(0{,}02,\;0{,}15/(1+0{,}08n))\), onde \(n\) é o histórico de missões; no experimento, \(\epsilon = 0{,}12\) fixo para comparabilidade.

### 3.6 Validação da conclusão

A função `concluir_missao(p_missao uuid)`:

1. exige que a missão pertença ao usuário autenticado, esteja aceita e não tenha expirado;
2. reconstrói os contadores atuais diretamente das tabelas `eventos`, `presencas` e `mensagens`;
3. compara `atual - baseline` com a meta;
4. atualiza o status para `concluida` e registra o evento de conclusão na mesma transação.

Um job `pg_cron` (`bora-missoes-expiradas`, diário às 03:00) marca como expiradas as missões oferecidas ou aceitas cujo prazo de sete dias terminou.

### 3.7 Desenho do experimento

A simulação `scripts/avaliar-gamificacao.ts` gera uma coorte sintética com afinidades distintas por tipo de missão, capacidade individual e engajamento inicial. A probabilidade de aceite e conclusão depende de:

-adequação entre dificuldade oferecida e dificuldade ideal do usuário;
-afinidade do usuário pelo tipo de missão;
-capacidade individual;
-fadiga após semanas sem concluir missões.

Foram avaliadas três políticas:

- **fixa:** sempre a missão “Dê o primeiro sim”;
- **aleatoria:** sorteio entre as missões permitidas para o perfil;
- **adaptativa:** motor ε-greedy proposto.

Cada condição foi repetida com 30 sementes determinísticas, 200 usuários por semente e 10 semanas, totalizando 60.000 observações por política. As métricas foram taxa de aceite, taxa de conclusão, pontos por usuário, arrependimento médio em relação a um oráculo que conhece a melhor missão esperada da semana, adequação da dificuldade e diversidade de tipos utilizados.

---

## 4. Resultados

Os números completos estão em `docs/resultados-gamificacao.json` e podem ser reproduzidos com `npm run gamificacao:avaliar`.

| Política | Aceite | Conclusão | Pontos/usuário | Arrependimento | Adequação | Tipos usados |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Fixa | 0,572 | 0,341 | 27,283 | 9,469 ± 0,196 | 0,096 | 1 |
| Aleatória | 0,579 | 0,349 | 37,236 | 8,558 ± 0,261 | 0,146 | 4 |
| **Adaptativa** | **0,586** | **0,355** | **42,375** | **8,065 ± 0,234** | 0,142 | 4 |

Em relação à política fixa, a política adaptativa aumentou a taxa de conclusão de 0,341 para 0,355 (alta de 4%) e reduziu o arrependimento médio de 9,469 para 8,065 (queda de 15%). Em relação à política aleatória, ganhou 5,139 pontos por usuário e reduziu o arrependimento em 6%.

A adequação da dificuldade da política adaptativa (0,142) ficou ligeiramente abaixo da aleatória (0,146). Isso é coerente com o custo da exploração: parte das semanas é usada justamente para testar alternativas e atualizar as probabilidades. Ainda assim, o retorno em pontos foi maior porque o motor aprendeu afinidades por tipo de missão, e não apenas a dificuldade nominal.

---

## 5. Discussão

Os resultados sugerem que personalização baseada em sinais simples já é suficiente para superar recompensas estáticas nesse domínio. O ganho mais expressivo não foi na taxa de aceite — próxima entre as políticas —, mas no valor obtido por quem participa: a política adaptativa entregou mais pontos por usuário com menos arrependimento.

A explicabilidade tem papel central. Como a interface mostra o perfil, a dificuldade e a estimativa usada, o usuário consegue entender a decisão e questioná-la por meio da opção de troca. Isso reduz o risco de uma gamificação percebida como arbitrária. A validação no banco fecha o ciclo: o ranking só considera missões cuja meta foi realmente atingida.

Do ponto de vista de engenharia, a solução evita dependências externas de IA, funciona no cliente Supabase já adotado pelo projeto e é reprodutível: o motor é puro, os testes são determinísticos e a simulação usa sementes fixas. Isso facilita auditoria e manutenção.

### 5.1 Ameaças à validade

- **Dados sintéticos:** a coorte simula preferências, mas não substitui usuários reais. A política pode performar diferente em um experimento de campo.
- **Horizonte curto:** dez semanas capturam adaptação inicial, mas não efeitos de fadiga de longo prazo nem novelty effect.
- **Recompensa pontual:** pontos são um proxy de engajamento; não medem diretamente motivação intrínseca ou qualidade das interações.
- **Aquisição de dados:** a estimativa bayesiana depende do histórico de missões; usuários novos começam com probabilidade neutra de 50%.
- **Oráculo simulado:** o arrependimento é calculado contra um oráculo que conhece parâmetros latentes, e não contra o comportamento real máximo observável.

### 5.2 Aspectos éticos

A implementação não lê o conteúdo das mensagens, não usa localização contínua e não expõe missões não concluídas de outros membros. O usuário pode recusar ou trocar a missão e vê a justificativa da escolha. Não há penalidade por recusa nem mecanismo de pressão social além do ranking já existente. Registros de eventos da missão ficam associados ao próprio usuário e são usados para auditoria e avaliação agregada.

---

## 6. Conclusão e trabalhos futuros

Este trabalho propôs um diferencial para o BORA 2.0: um motor de gamificação adaptativa explicável que personaliza missões semanais a partir de sinais de engajamento já disponíveis. A solução foi integrada ao produto, protegida por RLS, validada no banco e avaliada em experimento offline reprodutível. A política adaptativa superou baselines fixo e aleatório em conclusão, pontos e arrependimento.

Como continuação, recomenda-se:

1. conduzir um experimento A/B real com consentimento e acompanhamento de retenção semanal;
2. avaliar políticas com desconto temporal e bandits lineares usando covariáveis como horário e tamanho do grupo;
3. realizar avaliação *off-policy* com os eventos reais de exposição/aceite/conclusão;
4. analisar equidade entre perfis e evitar que usuários iniciantes recebam apenas missões triviais;
5. testar recompensas simbólicas além de pontos, como selos dinâmicos e feedback narrativo.

---

## Referências

- Csikszentmihalyi, M. (1990). *Flow: The Psychology of Optimal Experience*. Harper & Row.
- Deci, E. L.; Ryan, R. M. (1985). *Intrinsic Motivation and Self-Determination in Human Behavior*. Plenum Press.
- Lattimore, T.; Szepesvári, C. (2020). *Bandit Algorithms*. Cambridge University Press.
- Ryan, R. M.; Deci, E. L. (2000). Self-determination theory and the facilitation of intrinsic motivation, social development, and well-being. *American Psychologist*, 55(1), 68–78.
- Sutton, R. S.; Barto, A. G. (2018). *Reinforcement Learning: An Introduction* (2ª ed.). MIT Press.
- Werbach, K.; Hunter, D. (2012). *For the Win: How Game Thinking Can Revolutionize Your Business*. Wharton Digital Press.

---

## Apêndice A — Reprodução

```bash
npm ci
npm run gamificacao:testar     # testes unitários do motor
npm run gamificacao:avaliar    # simulação e docs/resultados-gamificacao.json
npm run build
```

## Apêndice B — Pseudocode da escolha

```text
sinais  <- contagens do usuário no grupo
analise <- calcularIndiceEngajamento(sinais)
perfil  <- classificarPerfil(sinais, analise)
faixa   <- faixaDificuldade(perfil)
alvo    <- ajustarDificuldade(ultimas5Missoes)

para cada missão candidata na faixa:
    p <- (sucessos_do_tipo + 1) / (tentativas_do_tipo + 2)
    U <- p * recompensa / (10 * dificuldade)
    se dificuldade == alvo: U <- U * 1.15

se sortear() < epsilon:
    escolhida <- candidata aleatória
senão:
    escolhida <- argmax(U)

salvar baseline das contagens + justificativa da escolha
```

## Apêndice C — Dicionário de dados da tabela `missoes_adaptativas`

| Coluna | Significado |
| --- | --- |
| `tipo` | Comportamento-alvo: confirmar, antecipar, criar_evento ou mensagem |
| `metrica` | Contagem monitorada pelo `baseline` e pela RPC |
| `meta` | Incremento necessário sobre o baseline |
| `dificuldade` | Nível 1, 2 ou 3 |
| `recompensa` | Pontos concedidos ao ranking após validação |
| `perfil` | Perfil inferido no momento da oferta |
| `justificativa` | Texto explicativo exibido ao usuário |
| `baseline` | Contagens no instante da oferta (JSON) |
| `status` | oferecida, aceita, recusada, concluida ou expirada |
| `expira_em` | Fim da vigência (7 dias) |
