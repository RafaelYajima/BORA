import assert from "node:assert/strict";
import {
  calcularAnalise,
  calcularProgresso,
  classificarPerfil,
  dificuldadeAlvo,
  escolherMissao,
  probabilidadeSucesso,
} from "../src/lib/gamificacao-adaptativa";
import type { HistoricoMissao, SinaisEngajamento } from "../src/lib/gamificacao-adaptativa";

const agora = new Date("2026-11-18T12:00:00Z").getTime();

function sinais(patch: Partial<SinaisEngajamento> = {}): SinaisEngajamento {
  return {
    eventos_criados: 0,
    presencas_confirmadas: 0,
    presencas_antecipadas: 0,
    mensagens: 0,
    membroDesde: "2026-11-17T12:00:00Z",
    totalEventosGrupo: 0,
    isAdmin: false,
    agora,
    ...patch,
  };
}

function historico(tipo: HistoricoMissao["tipo"], concluida: boolean, quantidade: number): HistoricoMissao[] {
  return Array.from({ length: quantidade }, (_, indice) => ({
    tipo,
    dificuldade: 2,
    concluida,
    criado_em: new Date(agora - (indice + 1) * 86_400_000).toISOString(),
  }));
}

const iniciante = sinais();
assert.equal(classificarPerfil(iniciante), "iniciante", "sem atividade deve ser iniciante");
assert.equal(
  classificarPerfil(sinais({ presencas_confirmadas: 3, totalEventosGrupo: 5 })),
  "participante",
  "presenças frequentes devem caracterizar participante",
);
assert.equal(
  classificarPerfil(sinais({ eventos_criados: 1, totalEventosGrupo: 5 })),
  "organizador",
  "quem cria evento deve ser organizador",
);
assert.equal(
  classificarPerfil(sinais({
    eventos_criados: 3,
    presencas_confirmadas: 3,
    presencas_antecipadas: 2,
    mensagens: 8,
    totalEventosGrupo: 5,
    membroDesde: "2025-01-01T00:00:00Z",
  })),
  "embaixador",
  "alta participação e criação devem caracterizar embaixador",
);
console.log("OK classificação dos quatro perfis");

assert.equal(probabilidadeSucesso("confirmar", []), 0.5, "Beta(1,1) sem histórico");
assert.equal(
  probabilidadeSucesso("confirmar", historico("confirmar", true, 3)),
  0.8,
  "suavização bayesiana com 3 sucessos",
);
console.log("OK probabilidade bayesiana suavizada");

const organizador = calcularAnalise(sinais({
  eventos_criados: 2,
  presencas_confirmadas: 3,
  totalEventosGrupo: 5,
  membroDesde: "2025-01-01T00:00:00Z",
}));
const sucessos = [
  ...historico("criar_evento", true, 3),
  ...historico("mensagem", false, 3),
];
assert.equal(dificuldadeAlvo(organizador, sucessos), 2, "desempenho misto mantém a dificuldade");
assert.equal(
  dificuldadeAlvo(organizador, historico("criar_evento", true, 3)),
  3,
  "sucesso recente aumenta a dificuldade",
);
assert.equal(
  dificuldadeAlvo(organizador, historico("criar_evento", false, 3)),
  1,
  "insucesso recente reduz a dificuldade",
);
console.log("OK adaptação da dificuldade");

const escolhida = escolherMissao(organizador, sucessos, { epsilon: 0, rng: () => 0.99 });
assert.equal(escolhida.tipo, "criar_evento", "exploração zero deve escolher a maior utilidade");
assert.equal(escolhida.exploracao, false);
assert.match(escolhida.explicacao, /Perfil Organizador/i);
const explorando = escolherMissao(organizador, sucessos, { epsilon: 1, rng: () => 0 });
assert.equal(explorando.exploracao, true, "epsilon=1 deve explorar");
console.log("OK escolha ε-greedy e explicação");

const progresso = calcularProgresso(
  { metrica: "mensagens", meta: 2 },
  { mensagens: 1 },
  { eventos_criados: 0, presencas_confirmadas: 0, presencas_antecipadas: 0, mensagens: 4 },
);
assert.equal(progresso.concluida, true, "meta atingida");
assert.equal(progresso.fracao, 1);
const incompleto = calcularProgresso(
  { metrica: "mensagens", meta: 3 },
  { mensagens: 1 },
  { eventos_criados: 0, presencas_confirmadas: 0, presencas_antecipadas: 0, mensagens: 3 },
);
assert.equal(incompleto.concluida, false, "meta não atingida");
console.log("OK cálculo de progresso");
