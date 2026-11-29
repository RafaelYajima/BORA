"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ChevronRight, RefreshCw, Sparkles, Target } from "lucide-react";
import { Erro } from "@/components/ui";
import { CATALOGO_MISSOES, calcularAnalise, calcularProgresso, rotuloPerfil } from "@/lib/gamificacao-adaptativa";
import type { SinaisEngajamento } from "@/lib/gamificacao-adaptativa";
import { createClient } from "@/lib/supabase/client";
import type { MissaoAdaptativa } from "@/lib/types";

export function MissaoAdaptativa({ grupoId, sinais, onRecarregar }: {
  grupoId: string;
  sinais: SinaisEngajamento;
  onRecarregar: () => void;
}) {
  const [missao, setMissao] = useState<MissaoAdaptativa | null>(null);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [carregando, setCarregando] = useState(true);
  const analise = useMemo(() => calcularAnalise(sinais), [sinais]);
  const progresso = useMemo(() => missao ? calcularProgresso(missao, missao.baseline, sinais) : null, [missao, sinais]);
  const detalhes = missao ? CATALOGO_MISSOES.find((c) => c.tipo === missao.tipo && c.meta === missao.meta && c.dificuldade === missao.dificuldade) : null;

  const gerarNova = useCallback(async () => {
    // O servidor escolhe o catálogo, elegibilidade, baseline, recompensa e prazo.
    const { data, error } = await createClient().rpc("oferecer_missao", { p_grupo: grupoId });
    if (error) throw new Error(error.message);
    return ((data ?? [])[0] as MissaoAdaptativa | undefined) ?? null;
  }, [grupoId]);

  useEffect(() => {
    let ativo = true;
    gerarNova().then((nova) => { if (ativo) setMissao(nova); })
      .catch((e) => { if (ativo) setErro(e instanceof Error ? e.message : "Não foi possível carregar a missão."); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [gerarNova]);

  async function aceitar() {
    if (!missao || ocupado) return;
    setOcupado(true); setErro(""); setAviso("");
    try {
      const { data, error } = await createClient().rpc("responder_missao", { p_missao: missao.id, p_aceitar: true });
      if (error) throw new Error(error.message);
      setMissao(data[0] as MissaoAdaptativa);
      setAviso("Missão aceita. Boa sorte!");
    } catch (e) { setErro(e instanceof Error ? e.message : "Não foi possível aceitar."); }
    finally { setOcupado(false); }
  }

  async function trocar() {
    if (ocupado) return;
    setOcupado(true); setErro(""); setAviso("");
    try {
      if (missao && ["oferecida", "aceita"].includes(missao.status)) {
        const { error } = await createClient().rpc("responder_missao", { p_missao: missao.id, p_aceitar: false });
        if (error) throw new Error(error.message);
        setMissao(null);
      }
      setMissao(await gerarNova());
    } catch (e) { setErro(e instanceof Error ? e.message : "Não foi possível trocar."); }
    finally { setOcupado(false); }
  }

  async function concluir() {
    if (!missao || ocupado || !progresso?.concluida) return;
    setOcupado(true); setErro(""); setAviso("");
    try {
      const { data, error } = await createClient().rpc("concluir_missao", { p_missao: missao.id });
      if (error) throw new Error(error.message);
      if (data !== true) throw new Error("A meta ainda não foi atingida ou a missão expirou.");
      setMissao({ ...missao, status: "concluida" });
      setAviso(`Missão concluída! +${missao.recompensa} pontos. Novo desafio na próxima semana.`);
      onRecarregar();
    } catch (e) { setErro(e instanceof Error ? e.message : "Não foi possível concluir."); }
    finally { setOcupado(false); }
  }

  if (!missao || !detalhes || !progresso) {
    return (
      <section className="card border-primary/20 bg-primary/5 p-5">
        <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-primary">
          <Sparkles size={14} /> Missão adaptativa
        </p>
        <p className="mt-2 text-sm text-muted">{carregando ? "Preparando um desafio para o seu perfil…" : "Nenhum desafio disponível agora. Novos eventos e oportunidades podem liberar uma missão."}</p>
        {!carregando && <button type="button" className="btn-secondary mt-3" disabled={ocupado} onClick={trocar}>Verificar desafios</button>}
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
        <div role="progressbar" aria-label="Progresso da missão" aria-valuemin={0} aria-valuemax={missao.meta} aria-valuenow={Math.min(alcance, missao.meta)} className="h-2 overflow-hidden rounded-full bg-soft">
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
          O motor combina participação, histórico de conclusão e exploração controlada (ε-greedy) para escolher o desafio.
        </p>
      </details>

      {erro && <div className="mt-3"><Erro mensagem={erro} /></div>}
      {aviso && <p role="status" className="mt-3 text-xs font-semibold text-success">{aviso}</p>}
    </section>
  );
}
