"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Erro, Spinner } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import { destinoInterno } from "@/lib/navegacao";

export default function CallbackPage() {
  const router = useRouter();
  const validacao = useRef<Promise<string> | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    let ativo = true;
    validacao.current ??= (async () => {
      const params = new URLSearchParams(window.location.search);
      const proximo = destinoInterno(params.get("next"));
      const code = params.get("code"), tokenHash = params.get("token_hash"), tipo = params.get("type");
      const supabase = createClient();
      if (params.has("error")) throw new Error("Link inválido ou expirado. Solicite um novo link.");
      if (code) {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        if (error) throw error;
      } else if (tokenHash && tipo && ["recovery", "signup", "email", "magiclink"].includes(tipo)) {
        const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: tipo as "recovery" | "signup" | "email" | "magiclink" });
        if (error) throw error;
      }
      // Também cobre retorno implícito com token no fragmento, processado pelo SDK.
      const { data, error } = await supabase.auth.getUser();
      if (error || !data.user) throw new Error("Link inválido ou expirado.");
      window.history.replaceState(null, "", "/auth/callback"); // retira tokens/códigos da URL
      return proximo;
    })();
    validacao.current.then((proximo) => { if (ativo) router.replace(proximo); }).catch(() => { if (ativo) setErro("Não foi possível validar este link. Ele pode ter expirado. Solicite outro para continuar."); });
    return () => { ativo = false; };
  }, [router]);
  if (erro) return <div className="mx-auto max-w-lg space-y-4 p-6"><Erro mensagem={erro} /><Link href="/esqueci-senha" className="btn-primary">Solicitar novo link</Link></div>;
  return <Spinner label="Validando link..." />;
}
