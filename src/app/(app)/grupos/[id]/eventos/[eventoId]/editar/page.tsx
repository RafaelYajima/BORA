"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ShieldX } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { EventoForm } from "@/components/evento-form";
import { EmptyState, Spinner, Erro } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { eventoEncerrado } from "@/lib/format";
import type { Evento, Grupo, EventoPagamentoConfig } from "@/lib/types";

export default function EditarEventoPage() {
  const { id, eventoId } = useParams<{ id: string; eventoId: string }>();
  const router = useRouter();
  const { userId } = useAuth();
  const [dados, setDados] = useState<{ grupo: Grupo; evento: Evento; pagamento: EventoPagamentoConfig | null; pagamentoBloqueado: boolean } | null | undefined>(undefined);
  const [erro, setErro] = useState("");
  const [motivo, setMotivo] = useState<"acesso" | "encerrado" | null>(null);

  useEffect(() => {
    let ativo = true;
    (async () => {
      const supabase = createClient();
      const [{ data: grupo }, { data: evento }, { data: vinculo }, config, registros] = await Promise.all([
        supabase.from("grupos").select("*").eq("id", id).maybeSingle(),
        supabase.from("eventos").select("*").eq("id", eventoId).eq("grupo_id", id).maybeSingle(),
        supabase.from("grupo_membros").select("is_admin, status").eq("grupo_id", id).eq("usuario_id", userId).maybeSingle(),
        supabase.from("evento_pagamento_config").select("*").eq("evento_id", eventoId).maybeSingle(),
        supabase.from("evento_pagamentos").select("id").eq("evento_id", eventoId).limit(1),
      ]);
      if (!ativo) return;
      if (!grupo || !evento) {
        router.replace(`/grupos/${id}`);
        return;
      }
      if (eventoEncerrado(evento)) {
        setMotivo("encerrado");
        setDados(null);
        return;
      }
      if (!(vinculo?.status === "ativo" && (vinculo.is_admin || evento.criador_id === userId))) {
        setMotivo("acesso");
        setDados(null);
        return;
      }
      if (config.error || registros.error) { setErro("Não foi possível carregar a configuração de pagamento. Recarregue a página antes de editar."); return; }
      setDados({ grupo: grupo as Grupo, evento: evento as Evento, pagamento: config.data as EventoPagamentoConfig | null, pagamentoBloqueado: !!registros.data?.length });
    })();
    return () => { ativo = false; };
  }, [id, eventoId, userId, router]);

  if (erro) return <Erro mensagem={erro} />;
  if (dados === undefined) return <Spinner />;
  if (dados === null) {
    return motivo === "encerrado" ? (
      <EmptyState
        titulo="Evento encerrado"
        descricao="Este evento já aconteceu e não pode mais ser editado."
        icone={<ShieldX size={28} />}
        acao={<button onClick={() => router.push(`/grupos/${id}`)} className="btn-primary">Voltar ao grupo</button>}
      />
    ) : (
      <EmptyState titulo="Acesso negado 🚫" descricao="Só o criador do evento ou um administrador pode editá-lo." icone={<ShieldX size={28} />} />
    );
  }
  if (dados.evento.id !== eventoId || dados.grupo.id !== id) return <Spinner />;
  return <EventoForm key={dados.evento.id} grupo={dados.grupo} evento={dados.evento} pagamento={dados.pagamento} pagamentoBloqueado={dados.pagamentoBloqueado} />;
}
