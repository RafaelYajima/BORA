"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState } from "react";
import { Erro, Spinner } from "@/components/ui";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";

type PerfilPatch = Partial<Pick<Profile, "nome" | "foto" | "tag">>;
type AuthValue = {
  userId: string;
  email: string;
  perfil: Profile;
  atualizarPerfil: (patch: PerfilPatch) => void;
};
const AuthContext = createContext<AuthValue | null>(null);

export function useAuth() {
  const valor = useContext(AuthContext);
  if (!valor) throw new Error("useAuth precisa estar dentro de AuthProvider");
  return valor;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [valor, setValor] = useState<AuthValue | null>(null);
  const [erro, setErro] = useState("");
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let ativo = true;
    let sequencia = 0;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const supabase = createClient();
    const entrar = () => {
      if (!ativo) return;
      setValor(null);
      const destino = `${window.location.pathname}${window.location.search}`;
      router.replace(`/login?next=${encodeURIComponent(destino)}`);
    };
    async function carregar() {
      const versao = ++sequencia;
      try {
        const { data, error } = await supabase.auth.getUser();
        if (!ativo || versao !== sequencia) return;
        if (error && error.name !== "AuthSessionMissingError") throw error;
        if (!data.user) return entrar();
        const usuario = data.user;
        setValor((atual) => atual?.userId === usuario.id ? atual : null);
        const { data: perfil, error: erroPerfil } = await supabase.from("profiles")
          .select("id, nome, tag, foto, criado_em").eq("id", usuario.id).maybeSingle();
        if (erroPerfil) throw erroPerfil;
        if (!perfil) throw new Error("Seu perfil não está disponível. Tente novamente ou contate o suporte.");
        if (!ativo || versao !== sequencia) return;
        setErro("");
        setValor({
          userId: usuario.id, email: usuario.email ?? "", perfil: perfil as Profile,
          atualizarPerfil: (patch) => setValor((atual) => atual ? { ...atual, perfil: { ...atual.perfil, ...patch } } : atual),
        });
      } catch {
        if (ativo && versao === sequencia) setErro("Não foi possível carregar sua conta. Verifique a conexão e tente novamente.");
      }
    }
    void carregar();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento) => {
      if (evento === "SIGNED_OUT") { sequencia++; entrar(); }
      // Não aguardar chamadas Supabase dentro do callback de Auth (lock do SDK).
      if (evento === "SIGNED_IN" || evento === "USER_UPDATED") {
        clearTimeout(temporizador);
        temporizador = setTimeout(() => { void carregar(); }, 0);
      }
    });
    return () => { ativo = false; clearTimeout(temporizador); subscription.unsubscribe(); };
  }, [router, tentativa]);

  if (erro) return <div className="mx-auto max-w-lg space-y-4 p-6"><Erro mensagem={erro} /><button type="button" className="btn-primary" onClick={() => { setErro(""); setTentativa((v) => v + 1); }}>Tentar novamente</button></div>;
  if (!valor) return <Spinner label="Carregando sua conta..." />;
  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}
