"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ArrowRight, LockKeyhole, Mail, UserRound } from "lucide-react";
import { useValidacaoCampos, errosSenha } from "@/components/validacao-campos";
import { Erro } from "@/components/ui";
import { destinoInterno } from "@/lib/navegacao";
import { createClient } from "@/lib/supabase/client";

function CadastroForm() {
  const router = useRouter();
  const [nome, setNome] = useState("");
  const destino = destinoInterno(useSearchParams().get("next"));
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [confirmacao, setConfirmacao] = useState("");
  const [criada, setCriada] = useState(false);
  const [erro, setErro] = useState("");
  const [carregando, setCarregando] = useState(false);

  const campos = useValidacaoCampos({ ...errosSenha(senha, confirmacao), nome: !nome.trim() ? "Informe um nome; apenas espaços não são aceitos." : undefined, });

  async function cadastrar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErro("");
    if (!campos.validar(e.currentTarget)) return;
    setCarregando(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signUp({
        email,
        password: senha,
        options: { data: { nome: nome.trim() } },
      });

      if (error) {
        setErro(error.message.includes("already registered") ? "Já existe uma conta com este e-mail." : error.message);
        setCarregando(false);
        return;
      }
      // Com autoconfirm o Supabase já devolve a sessão. Se não devolver,
      // tentamos entrar com as mesmas credenciais para não mandar o usuário
      // de volta para a tela de login.
      let sessao = data.session;
      if (!sessao) {
        const login = await supabase.auth.signInWithPassword({ email, password: senha });
        if (!login.error) sessao = login.data.session;
      }
      if (!sessao) {
        setCriada(true);
        setCarregando(false);
        return;
      }
      router.replace(destino);
    } catch {
      setErro("Não foi possível concluir. Verifique a conexão e tente novamente.");
    } finally { setCarregando(false); }
  }

  return (
    <div className="card animate-in p-7 shadow-xl shadow-primary/5 sm:p-9">
      <h1 className="font-display text-2xl font-bold tracking-tight text-ink">Crie sua conta</h1>
      <p className="mt-1 text-sm text-muted">Leva menos de um minuto.</p>

      {criada ? <div role="status" className="mt-7 space-y-3 rounded-xl border border-success/30 bg-success/10 p-4 text-sm">
        <p className="font-semibold text-success">Confira seu e-mail para continuar</p>
        <p className="text-muted">Se o cadastro foi aceito e a confirmação for necessária, você receberá um link. Confira também o spam. Se já tem conta, faça login ou recupere sua senha.</p>
        <Link href={`/login?next=${encodeURIComponent(destino)}`} className="btn-secondary">Ir para o login</Link>
      </div> : <form onSubmit={cadastrar} className="mt-7 space-y-4">
        <div>
          <label className="label" htmlFor="nome">Nome</label>
          <div className="relative">
            <UserRound className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" size={17} />
            <input {...campos.atributos("nome")} id="nome" required maxLength={100} className="input pl-11" placeholder="Como quer ser chamado?" value={nome} onChange={(e) => setNome(e.target.value)} />
          </div>
          {campos.aviso("nome")}
        </div>
        <div>
          <label className="label" htmlFor="email">E-mail</label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" size={17} />
            <input id="email" type="email" required autoComplete="email" className="input pl-11" placeholder="voce@email.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="senha">Senha</label>
          <div className="relative">
            <LockKeyhole className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" size={17} />
            <input {...campos.atributos("senha")} id="senha" type="password" required minLength={6} autoComplete="new-password" className="input pl-11" placeholder="Mínimo de 6 caracteres" value={senha} onChange={(e) => setSenha(e.target.value)} />
          </div>
          {campos.aviso("senha")}
        </div>
        <div>
          <label className="label" htmlFor="confirmacao">Confirmar senha</label>
          <div className="relative">
            <LockKeyhole className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" size={17} />
            <input {...campos.atributos("confirmacao")} id="confirmacao" type="password" required autoComplete="new-password" className="input pl-11" placeholder="Repita a senha" value={confirmacao} onChange={(e) => setConfirmacao(e.target.value)} />
          </div>
          {campos.aviso("confirmacao")}
        </div>

        {erro && <Erro mensagem={erro} />}

        <button type="submit" disabled={carregando} className="btn-primary w-full py-3">
          {carregando ? "Criando conta..." : <>Criar conta <ArrowRight size={17} /></>}
        </button>
      </form>}

      <p className="mt-6 text-center text-sm text-muted">
        Já tem conta? <Link href={`/login?next=${encodeURIComponent(destino)}`} className="font-bold text-primary hover:underline">Faça login</Link>
      </p>
    </div>
  );
}

export default function CadastroPage() {
  return <Suspense fallback={<p>Carregando…</p>}><CadastroForm /></Suspense>;
}
