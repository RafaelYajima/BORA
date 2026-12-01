"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { proVigente, type AcessoPro, type PreferenciasPro, type VisualPro } from "@/lib/pro";

type ProContexto = { usuarioId: string; visuais: Record<string, VisualPro>; acesso: AcessoPro | null; preferencias: PreferenciasPro | null; carregando: boolean; erro: string; agora: number; registrar: (id: string) => () => void; atualizar: () => Promise<void> };
const Contexto = createContext<ProContexto | null>(null);
export const usePro = () => useContext(Contexto);

export function ProProvider({ usuarioId, children }: { usuarioId: string; children: React.ReactNode }) {
  const [visuais, setVisuais] = useState<Record<string, VisualPro>>({});
  const [acesso, setAcesso] = useState<AcessoPro | null>(null);
  const [preferencias, setPreferencias] = useState<PreferenciasPro | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [agora, setAgora] = useState(() => Date.now());
  const ids = useRef(new Map<string, number>());
  const agendado = useRef<ReturnType<typeof setTimeout> | null>(null);
  const montado = useRef(false);
  const versao = useRef(0);

  const atualizar = useCallback(async () => {
    const turno = ++versao.current;
    try {
      const sb = createClient();
      const [a, p] = await Promise.all([
        sb.from("pro_acessos").select("inicio,fim,sequencia_desde,ciclo").eq("usuario_id", usuarioId).maybeSingle(),
        sb.from("pro_visuais").select("tema,borda,gif_path").eq("usuario_id", usuarioId).maybeSingle(),
      ]);
      if (a.error || p.error) throw new Error("Personalizações PRO indisponíveis. Tente atualizar; nenhum acesso foi liberado.");
      const lista = Array.from(new Set([usuarioId, ...ids.current.keys()]));
      const novos: Record<string, VisualPro> = {};
      for (let i = 0; i < lista.length; i += 100) {
        const r = await sb.rpc("ler_visuais_pro", { p_usuarios: lista.slice(i, i + 100) });
        if (r.error) throw new Error("Não foi possível conferir os visuais PRO.");
        await Promise.all(((r.data ?? []) as VisualPro[]).map(async (v) => {
          let gifUrl: string | null = null;
          if (v.gif_path && proVigente(v)) {
            const assinado = await sb.storage.from("pro-media").createSignedUrl(v.gif_path, 90);
            if (!assinado.error) gifUrl = assinado.data.signedUrl;
          }
          novos[v.usuario_id] = { ...v, gifUrl };
        }));
      }
      if (!montado.current || turno !== versao.current) return;
      setAcesso(a.data); setPreferencias(p.data); setVisuais(novos); setErro(""); setAgora(Date.now());
    } catch (e) {
      if (!montado.current || turno !== versao.current) return;
      setVisuais({}); setErro(e instanceof Error ? e.message : "Falha ao carregar PRO.");
    } finally { if (montado.current && turno === versao.current) setCarregando(false); }
  }, [usuarioId]);

  const registrar = useCallback((id: string) => {
    ids.current.set(id, (ids.current.get(id) ?? 0) + 1);
    if (!agendado.current) agendado.current = setTimeout(() => { agendado.current = null; void atualizar(); }, 80);
    return () => {
      const n = (ids.current.get(id) ?? 1) - 1;
      if (n) ids.current.set(id, n); else ids.current.delete(id);
    };
  }, [atualizar]);

  useEffect(() => {
    montado.current = true;
    const inicial = setTimeout(() => { void atualizar(); }, 0);
    const timer = setInterval(() => { setAgora(Date.now()); if (document.visibilityState === "visible") void atualizar(); }, 60000);
    const foco = () => { setAgora(Date.now()); void atualizar(); };
    window.addEventListener("focus", foco);
    document.addEventListener("visibilitychange", foco);
    return () => { montado.current = false; clearTimeout(inicial); clearInterval(timer); if (agendado.current) clearTimeout(agendado.current); agendado.current = null; window.removeEventListener("focus", foco); document.removeEventListener("visibilitychange", foco); };
  }, [atualizar]);

  const visual = visuais[usuarioId];
  const tema = proVigente(visual, agora) ? visual.tema : "padrao";
  useEffect(() => {
    document.documentElement.dataset.proTema = tema;
    const restante = visual?.fim ? Date.parse(visual.fim) - Date.now() : 0;
    const timeout = restante > 0 && restante < 2147483647 ? setTimeout(() => { document.documentElement.dataset.proTema = "padrao"; setAgora(Date.now()); }, restante) : undefined;
    return () => { clearTimeout(timeout); delete document.documentElement.dataset.proTema; };
  }, [tema, visual?.fim]);

  return <Contexto.Provider value={{ usuarioId, visuais, acesso, preferencias, carregando, erro, agora, registrar, atualizar }}>{children}</Contexto.Provider>;
}

export function useVisualPro(usuarioId?: string) {
  const pro = usePro();
  const registrar = pro?.registrar;
  useEffect(() => { if (usuarioId && registrar) return registrar(usuarioId); }, [usuarioId, registrar]);
  const v = usuarioId ? pro?.visuais[usuarioId] : undefined;
  return v && proVigente(v, pro?.agora) ? v : undefined;
}
