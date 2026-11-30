"use client";

import { useId, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Wallet } from "lucide-react";
import { Erro } from "@/components/ui";
import { copiarTexto } from "@/lib/convites";
import { formatarDataHora } from "@/lib/format";
import { formatarReais, gerarPixCopiaCola } from "@/lib/pagamentos";
import { createClient } from "@/lib/supabase/client";
import type { EventoPagamento, EventoPagamentoConfig } from "@/lib/types";

const ROTULOS = { informado: "Aguardando conferência", confirmado: "Recebimento confirmado manualmente", recusado: "Não confirmado — confira o motivo" };
type Historico = { id: number; status: EventoPagamento["status"]; criado_em: string; observacao: string | null };

export function PagamentoEvento({ eventoId, usuarioId }: { eventoId: string; usuarioId: string }) {
  const id = useId();
  const [aberto, setAberto] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [dados, setDados] = useState<{ config: EventoPagamentoConfig | null; meu: EventoPagamento | null; admin: boolean; lista: EventoPagamento[]; mais: boolean; pagina: number } | null>(null);
  const [forma, setForma] = useState<"pix" | "dinheiro" | null>(null);
  const [motivos, setMotivos] = useState<Record<string, string>>({});
  const [historicos, setHistoricos] = useState<Record<string, Historico[]>>({});

  async function carregar(pagina = 0) {
    setCarregando(true);
    setErro("");
    try {
      const sb = createClient();
      const [config, meu, permissao] = await Promise.all([
        sb.from("evento_pagamento_config").select("*").eq("evento_id", eventoId).maybeSingle(),
        sb.from("evento_pagamentos").select("*").eq("evento_id", eventoId).eq("usuario_id", usuarioId).maybeSingle(),
        sb.rpc("pode_gerenciar_pagamento", { p_evento: eventoId }),
      ]);
      if (config.error || meu.error || permissao.error) throw new Error("Não foi possível carregar os pagamentos. Tente atualizar.");
      let lista: EventoPagamento[] = [];
      if (permissao.data) {
        const r = await sb.from("evento_pagamentos").select("*, profiles!evento_pagamentos_usuario_id_fkey(nome, tag)")
          .eq("evento_id", eventoId).order("informado_em", { ascending: false }).order("id").range(pagina * 50, pagina * 50 + 50);
        if (r.error) throw new Error("Não foi possível carregar os registros para conferência.");
        lista = r.data as unknown as EventoPagamento[];
      }
      setDados({ config: config.data, meu: meu.data, admin: !!permissao.data, lista: lista.slice(0, 50), mais: lista.length > 50, pagina });
    } catch (e) {
      setDados(null); // não conservar status financeiro antigo após falha de atualização
      setErro(e instanceof Error ? e.message : "Falha de conexão. Tente novamente.");
    } finally { setCarregando(false); }
  }

  async function informar() {
    if (!dados?.config) return;
    if (!window.confirm(selecionada === "pix"
      ? "Você já concluiu o PIX no seu banco? Esta declaração ainda será conferida pelo organizador."
      : "Você já entregou o dinheiro ao organizador? Ele ainda precisará confirmar o recebimento.")) return;
    setOcupado(true); setErro(""); setAviso("");
    try {
      const { error } = await createClient().rpc("informar_pagamento_evento", { p_evento: eventoId, p_forma: selecionada, p_versao: dados.config.versao });
      if (error) throw error;
      setAviso("Pagamento informado. Aguarde a conferência do organizador.");
      setHistoricos({});
      await carregar();
    } catch (e) { setErro(e instanceof Error ? e.message : (e as { message?: string })?.message ?? "Não foi possível informar o pagamento."); }
    finally { setOcupado(false); }
  }

  async function revisar(pagamento: EventoPagamento, confirmar: boolean) {
    const observacao = motivos[pagamento.id]?.trim() || null;
    if (!confirmar && !observacao) { setErro("Preencha o motivo antes de recusar ou corrigir uma confirmação."); return; }
    if (!window.confirm(confirmar ? "Você conferiu o valor e o recebimento no banco ou em dinheiro?" : "Registrar esta recusa/correção no histórico? Isso NÃO faz estorno no banco.")) return;
    setOcupado(true); setErro(""); setAviso("");
    try {
      const { error } = await createClient().rpc("revisar_pagamento_evento", { p_pagamento: pagamento.id, p_confirmar: confirmar, p_versao: pagamento.versao, p_observacao: observacao });
      if (error) throw error;
      setAviso(confirmar ? "Recebimento confirmado manualmente." : "Recusa/correção registrada. Nenhum estorno foi realizado.");
      setHistoricos({});
      await carregar(dados?.pagina ?? 0);
    } catch (e) { setErro((e as { message?: string })?.message ?? "Não foi possível registrar a conferência."); }
    finally { setOcupado(false); }
  }

  async function verHistorico(pagamentoId: string) {
    setOcupado(true); setErro("");
    try {
      const { data, error } = await createClient().from("evento_pagamento_historico")
        .select("id,status,criado_em,observacao").eq("pagamento_id", pagamentoId).order("id", { ascending: false }).limit(50);
      if (error) throw error;
      setHistoricos((h) => ({ ...h, [pagamentoId]: data as Historico[] }));
    } catch { setErro("Não foi possível carregar o histórico."); }
    finally { setOcupado(false); }
  }

  const config = dados?.config;
  const selecionada = forma && ((forma === "pix" && config?.aceita_pix) || (forma === "dinheiro" && config?.aceita_dinheiro))
    ? forma : (config?.aceita_pix ? "pix" : "dinheiro");
  let codigo = "", erroPix = "";
  if (config?.aceita_pix) {
    try { codigo = gerarPixCopiaCola(config); }
    catch { erroPix = "Dados PIX inválidos. Não pague por este código; contate o organizador."; }
  }
  const bloqueado = ocupado || carregando;
  return <section className="mt-3 space-y-3 border-t border-line pt-3">
    <button type="button" className="inline-flex items-center gap-2 text-sm font-semibold text-primary" aria-expanded={aberto} aria-controls={id}
      onClick={() => { setAberto(!aberto); if (!aberto && !dados && !carregando) void carregar(); }}>
      <Wallet size={16} /> Pagamento do evento
    </button>
    {aberto && <div id={id} className="space-y-3 rounded-xl bg-soft/40 p-3">
      <p className="text-xs text-muted">Pagamento manual, separado da presença e do check-in. O BORA não movimenta dinheiro, não consulta seu banco e não faz estornos.</p>
      {erro && <Erro mensagem={erro} />}
      {aviso && <p role="status" className="text-sm text-ink">{aviso}</p>}
      <button type="button" disabled={bloqueado} onClick={() => void carregar(dados?.pagina ?? 0)} className="text-xs font-semibold text-primary">{carregando ? "Carregando..." : "Atualizar pagamentos"}</button>
      {dados && !config && <p className="text-sm text-muted">Sem cobrança cadastrada pelo organizador.</p>}
      {config && <>
        <p className="font-semibold text-ink">{formatarReais(config.valor_centavos)} por participante</p>
        <p className="text-xs text-muted">Aceita: {[config.aceita_pix && "PIX", config.aceita_dinheiro && "dinheiro"].filter(Boolean).join(" e ")}.</p>
        {config.aceita_pix && <details>
          <summary className="cursor-pointer text-sm font-semibold text-primary">Ver PIX — QR e Copia e Cola</summary>
          <div className="mt-3 space-y-2">
            {erroPix ? <Erro mensagem={erroPix} /> : <>
              <div className="inline-block max-w-full rounded-lg bg-white p-3"><QRCodeSVG className="h-auto max-w-full" value={codigo} size={180} title="QR de pagamento PIX — não é QR de check-in" /></div>
              <p className="break-all text-xs text-ink">Chave: {config.pix_chave}</p>
              <p className="text-xs text-muted">Recebedor informado: {config.pix_nome} · {config.pix_cidade}</p>
              <label className="label" htmlFor={`${id}-codigo`}>PIX Copia e Cola</label>
              <textarea id={`${id}-codigo`} readOnly value={codigo} rows={3} className="input text-xs" />
              <button type="button" className="btn-secondary text-xs" disabled={bloqueado} onClick={async () => {
                setAviso(await copiarTexto(codigo) ? "Código PIX copiado. Abra seu banco para pagar." : "Não foi possível copiar. Selecione o código acima e copie manualmente.");
              }}>Copiar PIX</button>
              <p className="text-xs font-semibold text-ink">Confira o destinatário e o valor no banco antes de concluir. Copiar ou escanear não confirma pagamento.</p>
            </>}
          </div>
        </details>}
        {dados?.meu && <div className="space-y-1 text-sm" role="status">
          <p className="font-semibold">Seu pagamento: {ROTULOS[dados.meu.status]}</p>
          <p className="text-xs text-muted">{formatarReais(dados.meu.valor_centavos)} · {dados.meu.forma === "pix" ? "PIX" : "dinheiro"} · informado em {formatarDataHora(dados.meu.informado_em)}</p>
          {dados.meu.observacao && <p className="text-xs">Observação: {dados.meu.observacao}</p>}
          {dados.meu.status !== "recusado" && <p className="text-xs">Não pague novamente. Se informou por engano, fale com o organizador para corrigir.</p>}
        </div>}
        {(!dados?.meu || dados.meu.status === "recusado") && <fieldset disabled={bloqueado} className="space-y-2">
          <legend className="text-sm font-semibold">Como você pagou?</legend>
          <div className="flex gap-4 text-sm">
            {config.aceita_pix && <label><input type="radio" name={`${id}-forma`} value="pix" checked={selecionada === "pix"} onChange={() => setForma("pix")} /> PIX</label>}
            {config.aceita_dinheiro && <label><input type="radio" name={`${id}-forma`} value="dinheiro" checked={selecionada === "dinheiro"} onChange={() => setForma("dinheiro")} /> Dinheiro</label>}
          </div>
          <button type="button" className="btn-primary text-xs" disabled={selecionada === "pix" && !!erroPix} onClick={() => void informar()}>
            {selecionada === "pix" ? "Já fiz o PIX — informar ao organizador" : "Já entreguei o dinheiro — informar"}
          </button>
          <p className="text-xs text-muted">Selecione apenas a forma que você usou, entre as aceitas pelo evento. Informe somente depois de pagar e aguarde a conferência manual.</p>
        </fieldset>}
        {dados?.admin && <div className="space-y-3 border-t border-line pt-3">
          <h4 className="font-semibold text-ink">Conferência do organizador</h4>
          <p className="text-xs text-muted">Confira o recebimento na conta ou em mãos antes de confirmar. Declaração do participante não é comprovante.</p>
          {!dados.lista.length && <p className="text-sm text-muted">Nenhum pagamento informado nesta página.</p>}
          {dados.lista.map((p) => <div key={p.id} className="space-y-2 rounded-lg border border-line p-3">
            <p className="text-sm font-semibold">{p.profiles ? `${p.profiles.nome} ${p.profiles.tag}` : "Participante"}</p>
            <p className="text-xs">{formatarReais(p.valor_centavos)} · {p.forma === "pix" ? "PIX" : "dinheiro"} · {ROTULOS[p.status]}</p>
            {p.observacao && <p className="text-xs">Última observação: {p.observacao}</p>}
            <label className="label" htmlFor={`${id}-${p.id}`}>Observação / motivo (obrigatório para recusa ou correção)</label>
            <input id={`${id}-${p.id}`} className="input text-xs" maxLength={300} value={motivos[p.id] ?? ""} onChange={(e) => setMotivos((m) => ({ ...m, [p.id]: e.target.value }))} />
            <div className="flex flex-wrap gap-2">
              {p.status !== "confirmado" && <button type="button" disabled={bloqueado} className="btn-primary text-xs" onClick={() => void revisar(p, true)}>Confirmar recebimento</button>}
              {p.status !== "recusado" && <button type="button" disabled={bloqueado} className="btn-secondary text-xs" onClick={() => void revisar(p, false)}>{p.status === "confirmado" ? "Corrigir confirmação" : "Não recebi / recusar"}</button>}
              <button type="button" disabled={bloqueado} className="text-xs font-semibold text-primary" onClick={() => void verHistorico(p.id)}>Ver histórico</button>
            </div>
            {historicos[p.id] && <ul className="space-y-1 text-xs text-muted" aria-label="Últimas 50 alterações">{historicos[p.id].map((h) => <li key={h.id}>{formatarDataHora(h.criado_em)} · {ROTULOS[h.status]}{h.observacao ? ` — ${h.observacao}` : ""}</li>)}</ul>}
          </div>)}
          <div className="flex items-center gap-3 text-xs">
            <button type="button" disabled={bloqueado || dados.pagina === 0} onClick={() => void carregar(dados.pagina - 1)} className="btn-secondary text-xs">Anterior</button>
            <span>Página {dados.pagina + 1} · até 50 registros</span>
            <button type="button" disabled={bloqueado || !dados.mais} onClick={() => void carregar(dados.pagina + 1)} className="btn-secondary text-xs">Próxima</button>
          </div>
        </div>}
      </>}
    </div>}
  </section>;
}
