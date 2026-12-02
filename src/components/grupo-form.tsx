"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { useValidacaoCampos } from "@/components/validacao-campos";
import { Erro, PageHeader } from "@/components/ui";
import { gerarCodigoGrupo } from "@/lib/codigo";
import { createClient } from "@/lib/supabase/client";
import type { Grupo } from "@/lib/types";

export function GrupoForm({ grupo }: { grupo?: Grupo }) {
  const router = useRouter();
  const [nome, setNome] = useState(grupo?.nome ?? "");
  const [descricao, setDescricao] = useState(grupo?.descricao ?? "");
  const [restrito, setRestrito] = useState(grupo?.chat_restrito ?? false);
  const [publico, setPublico] = useState(grupo?.publico ?? false);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  const campos = useValidacaoCampos({  nome: !nome.trim() ? "Informe um nome; apenas espaços não são aceitos." : undefined, });

  async function salvar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErro("");
    if (!campos.validar(e.currentTarget)) return;
    setSalvando(true);
    try {
      const supabase = createClient();
      const { data: sessao } = await supabase.auth.getUser();
      if (!sessao.user) {
        setErro("Sua sessão expirou. Entre novamente.");
        setSalvando(false);
        return;
      }
      const dados = { nome: nome.trim(), descricao: descricao.trim() || null, chat_restrito: restrito, publico };

      if (grupo) {
        const { error } = await supabase.from("grupos").update(dados).eq("id", grupo.id);
        setSalvando(false);
        if (error) return setErro(error.message);
        router.push(`/grupos/${grupo.id}`);
        return;
      }

      // Geramos o id no cliente para não depender de RETURNING: o SELECT da
      // política RLS ainda não vê a associação de membro criada pelo trigger.
      const id = crypto.randomUUID();
      const { error } = await supabase.from("grupos").insert({
        id,
        ...dados,
        codigo: gerarCodigoGrupo(),
        criador_id: sessao.user.id,
      });
      setSalvando(false);
      if (error) return setErro(error.message);
      router.push(`/grupos/${id}`);
    } catch {
      setErro("Não foi possível concluir. Verifique a conexão e tente novamente.");
    } finally { setSalvando(false); }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        titulo={grupo ? "Editar grupo" : "Criar novo grupo"}
        subtitulo={grupo ? "Atualize as informações do grupo." : "Reúna as pessoas e comece a agendar."}
        voltar={{ href: grupo ? `/grupos/${grupo.id}` : "/grupos", label: "Voltar" }}
      />
      <form onSubmit={salvar} className="card space-y-5 p-6">
        <div>
          <label className="label" htmlFor="nome">Nome do grupo *</label>
          <input {...campos.atributos("nome")} id="nome" required maxLength={100} className="input" placeholder="Ex: Time de futebol, Turma da faculdade..." value={nome} onChange={(e) => setNome(e.target.value)} />
          {campos.aviso("nome")}
        </div>
        <div>
          <label className="label" htmlFor="descricao">Descrição</label>
          <textarea id="descricao" rows={4} maxLength={500} className="input resize-none" placeholder="Fale sobre o objetivo do grupo..." value={descricao} onChange={(e) => setDescricao(e.target.value)} />
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-soft p-4">
          <input type="checkbox" checked={restrito} onChange={(e) => setRestrito(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--brand)]" />
          <span>
            <span className="block text-sm font-semibold text-ink">Mural restrito a administradores</span>
            <span className="block text-xs text-muted">Só o dono e os administradores podem enviar mensagens. Todos os membros continuam podendo ler.</span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-soft p-4">
          <input type="checkbox" checked={publico} onChange={(e) => setPublico(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--brand)]" />
          <span>
            <span className="block text-sm font-semibold text-ink">Grupo público na descoberta</span>
            <span className="block text-xs text-muted">Outras pessoas poderão ver o nome e a descrição do grupo e entrar sem código. Mural, membros e eventos internos continuam privados.</span>
          </span>
        </label>
        {erro && <Erro mensagem={erro} />}
        <div className="flex justify-end gap-2 border-t border-line pt-5">
          <button type="button" onClick={() => router.back()} className="btn-secondary">Cancelar</button>
          <button type="submit" disabled={salvando} className="btn-primary">
            {salvando ? "Salvando..." : <>{grupo ? "Salvar alterações" : "Criar grupo"} <ArrowRight size={16} /></>}
          </button>
        </div>
      </form>
    </div>
  );
}
