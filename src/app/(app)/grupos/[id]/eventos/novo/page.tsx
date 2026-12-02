"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ShieldX } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { EventoForm } from "@/components/evento-form";
import { EmptyState, FalhaCarregamento, Spinner } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import type { Grupo } from "@/lib/types";

export default function NovoEventoPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { userId } = useAuth();
  const [grupo, setGrupo] = useState<Grupo | null | undefined>(undefined);

  const [erro, setErro] = useState("");
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;
    (async () => {
      const supabase = createClient();
      const [grupoResposta, vinculoResposta] = await Promise.all([
        supabase.from("grupos").select("*").eq("id", id).maybeSingle(),
        supabase.from("grupo_membros").select("status").eq("grupo_id", id).eq("usuario_id", userId).maybeSingle(),
      ]);
      if (grupoResposta.error || vinculoResposta.error) throw new Error("Falha de consulta");
      const grupoData = grupoResposta.data, vinculo = vinculoResposta.data;
      if (!grupoData) {
        router.replace("/grupos");
        return;
      }
      if (ativo) setGrupo(vinculo?.status === "ativo" ? (grupoData as Grupo) : null);
    })().catch(() => { if (ativo) setErro("Não foi possível carregar o grupo. Verifique a conexão e tente novamente."); });
    return () => { ativo = false; };
  }, [id, userId, router, tentativa]);

  if (erro) return <FalhaCarregamento mensagem={erro} tentarNovamente={() => { setErro(""); setTentativa((v) => v + 1); }} />;
  if (grupo === undefined) return <Spinner />;
  if (grupo === null) {
    return <EmptyState titulo="Acesso negado 🚫" descricao="Você precisa ser membro do grupo para criar eventos." icone={<ShieldX size={28} />} />;
  }
  return <EventoForm grupo={grupo} />;
}
