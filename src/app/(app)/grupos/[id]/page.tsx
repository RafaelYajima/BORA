"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ShieldX } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { GrupoView } from "@/components/grupo-view";
import { EmptyState, Spinner, Erro } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import type { ResumoEngajamento } from "@/lib/pontuacao";
import type { Evento, Grupo, MembroComPerfil, Mensagem, Profile } from "@/lib/types";

type Dados = {
  grupo: Grupo;
  isAdmin: boolean;
  membros: MembroComPerfil[];
  eventos: Evento[];
  mensagens: Mensagem[];
  perfis: Record<string, Profile>;
  resumo: ResumoEngajamento[];
};

export default function GrupoPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { userId } = useAuth();
  const [dados, setDados] = useState<Dados | null>(null);
  const [erro, setErro] = useState("");
  const [negado, setNegado] = useState(false);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    let ativo = true;
    (async () => {
      setErro("");
      setNegado(false);
      const supabase = createClient();
      const [grupoResposta, vinculoResposta] = await Promise.all([
        supabase.from("grupos").select("*").eq("id", id).maybeSingle(),
        supabase.from("grupo_membros").select("id, is_admin, status").eq("grupo_id", id).eq("usuario_id", userId).maybeSingle(),
      ]);
      if (grupoResposta.error || vinculoResposta.error) throw new Error("Não foi possível carregar este grupo. Tente novamente.");
      const grupo = grupoResposta.data;
      const vinculo = vinculoResposta.data;
      if (!grupo) {
        router.replace("/grupos");
        return;
      }
      if (!vinculo || vinculo.status !== "ativo") {
        if (ativo) setNegado(true);
        return;
      }
      const [membrosResposta, eventosResposta, mensagensResposta, resumoResposta] = await Promise.all([
        supabase
          .from("grupo_membros")
          .select("id, grupo_id, usuario_id, is_admin, status, criado_em, profiles(id, nome, tag, foto, criado_em)")
          .eq("grupo_id", id)
          .order("criado_em"),
        supabase.from("eventos").select("*, presencas(*)").eq("grupo_id", id).order("data_evento").order("hora_evento"),
        supabase
          .from("mensagens")
          .select("*, profiles(id, nome, tag, foto, criado_em)")
          .eq("grupo_id", id)
          .order("criado_em", { ascending: false })
          .limit(150),
        supabase.rpc("resumo_engajamento_grupo", { p_grupo: id }),
      ]);
      if (!ativo) return;
      if (membrosResposta.error || eventosResposta.error || mensagensResposta.error || resumoResposta.error) {
        throw new Error("Não foi possível carregar os dados do grupo. Confira se as migrações do banco foram aplicadas.");
      }
      const membrosData = membrosResposta.data;
      const eventosData = eventosResposta.data;
      const mensagensData = [...(mensagensResposta.data ?? [])].reverse();
      const membros = (membrosData ?? []) as unknown as MembroComPerfil[];
      const mensagens = (mensagensData ?? []) as unknown as Mensagem[];
      const perfis: Record<string, Profile> = {};
      membros.forEach((m) => { if (m.profiles) perfis[m.usuario_id] = m.profiles; });
      mensagens.forEach((m) => { if (m.profiles && !perfis[m.usuario_id]) perfis[m.usuario_id] = m.profiles; });
      setDados({
        grupo: grupo as Grupo,
        isAdmin: vinculo.is_admin,
        membros,
        eventos: (eventosData ?? []) as unknown as Evento[],
        mensagens,
        perfis,
        resumo: (resumoResposta.data ?? []) as ResumoEngajamento[],
      });
    })().catch((e) => { if (ativo) setErro(e instanceof Error ? e.message : "Falha ao carregar grupo."); });
    return () => { ativo = false; };
  }, [id, userId, router, versao]);

  if (erro) return <div className="space-y-4"><Erro mensagem={erro} /><button type="button" className="btn-secondary" onClick={() => setVersao((v) => v + 1)}>Tentar novamente</button></div>;

  if (negado) {
    return (
      <EmptyState
        titulo="Acesso negado 🚫"
        descricao="Você precisa ser membro deste grupo para ver seu conteúdo. Peça um código de convite."
        icone={<ShieldX size={28} />}
        acao={<Link href="/grupos/entrar" className="btn-primary">Entrar com código</Link>}
      />
    );
  }
  if (!dados || dados.grupo.id !== id) return <Spinner />;

  return (
    <GrupoView
      key={id}
      grupo={dados.grupo}
      membroAtual={{ is_admin: dados.isAdmin, status: "ativo" }}
      membros={dados.membros}
      eventos={dados.eventos}
      mensagens={dados.mensagens}
      perfis={dados.perfis}
      resumo={dados.resumo}
      usuarioId={userId}
      onRecarregar={() => setVersao((valor) => valor + 1)}
    />
  );
}
