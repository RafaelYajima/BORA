"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CalendarDays, CalendarPlus, Check, ChevronDown, Copy, Eye, EyeOff, MessageCircle, Pencil, RefreshCw, Share2, Shield, Trash2, Trophy, Vote, UserMinus, UserPlus, Users } from "lucide-react";
import { ProBanner } from "@/components/pro-banner";
import { ChatGrupo } from "@/components/chat";
import { EnquetesGrupo } from "@/components/enquetes-grupo";
import { ListaEventos } from "@/components/eventos-lista";
import { MissaoAdaptativa } from "@/components/missao-adaptativa";
import { RankingGrupo } from "@/components/ranking-grupo";
import { Avatar, Erro, PageHeader } from "@/components/ui";
import { eventoEncerrado } from "@/lib/format";
import { gerarCodigoGrupo } from "@/lib/codigo";
import type { SinaisEngajamento } from "@/lib/gamificacao-adaptativa";
import { rankingPorResumo, type ResumoEngajamento } from "@/lib/pontuacao";
import { compartilharOuCopiar, copiarTexto, linkWhatsapp, textoConviteGrupo } from "@/lib/convites";
import { createClient } from "@/lib/supabase/client";
import type { EventoComGrupo, Grupo, MembroComPerfil, Mensagem, Profile } from "@/lib/types";

export function GrupoView({
  grupo,
  membroAtual,
  membros: membrosIniciais,
  eventos,
  mensagens,
  perfis: perfisIniciais,
  resumo,
  usuarioId,
  onRecarregar,
}: {
  grupo: Grupo;
  membroAtual: { is_admin: boolean; status: string };
  membros: MembroComPerfil[];
  eventos: EventoComGrupo[];
  mensagens: Mensagem[];
  perfis: Record<string, Profile>;
  resumo: ResumoEngajamento[];
  usuarioId: string;
  onRecarregar: () => void;
}) {
  const router = useRouter();
  const admin = membroAtual.is_admin;
  const [codigo, setCodigo] = useState(grupo.codigo);
  const [mostrarCodigo, setMostrarCodigo] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const [avisoConvite, setAvisoConvite] = useState("");
  const [erro, setErro] = useState("");
  const membros = membrosIniciais;
  const perfis = perfisIniciais;
  const [secao, setSecao] = useState("eventos");
  const [visitadas, setVisitadas] = useState<Record<string, boolean>>({ eventos: true });
  function abrirSecao(id: string) {
    setSecao(id);
    setVisitadas((atuais) => ({ ...atuais, [id]: true }));
  }
  const [aba, setAba] = useState<"proximos" | "historico">("proximos");

  const proximos = eventos.filter((e) => !eventoEncerrado(e));
  const historico = eventos.filter((e) => eventoEncerrado(e));

  async function alterarMembro(membroId: string, patch: { is_admin?: boolean; status?: "ativo" | "banido" }) {
    const { error } = await createClient().from("grupo_membros").update(patch).eq("id", membroId);
    if (error) {
      setErro(error.message);
      return;
    }
    onRecarregar();
  }

  async function removerMembro(membroId: string, mensagem: string) {
    if (!window.confirm(mensagem)) return;
    const { error } = await createClient().from("grupo_membros").delete().eq("id", membroId);
    if (error) setErro(error.message);
    else {
      onRecarregar();
    }
  }

  async function excluirGrupo() {
    if (!window.confirm("Excluir o grupo e todos os eventos e mensagens dele? Essa ação não pode ser desfeita.")) return;
    const { error } = await createClient().from("grupos").delete().eq("id", grupo.id);
    if (error) return setErro(error.message);
    router.push("/dashboard");
  }

  async function sair() {
    if (!window.confirm("Deseja sair deste grupo?")) return;
    if (!membroId) return;
    const { error } = await createClient().from("grupo_membros").delete().eq("id", membroId);
    if (error) return setErro(error.message);
    router.push("/dashboard");
  }

  // O id do membro atual não vem no objeto mínimo; buscamos na lista carregada.
  const membroId = membros.find((m) => m.usuario_id === usuarioId)?.id;

  async function regenerarCodigo() {
    if (!window.confirm("Gerar um novo código? O código antigo deixará de funcionar.")) return;
    const novo = gerarCodigoGrupo();
    const { error } = await createClient().from("grupos").update({ codigo: novo }).eq("id", grupo.id);
    if (error) return setErro(error.message);
    setCodigo(novo);
  }

  async function copiarCodigo() {
    if (!(await copiarTexto(codigo))) {
      setErro("Não foi possível copiar o código. Selecione e copie manualmente.");
      return;
    }
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }

  function textoConvite() {
    const origem = typeof window === "undefined" ? "" : window.location.origin;
    return textoConviteGrupo(grupo.nome, codigo, origem);
  }

  async function compartilharConvite() {
    const resultado = await compartilharOuCopiar(textoConvite(), `Convite para ${grupo.nome}`);
    setAvisoConvite(
      resultado === "compartilhado"
        ? "Convite compartilhado!"
        : resultado === "copiado"
          ? "Link de convite copiado!"
          : "Não foi possível copiar. Tente o WhatsApp.",
    );
  }

  function convidarWhatsapp() {
    window.open(linkWhatsapp(textoConvite()), "_blank", "noopener,noreferrer");
  }

  const ativos = membros.filter((m) => m.status === "ativo");
  const banidos = membros.filter((m) => m.status === "banido");
  const ranking = useMemo(() => rankingPorResumo(resumo.filter((r) => ativos.some((m) => m.usuario_id === r.usuario_id))), [resumo, ativos]);
  const meuRegistro = ranking.find((item) => item.usuarioId === usuarioId);
  const minhaEntrada = membros.find((m) => m.usuario_id === usuarioId);
  const sinais = useMemo<SinaisEngajamento>(() => ({
    eventos_criados: meuRegistro?.eventosCriados ?? 0,
    presencas_confirmadas: meuRegistro?.presencasConfirmadas ?? 0,
    presencas_antecipadas: meuRegistro?.presencasAntecipadas ?? 0,
    mensagens: meuRegistro?.mensagens ?? 0,
    membroDesde: minhaEntrada?.criado_em ?? grupo.criado_em,
    totalEventosGrupo: eventos.length,
    isAdmin: admin,
  }), [
    admin,
    eventos.length,
    grupo.criado_em,
    minhaEntrada?.criado_em,
    meuRegistro?.eventosCriados,
    meuRegistro?.presencasConfirmadas,
    meuRegistro?.presencasAntecipadas,
    meuRegistro?.mensagens,
  ]);

  return (
    <>
      <div className="[&>header]:mb-5">
      <PageHeader
        titulo={grupo.nome}
        subtitulo={grupo.descricao ?? "Grupo sem descrição"}
        voltar={{ href: "/grupos", label: "Meus grupos" }}
        acoes={
          <>
            <button onClick={() => setMostrarCodigo(!mostrarCodigo)} className="btn-secondary">
              {mostrarCodigo ? <EyeOff size={16} /> : <Eye size={16} />} Código
            </button>
            {admin && (
              <details className="relative">
                <summary className="btn-secondary cursor-pointer list-none [&::-webkit-details-marker]:hidden"><Pencil size={16} /> Gerenciar <ChevronDown size={14} /></summary>
                <div className="absolute right-0 z-20 mt-2 w-48 space-y-1 rounded-xl border border-line bg-surface p-2 shadow-lg">
                  <Link href={`/grupos/${grupo.id}/editar`} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-ink hover:bg-soft"><Pencil size={15} /> Editar grupo</Link>
                  <button onClick={excluirGrupo} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-danger hover:bg-danger/10"><Trash2 size={15} /> Excluir grupo</button>
                </div>
              </details>
            )}
            {!admin && <button onClick={sair} className="btn-danger">Sair do grupo</button>}
          </>
        }
      />
      </div>

      <ProBanner grupoId={grupo.id} podeEditar={admin} />
      {mostrarCodigo && (
        <div className="card mb-6 flex flex-wrap items-center justify-between gap-3 border-primary/30 bg-primary/5 p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Código para entrar</p>
            <p className="font-display text-2xl font-bold tracking-[0.3em] text-primary">{codigo}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={copiarCodigo} className="btn-secondary"><Copy size={15} /> {copiado ? "Copiado!" : "Copiar"}</button>
            <button onClick={compartilharConvite} className="btn-secondary"><Share2 size={15} /> Compartilhar</button>
            <button onClick={convidarWhatsapp} className="btn-secondary"><MessageCircle size={15} /> WhatsApp</button>
            {admin && <button onClick={regenerarCodigo} className="btn-secondary"><RefreshCw size={15} /> Novo código</button>}
          </div>
          {avisoConvite && <p className="mt-2 text-xs font-medium text-success">{avisoConvite}</p>}
        </div>
      )}

      {erro && <div className="mb-5"><Erro mensagem={erro} /></div>}

      <nav aria-label="Seções do grupo" className="mb-6 grid grid-cols-5 gap-1 rounded-2xl border border-line bg-surface p-1.5">
        {[
          { id: "eventos", nome: "Eventos", icone: CalendarDays, total: proximos.length },
          { id: "mural", nome: "Mural", icone: MessageCircle },
          { id: "enquetes", nome: "Enquetes", icone: Vote },
          { id: "pessoas", nome: "Pessoas", icone: Users, total: ativos.length },
          { id: "atividade", nome: "Atividade", icone: Trophy },
        ].map(({ id, nome, icone: Icone, total }) => <button key={id} id={`grupo-secao-${id}`} type="button"
          aria-pressed={secao === id} aria-controls={`grupo-painel-${id}`} onClick={() => abrirSecao(id)}
          className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2.5 text-[11px] font-semibold sm:flex-row sm:gap-1.5 sm:px-2 sm:py-3 transition-colors focus-visible:outline-2 focus-visible:outline-primary sm:text-sm ${secao === id ? "bg-primary/10 text-primary" : "text-muted hover:bg-soft hover:text-ink"}`}>
          <Icone size={16} className="shrink-0" aria-hidden="true" />{nome}
          {total !== undefined && <span className="hidden rounded-md bg-soft px-1.5 py-0.5 text-[10px] sm:inline">{total}</span>}
        </button>)}
      </nav>

      <section id="grupo-painel-eventos" aria-labelledby="grupo-secao-eventos" hidden={secao !== "eventos"}>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="section-title">Encontros do grupo</h2><p className="mt-1 hidden text-sm text-muted sm:block">Escolha um evento para ver os detalhes e participar.</p></div>
          <Link href={`/grupos/${grupo.id}/eventos/novo`} className="btn-primary px-3 text-xs sm:px-4 sm:text-sm"><CalendarPlus size={16} /> Novo evento</Link>
        </div>
        <div className="mb-4 inline-flex gap-1 rounded-xl bg-soft p-1" role="group" aria-label="Período dos eventos">
          <button type="button" aria-pressed={aba === "proximos"} onClick={() => setAba("proximos")} className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${aba === "proximos" ? "bg-surface text-primary shadow-sm" : "text-muted"}`}>Próximos ({proximos.length})</button>
          <button type="button" aria-pressed={aba === "historico"} onClick={() => setAba("historico")} className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${aba === "historico" ? "bg-surface text-primary shadow-sm" : "text-muted"}`}>Histórico ({historico.length})</button>
        </div>
        <ListaEventos key={aba} eventos={aba === "proximos" ? proximos : historico} usuarioId={usuarioId}
          podeGerenciar={admin} historico={aba === "historico"} recolhivel onAtualizar={onRecarregar}
          mensagemVazia={aba === "proximos" ? "Nenhum evento próximo. Que tal agendar um?" : "Nenhum evento antigo por aqui."} />
      </section>

      <section id="grupo-painel-mural" aria-labelledby="grupo-secao-mural" hidden={secao !== "mural"}>
        {visitadas.mural && <ChatGrupo key={`chat-${grupo.id}`} grupoId={grupo.id} usuarioId={usuarioId}
          perfis={perfis} mensagens={mensagens} podeEnviar={admin || !grupo.chat_restrito} onAtualizar={onRecarregar} />}
      </section>
      <section id="grupo-painel-enquetes" aria-labelledby="grupo-secao-enquetes" hidden={secao !== "enquetes"}>
        {visitadas.enquetes && <EnquetesGrupo grupoId={grupo.id} usuarioId={usuarioId} isAdmin={admin} />}
      </section>
      <section id="grupo-painel-atividade" aria-labelledby="grupo-secao-atividade" hidden={secao !== "atividade"}>
        {visitadas.atividade && <>
          <div className="mb-5"><h2 className="section-title">Sua participação conta</h2><p className="mt-1 text-sm text-muted">Acompanhe missões, conquistas e o ranking do grupo.</p></div>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <MissaoAdaptativa grupoId={grupo.id} sinais={sinais} onRecarregar={onRecarregar} />
            <RankingGrupo ranking={ranking} perfis={perfis} usuarioId={usuarioId} />
          </div>
        </>}
      </section>
      <section id="grupo-painel-pessoas" aria-labelledby="grupo-secao-pessoas" hidden={secao !== "pessoas"}>
        {visitadas.pessoas && <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <section className="card p-5">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="section-title">Participantes</h3>
              <span className="chip bg-primary/10 text-primary"><Users size={12} /> {ativos.length}</span>
            </div>
            <ul className="space-y-3">
              {ativos.map((membro) => {
                const perfil = membro.profiles ?? perfis[membro.usuario_id];
                const souEu = membro.usuario_id === usuarioId;
                return (
                  <li key={membro.id} className="flex items-center gap-3">
                    <Avatar usuarioId={membro.usuario_id} nome={perfil?.nome ?? "?"} foto={perfil?.foto} tamanho={36} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{souEu ? "Você" : perfil?.nome ?? "Participante"} {membro.is_admin && <Shield size={12} className="inline text-primary" />}</p>
                      <p className="text-xs text-muted">{perfil?.tag ?? ""}{membro.is_admin ? " · Admin" : ""}</p>
                    </div>
                    {admin && !souEu && (
                      <div className="flex gap-0.5">
                        <button title={membro.is_admin ? "Remover admin" : "Tornar admin"} onClick={() => alterarMembro(membro.id, { is_admin: !membro.is_admin })} className="rounded-lg p-1.5 text-muted hover:bg-soft hover:text-primary">
                          <Shield size={15} />
                        </button>
                        <button title="Banir" onClick={() => alterarMembro(membro.id, { status: "banido", is_admin: false })} className="rounded-lg p-1.5 text-muted hover:bg-danger/10 hover:text-danger">
                          <UserMinus size={15} />
                        </button>
                        <button title="Expulsar" onClick={() => removerMembro(membro.id, `Expulsar ${perfil?.nome ?? "este usuário"} do grupo?`)} className="rounded-lg p-1.5 text-muted hover:bg-danger/10 hover:text-danger">
                          <Trash2 size={15} />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {banidos.length > 0 && admin && (
              <div className="mt-5 border-t border-line pt-4">
                <h4 className="mb-3 text-xs font-bold uppercase tracking-wide text-danger">Banidos</h4>
                <ul className="space-y-2">
                  {banidos.map((membro) => (
                    <li key={membro.id} className="flex items-center justify-between gap-2 text-sm">
                      <span className="truncate text-muted">{membro.profiles?.nome ?? "Participante"}</span>
                      <button onClick={() => alterarMembro(membro.id, { status: "ativo" })} className="inline-flex items-center gap-1 text-xs font-semibold text-success hover:underline">
                        <UserPlus size={13} /> Desbanir
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>

          <div className="card bg-gradient-to-br from-primary/10 to-cyan-400/10 p-5">
            <h3 className="font-display font-bold text-ink">Convidar amigos</h3>
            <p className="mt-1 text-sm text-muted">Compartilhe o código do grupo para que outras pessoas entrem.</p>
            <button onClick={() => setMostrarCodigo(true)} className="mt-3 inline-flex items-center gap-1 text-sm font-bold text-primary hover:underline">
              <Check size={15} /> Ver código de convite
            </button>
          </div>
        </div>}
      </section>
    </>
  );
}
