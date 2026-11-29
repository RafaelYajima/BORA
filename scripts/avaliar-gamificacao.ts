/**
 * Experimento offline reprodutível do motor de gamificação adaptativa.
 *
 * Compara três políticas em uma coorte sintética:
 *  - fixa: sempre a missão mais simples;
 *  - aleatória: sorteada entre as missões adequadas ao perfil;
 *  - adaptativa: ε-greedy com probabilidade bayesiana e dificuldade ajustada.
 *
 * Uso: npm run gamificacao:avaliar
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CATALOGO_MISSOES,
  calcularAnalise,
  escolherMissao,
  faixaDificuldade,
} from "../src/lib/gamificacao-adaptativa";
import type {
  ContagensEngajamento,
  Dificuldade,
  HistoricoMissao,
  MissaoCandidata,
  TipoMissao,
} from "../src/lib/gamificacao-adaptativa";

const DIRETORIO = dirname(fileURLToPath(import.meta.url));
const SAIDA = resolve(DIRETORIO, "../docs/resultados-gamificacao.json");
const SEMENTES = 30;
const USUARIOS_POR_SEMENTE = 200;
const SEMANAS = 10;
const TIPOS: TipoMissao[] = ["confirmar", "antecipar", "criar_evento", "mensagem"];
const METRICA: Record<TipoMissao, keyof ContagensEngajamento> = {
  confirmar: "presencas_confirmadas",
  antecipar: "presencas_antecipadas",
  criar_evento: "eventos_criados",
  mensagem: "mensagens",
};
const INICIO = new Date("2026-01-05T12:00:00Z").getTime();
const SEMANA_MS = 7 * 86_400_000;
const POLITICAS = ["fixa", "aleatoria", "adaptativa"] as const;
type Politica = (typeof POLITICAS)[number];

type Usuario = {
  afinidade: Record<TipoMissao, number>;
  capacidade: number;
  engajamento: number;
  contagens: ContagensEngajamento;
  historico: HistoricoMissao[];
  semanasSemConcluir: number;
};

type Acumulado = {
  aceites: number;
  conclusoes: number;
  pontos: number;
  regret: number;
  adequados: number;
  tipos: Set<TipoMissao>;
};

function criarRng(semente: number) {
  let estado = semente >>> 0;
  return () => {
    estado = (estado * 1664525 + 1013904223) >>> 0;
    return estado / 4_294_967_296;
  };
}

function limitar(valor: number, min: number, max: number) {
  return Math.min(max, Math.max(min, valor));
}

function criarCoorte(rng: () => number): Usuario[] {
  return Array.from({ length: USUARIOS_POR_SEMENTE }, () => {
    const favorito = TIPOS[Math.floor(rng() * TIPOS.length)];
    const afinidade = Object.fromEntries(
      TIPOS.map((tipo) => [tipo, 0.25 + rng() * 0.5]),
    ) as Record<TipoMissao, number>;
    afinidade[favorito] = limitar(afinidade[favorito] + 0.35, 0, 1);
    return {
      afinidade,
      capacidade: 0.35 + rng() * 0.5,
      engajamento: 0.15 + rng() * 0.6,
      contagens: {
        eventos_criados: 0,
        presencas_confirmadas: 0,
        presencas_antecipadas: 0,
        mensagens: 0,
      },
      historico: [],
      semanasSemConcluir: 0,
    };
  });
}

function dificuldadeIdeal(engajamento: number): Dificuldade {
  return limitar(Math.round(1 + engajamento * 2), 1, 3) as Dificuldade;
}

function chances(usuario: Usuario, missao: MissaoCandidata) {
  const ideal = dificuldadeIdeal(usuario.engajamento);
  const adequacao = 1 - limitar(Math.abs(missao.dificuldade - ideal) / 2.5, 0, 1);
  const fadiga = limitar(1 - 0.04 * usuario.semanasSemConcluir, 0.6, 1);
  const aceite = limitar(
    (0.20 + 0.35 * adequacao + 0.25 * usuario.afinidade[missao.tipo]
      + 0.10 * usuario.engajamento - 0.03 * (missao.dificuldade - 1)) * fadiga,
    0.05,
    0.95,
  );
  const conclusao = limitar(
    (0.08 + 0.40 * adequacao + 0.35 * usuario.afinidade[missao.tipo]
      + 0.15 * usuario.capacidade - 0.06 * (missao.dificuldade - 1)) * fadiga,
    0.05,
    0.95,
  );
  return { aceite, conclusao };
}

function melhorRecompensa(usuario: Usuario) {
  return Math.max(...CATALOGO_MISSOES.map((missao) => {
    const { aceite, conclusao } = chances(usuario, missao);
    return aceite * conclusao * missao.recompensa;
  }));
}

function escolherPolitica(
  politica: Politica,
  usuario: Usuario,
  rng: () => number,
  agora: number,
): MissaoCandidata {
  const analise = calcularAnalise({
    ...usuario.contagens,
    membroDesde: "2025-12-01T00:00:00Z",
    totalEventosGrupo: 20,
    isAdmin: false,
    agora,
  });
  if (politica === "adaptativa") {
    return escolherMissao(analise, usuario.historico, { epsilon: 0.12, rng });
  }
  const faixa = faixaDificuldade(analise.perfil);
  const elegiveis = CATALOGO_MISSOES.filter((missao) =>
    missao.dificuldade >= faixa.min && missao.dificuldade <= faixa.max,
  );
  if (politica === "aleatoria") {
    return elegiveis[Math.floor(rng() * elegiveis.length)];
  }
  return CATALOGO_MISSOES[0];
}

function simular(politica: Politica, semente: number, coorte: Usuario[]): Acumulado {
  const rng = criarRng(semente ^ (politica.length * 7919));
  const usuarios: Usuario[] = structuredClone(coorte).map((usuario) => ({
    ...usuario,
    afinidade: { ...usuario.afinidade },
    contagens: { ...usuario.contagens },
    historico: [],
  }));
  const acumulado: Acumulado = {
    aceites: 0,
    conclusoes: 0,
    pontos: 0,
    regret: 0,
    adequados: 0,
    tipos: new Set(),
  };

  for (let semana = 0; semana < SEMANAS; semana += 1) {
    const agora = INICIO + semana * SEMANA_MS;
    for (const usuario of usuarios) {
      const missao = escolherPolitica(politica, usuario, rng, agora);
      const { aceite, conclusao } = chances(usuario, missao);
      const aceitou = rng() < aceite;
      const concluiu = aceitou && rng() < conclusao;
      const esperado = aceite * conclusao * missao.recompensa;

      acumulado.aceites += aceitou ? 1 : 0;
      acumulado.conclusoes += concluiu ? 1 : 0;
      acumulado.pontos += concluiu ? missao.recompensa : 0;
      acumulado.regret += Math.max(0, melhorRecompensa(usuario) - esperado);
      acumulado.adequados += missao.dificuldade === dificuldadeIdeal(usuario.engajamento) ? 1 : 0;
      acumulado.tipos.add(missao.tipo);

      if (concluiu) {
        usuario.contagens[METRICA[missao.tipo]] += missao.meta;
        usuario.engajamento = limitar(usuario.engajamento + 0.05, 0, 1);
        usuario.semanasSemConcluir = 0;
      } else {
        usuario.engajamento = limitar(usuario.engajamento - 0.015, 0, 1);
        usuario.semanasSemConcluir += 1;
      }
      usuario.historico.push({
        tipo: missao.tipo,
        dificuldade: missao.dificuldade,
        concluida: concluiu,
        criado_em: new Date(agora).toISOString(),
      });
    }
  }

  const total = usuarios.length * SEMANAS;
  return {
    aceites: acumulado.aceites / total,
    conclusoes: acumulado.conclusoes / total,
    pontos: acumulado.pontos / usuarios.length,
    regret: acumulado.regret / total,
    adequados: acumulado.adequados / total,
    tipos: acumulado.tipos,
  };
}

function media(valores: number[]) {
  return valores.reduce((soma, valor) => soma + valor, 0) / valores.length;
}

function desvio(valores: number[]) {
  const m = media(valores);
  return Math.sqrt(media(valores.map((valor) => (valor - m) ** 2)));
}

function arredondar(valor: number) {
  return Math.round(valor * 1000) / 1000;
}

const amostras: Record<Politica, Acumulado[]> = {
  fixa: [],
  aleatoria: [],
  adaptativa: [],
};

for (let semente = 1; semente <= SEMENTES; semente += 1) {
  const rng = criarRng(semente * 104729);
  const coorte = criarCoorte(rng);
  for (const politica of POLITICAS) {
    amostras[politica].push(simular(politica, semente, coorte));
  }
}

const resultados = POLITICAS.map((politica) => {
  const amostra = amostras[politica];
  const tipos = new Set<TipoMissao>();
  amostra.forEach((item) => item.tipos.forEach((tipo) => tipos.add(tipo)));
  return {
    politica,
    taxa_aceite: arredondar(media(amostra.map((item) => item.aceites))),
    taxa_conclusao: arredondar(media(amostra.map((item) => item.conclusoes))),
    pontos_por_usuario: arredondar(media(amostra.map((item) => item.pontos))),
    regret_medio: arredondar(media(amostra.map((item) => item.regret))),
    desvio_regret: arredondar(desvio(amostra.map((item) => item.regret))),
    adequacao_dificuldade: arredondar(media(amostra.map((item) => item.adequados))),
    tipos_utilizados: tipos.size,
  };
});

const fixa = resultados.find((item) => item.politica === "fixa")!;
const adaptativa = resultados.find((item) => item.politica === "adaptativa")!;
const exported = {
  data_referencia: "2026-11-18",
  parametros: {
    sementes: SEMENTES,
    usuarios_por_semente: USUARIOS_POR_SEMENTE,
    semanas: SEMANAS,
    epsilon: 0.12,
    amostras_por_condicao: SEMENTES * USUARIOS_POR_SEMENTE * SEMANAS,
  },
  resultados,
  comparacao: {
    ganho_conclusao_vs_fixa: `${Math.round((adaptativa.taxa_conclusao / fixa.taxa_conclusao - 1) * 100)}%`,
    reducao_regret_vs_fixa: `${Math.round((1 - adaptativa.regret_medio / fixa.regret_medio) * 100)}%`,
    pontos_adaptativa_menos_aleatoria: arredondar(
      media(amostras.adaptativa.map((item, indice) => item.pontos - amostras.aleatoria[indice].pontos)),
    ),
    reducao_regret_vs_aleatoria: `${Math.round((1 - adaptativa.regret_medio / resultados.find((item) => item.politica === "aleatoria")!.regret_medio) * 100)}%`,
  },
};

mkdirSync(dirname(SAIDA), { recursive: true });
writeFileSync(SAIDA, `${JSON.stringify(exported, null, 2)}\n`, "utf8");

console.log("Política       Aceite  Conclusão  Pontos/usuário  Regret  Adequação  Tipos");
resultados.forEach((item) => {
  console.log(
    `${item.politica.padEnd(14)} ${item.taxa_aceite.toFixed(3)}   ${item.taxa_conclusao.toFixed(3)}     `
    + `${item.pontos_por_usuario.toFixed(1).padStart(6)}        ${item.regret_medio.toFixed(2).padStart(5)}  `
    + `${item.adequacao_dificuldade.toFixed(3)}      ${item.tipos_utilizados}`,
  );
});
console.log(`\nJSON salvo em ${SAIDA}`);
