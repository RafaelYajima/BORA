"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth-provider";
import { CronogramaView } from "@/components/cronograma-view";
import { FalhaCarregamento, Spinner } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import type { EventoComGrupo, Grupo } from "@/lib/types";

export default function CronogramaPage() {
  const { userId } = useAuth();
  const [eventos, setEventos] = useState<EventoComGrupo[] | null>(null);

  const [erroCarga, setErroCarga] = useState("");
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;
    (async () => {
      const supabase = createClient();
      const { data: vinculos, error: erroVinculos } = await supabase
        .from("grupo_membros")
        .select("grupo_id")
        .eq("usuario_id", userId)
        .eq("status", "ativo");
      if (erroVinculos) throw erroVinculos;
      const ids = (vinculos ?? []).map((v) => v.grupo_id);
      const { data, error } = ids.length
        ? await supabase
            .from("eventos")
            .select("*, grupos(id, nome, codigo), presencas(*)")
            .in("grupo_id", ids)
            .order("data_evento")
            .order("hora_evento")
        : { data: [], error: null };
      if (error) throw error;
      if (!ativo) return;
      setEventos(((data ?? []) as unknown as EventoComGrupo[]).filter((e) => e.grupos?.id && (e.grupos as Grupo).nome));
    })().catch(() => { if (ativo) setErroCarga("Não foi possível carregar sua agenda. Verifique a conexão e tente novamente."); });
    return () => { ativo = false; };
  }, [userId, tentativa]);

  if (erroCarga) return <FalhaCarregamento mensagem={erroCarga} tentarNovamente={() => { setErroCarga(""); setTentativa((v) => v + 1); }} />;

  if (!eventos) return <Spinner />;
  return <CronogramaView eventos={eventos} usuarioId={userId} />;
}
