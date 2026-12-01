"use client";
/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePro } from "@/components/pro-provider";
import { proVigente } from "@/lib/pro";
import { assinarMidiaPro, enviarMidiaPro } from "@/lib/pro-media";
import { createClient } from "@/lib/supabase/client";

type Banner = { url: string; fim: string; imagem_path: string };
export function ProBanner({ grupoId, eventoId, podeEditar = false }: { grupoId?: string; eventoId?: string; podeEditar?: boolean }) {
  const pro = usePro();
  const [banner, setBanner] = useState<Banner | null>(null);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [versao, setVersao] = useState(0);
  const [editor, setEditor] = useState(false);
  const habilitado = pro !== null;
  useEffect(() => {
    if (!habilitado) return;
    let ativo = true;
    async function carregar() {
      try {
        const r = await createClient().rpc("ler_banner_pro", { p_grupo: grupoId ?? null, p_evento: eventoId ?? null });
        if (r.error) throw r.error;
        const b = r.data?.[0] as { imagem_path: string; fim: string } | undefined;
        const novo = b ? { ...b, url: await assinarMidiaPro(b.imagem_path) } : null;
        if (ativo) { setBanner(novo); setErro(""); }
      } catch { if (ativo) { setBanner(null); setErro("Não foi possível carregar o banner PRO."); } }
    }
    void carregar();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void carregar(); }, 60000);
    window.addEventListener("focus", carregar);
    return () => { ativo = false; clearInterval(timer); window.removeEventListener("focus", carregar); };
  }, [grupoId, eventoId, versao, habilitado]);
  const ativo = proVigente(pro?.visuais[pro.usuarioId], pro?.agora);
  const visivel = banner && Date.parse(banner.fim) > (pro?.agora ?? Infinity);
  async function salvar(path: string | null) {
    const r = await createClient().rpc("salvar_banner_pro", { p_grupo: grupoId ?? null, p_evento: eventoId ?? null, p_imagem: path });
    if (r.error) throw new Error(r.error.message);
    setVersao((v) => v + 1);
  }
  async function executar(fn: () => Promise<unknown>) {
    setOcupado(true); setErro("");
    try { await fn(); }
    catch (e) { setErro(e instanceof Error ? e.message : "Não foi possível salvar o banner."); }
    finally { setOcupado(false); }
  }
  if (!visivel && !podeEditar) return null;
  return <section className="my-3 space-y-2" aria-label="Banner personalizado">
    {visivel && <img src={banner.url} alt={grupoId ? "Banner personalizado do grupo" : "Banner personalizado do evento"} className="h-36 w-full rounded-xl object-cover sm:h-48" loading="lazy" />}
    {podeEditar && <>
      <button type="button" className="text-xs font-semibold text-primary" aria-expanded={editor} onClick={() => setEditor(!editor)}>Personalizar banner · PRO</button>
      {editor && <div className="space-y-2 rounded-xl border border-line p-3">
        {ativo ? <label className="block text-xs text-muted">Imagem JPEG, PNG ou WebP até 5 MB. Prefira formato horizontal (ex.: 1600 × 500). O banner aparece para membros ativos do grupo.
          <input type="file" accept="image/jpeg,image/png,image/webp" disabled={ocupado} className="input mt-2 text-xs" onChange={(e) => {
            const arquivo = e.target.files?.[0]; e.target.value = "";
            if (arquivo) void executar(() => enviarMidiaPro(arquivo, "banner", pro?.usuarioId ?? "", salvar));
          }} />
        </label> : <p className="text-xs text-muted">Adicionar imagem exige PRO ativo e permissão de organização. <Link href="/pro" className="text-primary underline">Conhecer o PRO</Link></p>}
        <button type="button" disabled={ocupado} className="btn-secondary text-xs" onClick={() => void executar(() => salvar(null))}>Remover banner salvo</button>
        <p className="text-xs text-muted">O banner deixa de aparecer quando o acesso PRO do responsável vence ou quando ele perde a permissão de organizar. Remover continua permitido sem PRO.</p>
        {erro && <p role="alert" className="text-xs text-danger">{erro}</p>}
      </div>}
    </>}
  </section>;
}
