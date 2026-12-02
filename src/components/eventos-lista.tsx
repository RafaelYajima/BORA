"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { CalendarClock, Check, ChevronDown, Pencil, Trash2, Users, X } from "lucide-react";
import { EnderecoResumo } from "@/components/endereco-resumo";
import { CheckinEvento } from "@/components/checkin-evento";
import { EventoAcoes } from "@/components/evento-acoes";
import { EventoItens } from "@/components/evento-itens";
import { LembreteEvento } from "@/components/lembrete-evento";
import { ProBanner } from "@/components/pro-banner";
import { PagamentoEvento } from "@/components/pagamento-evento";
import { MapaModal } from "@/components/mapa";
import { EmptyState, Erro } from "@/components/ui";
import { formatarData, formatarHora, eventoEncerrado } from "@/lib/format";
import { createClient } from "@/lib/supabase/client";
import type { EventoComGrupo, Presenca } from "@/lib/types";

const MESES_CURTOS = ["JAN", "FEV", "MAR", "ABR", "MAI", "JUN", "JUL", "AGO", "SET", "OUT", "NOV", "DEZ"];

/** Só monta os recursos do evento na primeira abertura. Fechar preserva formulários em andamento. */
function CartaoEvento({ evento, recolhivel, encerrado, minha, children }: {
  evento: EventoComGrupo; recolhivel: boolean; encerrado: boolean; minha?: Presenca; children: React.ReactNode;
}) {
  const id = useId();
  const [estado, setEstado] = useState<"inicial" | "aberto" | "fechado">("inicial");
  const aberto = estado === "aberto";
  const [, mes, dia] = evento.data_evento.split("-");
  if (!recolhivel) return <article className="card animate-in p-4 sm:p-5">{children}</article>;
  return <article aria-label={evento.nome} className={`card overflow-hidden transition-colors ${aberto ? "border-primary/35" : "hover:border-primary/40"}`}>
    <h3>
      <button type="button" aria-label={`${aberto ? "Recolher" : "Ver detalhes de"} ${evento.nome}`} aria-expanded={aberto} aria-controls={`${id}-detalhes`}
        onClick={() => setEstado(aberto ? "fechado" : "aberto")}
        className="group flex w-full items-start gap-3 bg-gradient-to-r from-primary/5 to-transparent p-4 text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:gap-5 sm:p-5">
        <span aria-hidden="true" className={`flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-xl sm:w-16 ${encerrado ? "bg-soft text-muted" : "bg-primary/10 text-primary"}`}>
          <span className="font-display text-2xl font-extrabold leading-none">{dia}</span>
          <span className="mt-1 text-[10px] font-bold tracking-wider">{MESES_CURTOS[Number(mes) - 1]}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block break-words font-display text-lg font-bold text-ink">{evento.nome}</span>
          <span className="mt-1 block text-xs font-medium text-muted">{formatarData(evento.data_evento)} · {formatarHora(evento.hora_evento)}</span>
          {evento.descricao && !aberto && <span className="mt-2 line-clamp-2 whitespace-pre-wrap break-words text-sm font-normal text-muted">{evento.descricao}</span>}
          <span className="mt-3 flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="inline-flex items-center gap-1 text-primary">{aberto ? "Recolher detalhes" : "Ver detalhes"}<ChevronDown aria-hidden="true" size={14} className={`transition-transform motion-reduce:transition-none ${aberto ? "rotate-180" : ""}`} /></span>
            {encerrado ? <span className="rounded-md bg-soft px-2 py-0.5 text-muted">Realizado</span> : minha && <span className={`rounded-md px-2 py-0.5 ${minha.status === "vou" ? "bg-success/10 text-success" : "bg-soft text-muted"}`}>{minha.status === "vou" ? "Você vai" : "Você não vai"}</span>}
          </span>
        </span>
      </button>
    </h3>
    <div id={`${id}-detalhes`} hidden={!aberto} role="region" aria-label={`Detalhes de ${evento.nome}`}>
      {estado !== "inicial" && <div className="border-t border-line p-4 sm:p-5">{children}</div>}
    </div>
  </article>;
}

export function ListaEventos({
  eventos, usuarioId, mostrarGrupo = false, podeGerenciar = false, historico = false,
  recolhivel = false, onAtualizar, mensagemVazia = "Nenhum evento por aqui ainda.",
}: {
  eventos: EventoComGrupo[]; usuarioId: string; mostrarGrupo?: boolean; podeGerenciar?: boolean;
  historico?: boolean; recolhivel?: boolean; mensagemVazia?: string; onAtualizar?: () => void;
}) {
  const [respostas, setRespostas] = useState<Record<string, Presenca>>({});
  const [excluidos, setExcluidos] = useState<string[]>([]);
  const itens = eventos.filter((e) => !excluidos.includes(e.id)).map((e) => respostas[e.id]
    ? { ...e, presencas: [...(e.presencas ?? []).filter((p) => p.usuario_id !== usuarioId), respostas[e.id]] }
    : e);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState<string | null>(null);
  const [mapa, setMapa] = useState<EventoComGrupo | null>(null);

  async function responder(evento: EventoComGrupo, status: "vou" | "nao_vou") {
    setErro(""); setSalvando(evento.id);
    try {
      const supabase = createClient();
      const anterior = evento.presencas?.find((p) => p.usuario_id === usuarioId);
      const { data, error } = anterior
        ? await supabase.from("presencas").update({ status }).eq("id", anterior.id).select().single()
        : await supabase.from("presencas").insert({ evento_id: evento.id, usuario_id: usuarioId, status }).select().single();
      if (error || !data) { setErro(error?.message ?? "Não foi possível salvar sua resposta."); return; }
      setRespostas((atuais) => ({ ...atuais, [evento.id]: data as Presenca }));
      onAtualizar?.();
    } catch { setErro("Não foi possível salvar sua resposta. Verifique a conexão e tente novamente."); }
    finally { setSalvando(null); }
  }

  async function excluir(id: string) {
    if (!window.confirm("Excluir este evento? Essa ação não pode ser desfeita.")) return;
    const { error } = await createClient().from("eventos").delete().eq("id", id);
    if (error) { setErro(error.message); return; }
    setExcluidos((atuais) => [...atuais, id]); onAtualizar?.();
  }

  if (!itens.length) return <EmptyState titulo={mensagemVazia} icone={<CalendarClock size={26} />} />;

  return <div className="space-y-3">
    {erro && <Erro mensagem={erro} />}
    {itens.map((evento) => {
      const [, mes, dia] = evento.data_evento.split("-");
      const vou = evento.presencas?.filter((p) => p.status === "vou").length ?? 0;
      const naoVou = evento.presencas?.filter((p) => p.status === "nao_vou").length ?? 0;
      const minha = evento.presencas?.find((p) => p.usuario_id === usuarioId);
      const temMapa = evento.latitude != null && evento.longitude != null;
      const organizador = podeGerenciar || evento.criador_id === usuarioId;
      const encerrado = historico || eventoEncerrado(evento);
      return <CartaoEvento key={evento.id} evento={evento} recolhivel={recolhivel} encerrado={encerrado} minha={minha}>
        <div className="flex gap-4">
          {!recolhivel && <div className={`flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl ${encerrado ? "bg-soft text-muted" : "bg-primary/10 text-primary"}`}>
            <span className="font-display text-2xl font-extrabold leading-none">{dia}</span>
            <span className="text-[10px] font-bold tracking-wider">{MESES_CURTOS[Number(mes) - 1]}</span>
          </div>}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-start justify-between gap-2">
              {!recolhivel && <div><h3 className="break-words font-display text-lg font-bold text-ink">{evento.nome}</h3><p className="text-xs font-medium text-muted">{formatarData(evento.data_evento)} · {formatarHora(evento.hora_evento)}</p></div>}
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {mostrarGrupo && evento.grupos && <Link href={`/grupos/${evento.grupos.id}`} className="chip bg-soft text-muted hover:text-primary"><Users size={12} />{evento.grupos.nome}</Link>}
                {encerrado ? !recolhivel && <span className="chip bg-soft text-muted">Realizado</span> : organizador && <>
                  <Link href={`/grupos/${evento.grupo_id}/eventos/${evento.id}/editar`} aria-label="Editar evento" className="inline-flex items-center gap-1 rounded-lg p-2 text-xs font-semibold text-muted hover:bg-soft hover:text-primary"><Pencil size={15} />{recolhivel && "Editar evento"}</Link>
                  <button onClick={() => excluir(evento.id)} aria-label="Excluir evento" className="inline-flex items-center gap-1 rounded-lg p-2 text-xs font-semibold text-muted hover:bg-danger/10 hover:text-danger"><Trash2 size={15} />{recolhivel && "Excluir"}</button>
                </>}
              </div>
            </div>
            {evento.descricao && <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted">{evento.descricao}</p>}
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
              {evento.local_evento ? <EnderecoResumo texto={evento.local_evento} /> : <span>Local não informado</span>}
              {temMapa && <button onClick={() => setMapa(evento)} className="font-semibold text-primary hover:underline">Ver no mapa</button>}
              <span className="inline-flex items-center gap-1"><Check size={14} className="text-success" />{vou} {encerrado ? (vou === 1 ? "confirmação registrada" : "confirmações registradas") : (vou === 1 ? "confirmado" : "confirmados")}</span>
              {!encerrado && naoVou > 0 && <span className="inline-flex items-center gap-1"><X size={14} className="text-danger" />{naoVou} {naoVou === 1 ? "recusou" : "recusaram"}</span>}
            </div>
            {!encerrado && <>
              <div className="mt-4 flex flex-wrap gap-2">
                <button disabled={salvando === evento.id} onClick={() => responder(evento, "vou")} className={`btn px-3 py-2 text-xs ${minha?.status === "vou" ? "bg-success text-white" : "border border-success/40 text-success hover:bg-success/10"}`}><Check size={15} />{minha?.status === "vou" ? "Você vai!" : "Vou!"}</button>
                <button disabled={salvando === evento.id} onClick={() => responder(evento, "nao_vou")} className={`btn px-3 py-2 text-xs ${minha?.status === "nao_vou" ? "bg-danger text-white" : "border border-danger/40 text-danger hover:bg-danger/10"}`}><X size={15} />{minha?.status === "nao_vou" ? "Você não vai" : "Não vou"}</button>
              </div>
              <EventoAcoes evento={evento} grupo={evento.grupos} />
              <EventoItens eventoId={evento.id} usuarioId={usuarioId} podeGerenciar={podeGerenciar} />
            </>}
            <ProBanner eventoId={evento.id} podeEditar={organizador} />
            {/* Histórico bloqueia RSVP/edição, mas mantém quitação e conferência de pagamentos. */}
            <PagamentoEvento key={`${evento.id}-${usuarioId}`} eventoId={evento.id} usuarioId={usuarioId} />
            {!encerrado && <><CheckinEvento eventoId={evento.id} usuarioId={usuarioId} organizador={organizador} /><LembreteEvento eventoId={evento.id} usuarioId={usuarioId} /></>}
          </div>
        </div>
      </CartaoEvento>;
    })}
    {mapa && <MapaModal titulo={mapa.nome} latitude={mapa.latitude!} longitude={mapa.longitude!} onFechar={() => setMapa(null)} />}
  </div>;
}
