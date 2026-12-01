"use client";
import { useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { usePro } from "@/components/pro-provider";
import { Avatar } from "@/components/ui";
import { BORDAS_PRO, TEMAS_PRO, proVigente, type PreferenciasPro } from "@/lib/pro";
import { enviarMidiaPro } from "@/lib/pro-media";
import { createClient } from "@/lib/supabase/client";

export function ProEditor() {
  const { userId, perfil } = useAuth();
  const pro = usePro();
  const [rascunho, setRascunho] = useState<PreferenciasPro | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const visual = pro?.visuais[userId];
  const ativo = proVigente(visual, pro?.agora);
  const escolhas = rascunho ?? pro?.preferencias ?? { tema: "padrao", borda: "nenhuma", gif_path: null };

  async function salvar(p = escolhas) {
    const r = await createClient().rpc("salvar_visual_pro", { p_tema: p.tema, p_borda: p.borda, p_gif: p.gif_path });
    if (r.error) throw new Error(r.error.message);
    setRascunho(p);
    await pro?.atualizar();
  }
  async function executar(fn: () => Promise<unknown>) {
    setOcupado(true); setMensagem("");
    try { await fn(); setMensagem("Personalização salva. Seu avatar também aparece assim no chat e na lista de membros."); }
    catch (e) { setMensagem(e instanceof Error ? e.message : "Não foi possível salvar."); }
    finally { setOcupado(false); }
  }
  return <section className="card space-y-5 p-5 sm:p-7" id="personalizar">
    <div><h2 className="section-title">Seu estúdio PRO</h2><p className="mt-1 text-sm text-muted">Experimente cores e bordas aqui. A prévia não ativa PRO nem altera sua conta sem um acesso válido.</p></div>
    <div className="rounded-xl bg-soft p-5" data-pro-tema={escolhas.tema}>
      <div className="flex items-center gap-4">
        <Avatar nome={perfil.nome} foto={perfil.foto} tamanho={64} visualPreview={{ usuario_id: userId, ativo: true,
          fim: visual?.fim ?? "2099-01-01T00:00:00Z", sequencia_desde: visual?.sequencia_desde ?? null,
          tema: escolhas.tema, borda: escolhas.borda, gif_path: escolhas.gif_path, gifUrl: visual?.gifUrl }} />
        <div><p className="font-semibold text-ink">{perfil.nome}</p><p className="text-xs text-muted">Prévia local · perfil e chat</p><span className="mt-2 inline-flex rounded-lg px-3 py-1 text-xs font-semibold text-white" style={{ background: TEMAS_PRO.find((t) => t.id === escolhas.tema)?.fundo }}>Seu estilo no BORA</span></div>
      </div>
    </div>
    <fieldset disabled={ocupado}><legend className="label">Paleta do aplicativo</legend><div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {TEMAS_PRO.map((t) => <label key={t.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border p-3 text-xs ${escolhas.tema === t.id ? "border-primary bg-primary/5" : "border-line"}`}>
        <input type="radio" name="pro-tema" value={t.id} checked={escolhas.tema === t.id} onChange={() => setRascunho({ ...escolhas, tema: t.id })} />
        <span className="h-6 w-6 shrink-0 rounded-full" style={{ background: t.fundo }} aria-hidden="true" />{t.nome}
      </label>)}
    </div></fieldset>
    <fieldset disabled={ocupado}><legend className="label">Borda do avatar</legend><div className="flex flex-wrap gap-2">
      {BORDAS_PRO.map((b) => <label key={b.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-xs">
        <input type="radio" name="pro-borda" value={b.id} checked={escolhas.borda === b.id} onChange={() => setRascunho({ ...escolhas, borda: b.id })} />{b.nome}
      </label>)}
    </div></fieldset>
    <p className="text-xs text-muted">As bordas deste catálogo estão incluídas no PRO. Bordas avulsas pagas são uma proposta futura, não estão à venda.</p>
    <button type="button" disabled={ocupado || !ativo} className="btn-primary" onClick={() => void executar(() => salvar())}>{ocupado ? "Salvando..." : "Salvar tema e borda"}</button>
    {!ativo && <p className="text-sm text-muted">Salvar e enviar GIF exigem PRO ativo concedido pelo serviço. Nesta etapa não há contratação nem cobrança.</p>}
    <fieldset disabled={ocupado || !ativo} className="space-y-2 border-t border-line pt-4">
      <legend className="label">GIF do perfil</legend>
      <label className="label" htmlFor="pro-gif">Enviar GIF (até 2 MB, 512 × 512 pixels)</label>
      <input id="pro-gif" type="file" accept="image/gif" className="input" onChange={(e) => {
        const arquivo = e.target.files?.[0]; e.target.value = "";
        if (arquivo) void executar(() => enviarMidiaPro(arquivo, "gif", userId, (path) => salvar({ ...escolhas, gif_path: path })));
      }} />
      {escolhas.gif_path && <button type="button" className="btn-secondary text-xs" onClick={() => void executar(() => salvar({ ...escolhas, gif_path: null }))}>Usar apenas a foto estática</button>}
      <p className="text-xs text-muted">GIF separado da foto gratuita. Upload também salva as cores/borda selecionadas. Com movimento reduzido no dispositivo, mostramos a foto estática no lugar do GIF e desligamos a animação da borda. Não envie conteúdo sensível.</p>
    </fieldset>
    {mensagem && <p role="status" className="text-sm text-ink">{mensagem}</p>}
  </section>;
}
