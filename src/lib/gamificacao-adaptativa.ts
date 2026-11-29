/**
 * BORA 2.0 — motor de gamificação adaptativa.
 *
 * Módulo puro (sem React/Supabase) para permitir teste unitário, simulação
 * offline e reutilização tanto na interface quanto no artigo acadêmico.
 */

export type TipoMissao = "confirmar" | "antecipar" | "criar_evento" | "mensagem";

export type MetricaMissao =
  | "presencas_confirmadas"
  | "presencas_antecipadas"
  | "eventos_criados"
  | "mensagens";

export type Dificuldade = 1 | 2 | 3;

export type PerfilEngajamento = "iniciante" | "participante" | "organizador" | "embaixador";

export type ContagensEngajamento = {
  eventos_criados: number;
  presencas_confirmadas: number;
  presencas_antecipadas: number;
  mensagens: number;
};

export type SinaisEngajamento = ContagensEngajamento & {
  /** ISO date/time de entrada do usuário no grupo. */
  membroDesde: string;
  /** Quantidade total de eventos do grupo, usada como denominador das taxas. */
  totalEventosGrupo: number;
  isAdmin: boolean;
  /** Injeta o relógio nos testes/simulações. */
  agora?: number;
};

export type AnaliseEngajamento = {
  sinais: SinaisEngajamento;
  pontuacao: number;
  perfil: PerfilEngajamento;
  rotuloPerfil: string;
  emojiPerfil: string;
  justificativa: string;
};

export type HistoricoMissao = {
  tipo: TipoMissao;
  dificuldade: Dificuldade;
  concluida: boolean;
  criado_em: string;
  agora?: number;
};

export type MissaoCandidata = {
  tipo: TipoMissao;
  metrica: MetricaMissao;
  meta: number;
  dificuldade: Dificuldade;
  recompensa: number;
  titulo: string;
  descricao: string;
};

export type MissaoEscolhida = MissaoCandidata & {
  perfil: PerfilEngajamento;
  rotuloPerfil: string;
  pontuacaoPerfil: number;
  probabilidadeSucesso: number;
  utilidade: number;
  explicacao: string;
  exploracao: boolean;
};

export type ProgressoMissao = {
  valorInicial: number;
  valorAtual: number;
  meta: number;
  fracao: number;
  concluida: boolean;
};

type Faixa = { min: Dificuldade; max: Dificuldade };

const ROTULOS: Record<PerfilEngajamento, string> = {
  iniciante: "Iniciante",
  participante: "Participante constante",
  organizador: "Organizador",
  embaixador: "Embaixador",
};

const EMOJIS: Record<PerfilEngajamento, string> = {
  iniciante: "🌱",
  participante: "🤝",
  organizador: "🎪",
  embaixador: "🌟",
};

const FAIXAS: Record<PerfilEngajamento, Faixa> = {
  iniciante: { min: 1, max: 1 },
  participante: { min: 1, max: 2 },
  organizador: { min: 1, max: 3 },
  embaixador: { min: 2, max: 3 },
};

/** Catálogo fixo: a adaptação acontece na escolha, não na criação de regras opacas. */
export const CATALOGO_MISSOES: MissaoCandidata[] = [
  {
    tipo: "confirmar",
    metrica: "presencas_confirmadas",
    meta: 1,
    dificuldade: 1,
    recompensa: 8,
    titulo: "Dê o primeiro sim",
    descricao: "Confirme presença em um evento do grupo.",
  },
  {
    tipo: "antecipar",
    metrica: "presencas_antecipadas",
    meta: 1,
    dificuldade: 1,
    recompensa: 10,
    titulo: "Confirme com antecedência",
    descricao: "Confirme presença com pelo menos 1 dia de antecedência.",
  },
  {
    tipo: "mensagem",
    metrica: "mensagens",
    meta: 2,
    dificuldade: 1,
    recompensa: 10,
    titulo: "Quebra-gelo no mural",
    descricao: "Envie 2 mensagens no mural do grupo.",
  },
  {
    tipo: "antecipar",
    metrica: "presencas_antecipadas",
    meta: 2,
    dificuldade: 2,
    recompensa: 20,
    titulo: "Planejador de encontros",
    descricao: "Confirme 2 eventos com pelo menos 1 dia de antecedência.",
  },
  {
    tipo: "criar_evento",
    metrica: "eventos_criados",
    meta: 1,
    dificuldade: 2,
    recompensa: 24,
    titulo: "Abra a agenda",
    descricao: "Crie um novo evento para o grupo.",
  },
  {
    tipo: "mensagem",
    metrica: "mensagens",
    meta: 4,
    dificuldade: 2,
    recompensa: 20,
    titulo: "Voz ativa",
    descricao: "Envie 4 mensagens no mural do grupo.",
  },
  {
    tipo: "confirmar",
    metrica: "presencas_confirmadas",
    meta: 3,
    dificuldade: 3,
    recompensa: 32,
    titulo: "Sequência de presenças",
    descricao: "Confirme presença em 3 eventos do grupo.",
  },
  {
    tipo: "criar_evento",
    metrica: "eventos_criados",
    meta: 2,
    dificuldade: 3,
    recompensa: 45,
    titulo: "Agenda em movimento",
    descricao: "Crie 2 novos eventos para o grupo.",
  },
];

function limitar(valor: number, min: number, max: number) {
  return Math.min(max, Math.max(min, valor));
}

function contagem(valor: number | undefined) {
  return Number.isFinite(valor) ? Math.max(0, valor as number) : 0;
}

function taxa(valor: number, total: number) {
  return total > 0 ? limitar(valor / total, 0, 1) : 0;
}

export function emojiPerfil(perfil: PerfilEngajamento) {
  return EMOJIS[perfil];
}

export function rotuloPerfil(perfil: PerfilEngajamento) {
  return ROTULOS[perfil];
}

export function faixaDificuldade(perfil: PerfilEngajamento): Faixa {
  return FAIXAS[perfil];
}

/** Índice de engajamento em [0, 1], com pesos explicitamente documentados. */
export function calcularIndiceEngajamento(sinais: SinaisEngajamento) {
  const agora = sinais.agora ?? Date.now();
  const ingresso = new Date(sinais.membroDesde).getTime();
  const dias = Number.isNaN(ingresso) ? 0 : limitar((agora - ingresso) / 86_400_000, 0, 365);
  const presenca = taxa(sinais.presencas_confirmadas, sinais.totalEventosGrupo);
  const criacao = taxa(sinais.eventos_criados, Math.max(1, sinais.totalEventosGrupo));
  const antecedencia = taxa(sinais.presencas_antecipadas, sinais.presencas_confirmadas);
  const conversa = limitar(sinais.mensagens / 10, 0, 1);
  const permanencia = limitar(dias / 60, 0, 1);
  return limitar(
    0.25 * presenca + 0.20 * criacao + 0.20 * antecedencia + 0.15 * conversa + 0.20 * permanencia,
    0,
    1,
  );
}

/** Regras transparentes de classificação — nenhum modelo opaco é usado na interface. */
export function classificarPerfil(
  sinais: SinaisEngajamento,
  indice = calcularIndiceEngajamento(sinais),
): PerfilEngajamento {
  if (sinais.eventos_criados >= 3 && indice >= 0.6) return "embaixador";
  if (sinais.isAdmin || sinais.eventos_criados >= 1 || sinais.mensagens >= 6) return "organizador";
  if (sinais.presencas_confirmadas >= 2 || indice >= 0.45) return "participante";
  return "iniciante";
}

export function calcularAnalise(sinais: SinaisEngajamento): AnaliseEngajamento {
  const normalizado: SinaisEngajamento = {
    ...sinais,
    eventos_criados: contagem(sinais.eventos_criados),
    presencas_confirmadas: contagem(sinais.presencas_confirmadas),
    presencas_antecipadas: contagem(sinais.presencas_antecipadas),
    mensagens: contagem(sinais.mensagens),
    totalEventosGrupo: contagem(sinais.totalEventosGrupo),
  };
  const pontuacao = calcularIndiceEngajamento(normalizado);
  const perfil = classificarPerfil(normalizado, pontuacao);
  const justificativa =
    `Você confirmou ${normalizado.presencas_confirmadas} presença(s), ` +
    `${normalizado.presencas_antecipadas} com antecedência, criou ${normalizado.eventos_criados} evento(s) ` +
    `e escreveu ${normalizado.mensagens} mensagem(ns) neste grupo. ` +
    `Índice de engajamento estimado: ${Math.round(pontuacao * 100)}%.`;

  return {
    sinais: normalizado,
    pontuacao,
    perfil,
    rotuloPerfil: ROTULOS[perfil],
    emojiPerfil: EMOJIS[perfil],
    justificativa,
  };
}

/** Beta(1, 1): sem histórico, a probabilidade inicial é 50%. */
export function probabilidadeSucesso(tipo: TipoMissao, historico: HistoricoMissao[]) {
  const anteriores = historico.filter((item) => item.tipo === tipo);
  const sucessos = anteriores.filter((item) => item.concluida).length;
  return (sucessos + 1) / (anteriores.length + 2);
}

/** Difícil demais desestimula; fácil demais não desafia. */
export function dificuldadeAlvo(analise: AnaliseEngajamento, historico: HistoricoMissao[]): Dificuldade {
  const faixa = FAIXAS[analise.perfil];
  const agora = analise.sinais.agora ?? Date.now();
  const recentes = [...historico]
    .sort((a, b) => new Date(b.criado_em).getTime() - new Date(a.criado_em).getTime())
    .filter((item) => {
      const tempo = new Date(item.criado_em).getTime();
      return Number.isNaN(tempo) || agora - tempo <= 42 * 86_400_000;
    })
    .slice(0, 5);
  if (recentes.length < 2) return limitar(2, faixa.min, faixa.max) as Dificuldade;
  const taxa = recentes.filter((item) => item.concluida).length / recentes.length;
  const ajuste = taxa >= 0.8 ? 1 : taxa <= 0.2 ? -1 : 0;
  return limitar(2 + ajuste, faixa.min, faixa.max) as Dificuldade;
}

function utilidade(
  candidata: MissaoCandidata,
  analise: AnaliseEngajamento,
  historico: HistoricoMissao[],
  alvo: Dificuldade,
) {
  const probabilidade = probabilidadeSucesso(candidata.tipo, historico);
  const adequacao = candidata.dificuldade === alvo ? 1.15 : 1;
  const ganho = candidata.recompensa / (candidata.dificuldade * 10);
  return probabilidade * ganho * adequacao;
}

/**
 * ε-greedy com decaimento: explora com probabilidade ε e, no resto, escolhe a
 * missão de maior utilidade estimada. O RNG é injetável para experimentos.
 */
export function escolherMissao(
  analise: AnaliseEngajamento,
  historico: HistoricoMissao[],
  opcoes: { epsilon?: number; rng?: () => number } = {},
): MissaoEscolhida {
  const rng = opcoes.rng ?? Math.random;
  const faixa = FAIXAS[analise.perfil];
  const candidatas = CATALOGO_MISSOES.filter(
    (missao) => missao.dificuldade >= faixa.min && missao.dificuldade <= faixa.max,
  );
  const alvo = dificuldadeAlvo(analise, historico);
  const epsilon = opcoes.epsilon ?? Math.max(0.02, 0.15 / (1 + 0.08 * historico.length));
  const explora = rng() < epsilon;
  const escolhida = explora
    ? candidatas[Math.min(candidatas.length - 1, Math.floor(rng() * candidatas.length))]
    : [...candidatas].sort((a, b) => {
      const diferenca = utilidade(b, analise, historico, alvo) - utilidade(a, analise, historico, alvo);
      return diferenca || a.tipo.localeCompare(b.tipo) || a.meta - b.meta;
    })[0];
  const probabilidade = probabilidadeSucesso(escolhida.tipo, historico);
  const ganho = escolhida.recompensa / (escolhida.dificuldade * 10);
  const utilidadeEscolhida = probabilidade * ganho * (escolhida.dificuldade === alvo ? 1.15 : 1);

  return {
    ...escolhida,
    perfil: analise.perfil,
    rotuloPerfil: analise.rotuloPerfil,
    pontuacaoPerfil: analise.pontuacao,
    probabilidadeSucesso: probabilidade,
    utilidade: utilidadeEscolhida,
    exploracao: explora,
    explicacao:
      `${analise.justificativa} Perfil ${analise.rotuloPerfil}; dificuldade-alvo ${alvo}. ` +
      `A missão ${escolhida.tipo} tem chance estimada de ${Math.round(probabilidade * 100)}% ` +
      `e rende ${escolhida.recompensa} pontos.` +
      (explora ? " Nesta rodada o sistema explorou uma alternativa para aprender sobre suas preferências." : ""),
  };
}

export function calcularProgresso(
  missao: Pick<MissaoCandidata, "metrica" | "meta">,
  baseline: Partial<ContagensEngajamento>,
  atuais: ContagensEngajamento,
): ProgressoMissao {
  const valorInicial = contagem(baseline[missao.metrica]);
  const valorAtual = contagem(atuais[missao.metrica]);
  const alcance = Math.max(0, valorAtual - valorInicial);
  return {
    valorInicial,
    valorAtual,
    meta: missao.meta,
    fracao: limitar(alcance / Math.max(1, missao.meta), 0, 1),
    concluida: alcance >= missao.meta,
  };
}
