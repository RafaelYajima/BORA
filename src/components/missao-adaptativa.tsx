"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, RefreshCw, Sparkles, Target } from "lucide-react";
import { Erro } from "@/components/ui";
import {
  CATALOGO_MISSOES,
  calcularAnalise,
  calcularProgresso,
  escolherMissao,
  rotuloPerfil,
} from "@/lib/gamificacao-adaptativa";
import type {
  ContagensEngajamento,
  HistoricoMissao,
  SinaisEngajamento,
} from "@/lib/gamificacao-adaptativa";
import { createClient } from "@/lib/supabase/client";
import type { MissaoAdaptativa, MissaoStatus } from "@/lib/types";

const ATIVAS: MissaoStatus[] = ["oferecida", "aceita"];

function paraHistorico(missao: MissaoAdaptativa): HistoricoMissao {
  return {
    tipo: missao.tipo,
    dificuldade: missao.dificuldade,
    concluida: missao.status === "concluida",
    criado_em: missao.criado_em,
  };
}

export function MissaoAdaptativa({
  grupoId,
  usuarioId,
  sinais,
  missoes,
  onRecarregar,
}: {
  grupoId: string;
  usuarioId: string;
  sinais: SinaisEngajamento;
  missoes: MissaoAdaptativa[];
  onRecarregar: () => void;
}) {
  const [missao, setMissao] = useState<MissaoAdaptativa | null>(
    () => missoes.find((item) => item.usuario_id === usuarioId && ATIVAS.includes(item.status)) ?? null,
  );
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const criando = useRef(false);
  const exposicao = useRef<string | null>(null);
  const concluidasLocal = useRef(new Set<string>());

  const analise = useMemo(() => calcularAnalise(sinais), [sinais]);
  const contagens = useMemo<ContagensEngajamento>(() => ({
    eventos_criados: sinais.eventos_criados,
    presencas_confirmadas: sinais.presencas_confirmadas,
    presencas_antecipadas: sinais.presencas_antecipadas,
    mensagens: sinais.mensagens,
  }), [sinais]);
  const historico = useMemo(
    () => missoes.filter((item) => item.usuario_id === usuarioId).map(paraHistorico),
    [missoes, usuarioId],
  );
  const progresso = useMemo(
    () => (missao ? calcularProgresso(missao, missao.baseline, contagens) : null),
    [missao, contagens],
  );
  const detalhes = useMemo(
    () => missao
      ? CATALOGO_MISSOES.find((item) =>
        item.tipo === missao.tipo && item.meta === missao.meta && item.dificuldade === missao.dificuldade)
        ?? CATALOGO_MISSOES[0]
      : null,
    [missao],
  );

  const registrar = useCallback(async (missaoId: string, evento: "exposicao" | "aceite" | "recusa") => {
    await createClient().from("missao_eventos").insert({
      missao_id: missaoId,
      usuario_id: usuarioId,
      evento,
    });
  }, [usuarioId]);

  const gerarNova = useCallback(async (historicoExtra: HistoricoMissao[] = []) => {
    const escolhida = escolherMissao(analise, [...historico, ...historicoExtra]);
    const { data, error } = await createClient()
      .from("missoes_adaptativas")
      .insert({
        usuario_id: usuarioId,
        grupo_id: grupoId,
        tipo: escolhida.tipo,
        metrica: escolhida.metrica,
        meta: escolhida.meta,
        dificuldade: escolhida.dificuldade,
        recompensa: escolhida.recompensa,
        perfil: escolhida.perfil,
        justificativa: escolhida.explicacao,
        baseline: contagens,
        status: "oferecida",
      })
      .select()
      .single();
    if (error) {
      if (error.code !== "23505") setErro(error.message);
      return null;
    }
    return data as MissaoAdaptativa;
  }, [analise, contagens, grupoId, historico, usuarioId]);

  useEffect(() => {
    let ativo = true;
    const noServidor = missoes.find((item) =>
      item.usuario_id === usuarioId
      && ATIVAS.includes(item.status)
      && !concluidasLocal.current.has(item.id)
      && new Date(item.expira_em).getTime() > Date.now(),
    );
    const localAtiva = missao
      && ATIVAS.includes(missao.status)
      && new Date(missao.expira_em).getTime() > Date.now();

    if (noServidor) {
      if (ativo && (!localAtiva || noServidor.id !== missao?.id)) setMissao(noServidor);
      return () => { ativo = false; };
    }
    if (localAtiva || criando.current) return () => { ativo = false; };

    criando.current = true;
    (async () => {
      try {
        const nova = await gerarNova();
        if (ativo && nova) setMissao(nova);
      } finally {
        criando.current = false;
      }
    })();
    return () => { ativo = false; };
  }, [gerarNova, missao, missoes, usuarioId]);

  useEffect(() => {
    if (!missao || exposicao.current === missao.id) return;
    exposicao.current = missao.id;
    void registrar(missao.id, "exposicao");
  }, [missao, registrar]);

  async function aceitar() {
    if (!missao || ocupado) return;
    setOcupado(true);
    setErro("");
    setAviso("");
    const aceitaEm = new Date().toISOString();
    const { error } = await createClient()
      .from("missoes_adaptativas")
      .update({ status: "aceita", aceita_em: aceitaEm })
      .eq("id", missao.id)
      .eq("usuario_id", usuarioId);
    if (error) setErro(error.message);
    else {
      setMissao({ ...missao, status: "aceita", aceita_em: aceitaEm });
      void registrar(missao.id, "aceite");
      setAviso("Missão aceita. Boa sorte!");
    }
    setOcupado(false);
  }

  async function trocar() {
    if (!missao || ocupado) return;
    setOcupado(true);
    setErro("");
    setAviso("");
    const recusada = paraHistorico(missao);
    const { error } = await createClient()
      .from("missoes_adaptativas")
      .update({ status: "recusada" })
      .eq("id", missao.id)
      .eq("usuario_id", usuarioId);
    if (error) {
      setErro(error.message);
      setOcupado(false);
      return;
    }
    void registrar(missao.id, "recusa");
    const nova = await gerarNova([recusada]);
    setMissao(nova);
    if (!nova) setMissao(null);
    setOcupado(false);
  }

  async function concluir() {
    if (!missao || ocupado || !progresso?.concluida) return;
    setOcupado(true);
    setErro("");
    setAviso("");
    const { data, error } = await createClient().rpc("concluir_missao", { p_missao: missao.id });
    if (error) {
      setErro(error.message);
    } else if (data === true) {
      concluidasLocal.current.add(missao.id);
      setMissao({ ...missao, status: "concluida", concluida_em: new Date().toISOString() });
      setAviso(`Missão concluída! +${missao.recompensa} pontos no ranking.`);
      onRecarregar();
    } else {
      setErro("A meta ainda não foi atingida. Continue participando do grupo!");
    }
    setOcupado(false);
  }

  if (!missao || !detalhes || !progresso) {
    return (
      <section className="card border-primary/20 bg-primary/5 p-5">
        <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-primary">
          <Sparkles size={14} /> Missão adaptativa
        </p>
        <p className="mt-2 text-sm text-muted">Preparando um desafio para o seu perfil…</p>
        {erro && <div className="mt-3"><Erro mensagem={erro} /></div>}
      </section>
    );
  }

  const concluida = missao.status === "concluida";
  const alcance = Math.max(0, progresso.valorAtual - progresso.valorInicial);

  return (
    <section className="card border-primary/20 bg-gradient-to-br from-primary/5 to-transparent p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-primary">
            <Target size={14} /> Missão adaptativa da semana
          </p>
          <h3 className="font-display mt-1 text-lg font-extrabold text-ink">{detalhes.titulo}</h3>
        </div>
        <span className="chip shrink-0 bg-soft text-ink" title={`Índice de engajamento: ${Math.round(analise.pontuacao * 100)}%`}>
          {analise.emojiPerfil} {rotuloPerfil(missao.perfil)}
        </span>
      </div>

      <p className="mt-2 text-sm text-muted">{detalhes.descricao}</p>

      <div className="mt-4">
        <div className="mb-1 flex items-center justify-between text-xs font-semibold text-muted">
          <span>Progresso</span>
          <span>{Math.min(alcance, missao.meta)}/{missao.meta}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-soft">
          <div
            className="h-full rounded-full bg-primary transition-all"
            style={{ width: `${progresso.fracao * 100}%` }}
          />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="chip bg-primary/10 text-primary">+{missao.recompensa} pts</span>
        <span className="chip bg-soft text-muted">Nível {missao.dificuldade}</span>
        {concluida ? (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-success"><Check size={14} /> Concluída</span>
        ) : missao.status === "oferecida" ? (
          <>
            <button type="button" onClick={aceitar} disabled={ocupado} className="btn-primary">
              <Check size={15} /> Aceitar
            </button>
            <button type="button" onClick={trocar} disabled={ocupado} className="btn-secondary">
              <RefreshCw size={14} /> Trocar
            </button>
          </>
        ) : missao.status === "aceita" && progresso.concluida ? (
          <button type="button" onClick={concluir} disabled={ocupado} className="btn-primary">
            <Check size={15} /> Validar conclusão
          </button>
        ) : missao.status === "aceita" ? (
          <span className="flex items-center gap-1 text-xs font-semibold text-primary">
            Aceita <ChevronRight size={13} /> faltam {missao.meta - alcance}
          </span>
        ) : null}
      </div>

      <details className="mt-4 border-t border-line pt-3">
        <summary className="cursor-pointer text-xs font-bold text-primary">Por que essa missão?</summary>
        <p className="mt-2 text-xs leading-relaxed text-muted">{missao.justificativa}</p>
        <p className="mt-1 text-[11px] leading-relaxed text-muted">
          O motor combina engajamento recente, histórico de conclusão e exploração controlada (ε-greedy) para escolher o desafio.
        </p>
      </details>

      {erro && <div className="mt-3"><Erro mensagem={erro} /></div>}
      {aviso && <p className="mt-3 text-xs font-semibold text-success">{aviso}</p>}
    </section>
  );
}
