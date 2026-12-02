"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Ticket } from "lucide-react";
import { Erro, PageHeader } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";

export function EntrarGrupoForm({ codigoInicial = "" }: { codigoInicial?: string }) {
  const router = useRouter();
  const [codigo, setCodigo] = useState(codigoInicial.trim().toUpperCase());
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(false);

  async function entrar(e: React.FormEvent) {
    e.preventDefault();
    setErro("");
    setCarregando(true);
    try {
      const supabase = createClient();
      const { data: sessao } = await supabase.auth.getUser();
      if (!sessao.user) {
        setErro("Sua sessão expirou. Entre novamente.");
        setCarregando(false);
        return;
      }
      // A validação do convite e a associação são uma única operação no banco.
      const { data: grupoId, error } = await supabase.rpc("entrar_grupo_por_codigo", {
        p_codigo: codigo.trim().toUpperCase(),
      });
      setCarregando(false);
      if (error || !grupoId) {
        setErro(error?.message ?? "Não foi possível entrar neste grupo.");
        return;
      }
      router.push(`/grupos/${grupoId}`);
    } catch {
      setErro("Não foi possível concluir. Verifique a conexão e tente novamente.");
    } finally { setCarregando(false); }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader titulo="Entrar em um grupo" subtitulo="Digite o código compartilhado por um participante." voltar={{ href: "/grupos", label: "Meus grupos" }} />
      <form onSubmit={entrar} className="card max-w-md space-y-5 p-6">
        <div>
          <label className="label" htmlFor="codigo">Código do grupo</label>
          <div className="relative">
            <Ticket className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" size={17} />
            <input
              id="codigo"
              required
              maxLength={12}
              autoCapitalize="characters"
              className="input pl-11 font-mono text-lg uppercase tracking-[0.25em]"
              placeholder="ABC123"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value.toUpperCase())}
            />
          </div>
        </div>
        {erro && <Erro mensagem={erro} />}
        <button type="submit" disabled={carregando} className="btn-primary w-full">
          {carregando ? "Entrando..." : <>Entrar no grupo <ArrowRight size={16} /></>}
        </button>
      </form>
    </div>
  );
}
