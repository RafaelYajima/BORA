"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, Crown, Image, Palette, Sparkles, ShieldCheck, Trophy } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { usePro } from "@/components/pro-provider";
import { ProEditor } from "@/components/pro-editor";
import { formatarReais } from "@/lib/pagamentos";
import { formatarDataHora } from "@/lib/format";
import { PRECOS_PRO, medalhaPro, mesesPro, proVigente } from "@/lib/pro";

const BENEFICIOS = [
  { icone: Palette, titulo: "Um BORA com a sua cara", texto: "Sete paletas, tons e gradientes. Claro e escuro continuam disponíveis para todos." },
  { icone: Sparkles, titulo: "Seu perfil em movimento", texto: "GIF separado da foto estática e bordas exclusivas, inclusive uma animada. Seu estilo acompanha o avatar no chat, nos membros e no ranking." },
  { icone: Image, titulo: "Encontros com identidade", texto: "Banners de imagem para grupos que você administra e eventos que pode gerenciar. Disponíveis depois de criar o grupo ou evento." },
  { icone: Trophy, titulo: "Uma jornada para exibir", texto: "Medalhas por 1, 3, 6 e 12 meses contínuos. A sequência só continua enquanto não houver interrupção do acesso." },
];
export default function ProPage() {
  const [ciclo, setCiclo] = useState<"mensal" | "anual">("mensal");
  const { userId } = useAuth();
  const pro = usePro();
  const visual = pro?.visuais[userId];
  const ativo = proVigente(visual, pro?.agora);
  return <div className="mx-auto max-w-5xl space-y-8">
    <section className="relative overflow-hidden rounded-3xl border border-primary/25 bg-surface p-6 sm:p-10">
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-80 w-80 rounded-full bg-violet-500/10 blur-3xl" />
      <span className="chip border border-primary/25 bg-primary/10 text-primary"><Crown size={14} /> BORA PRO · em preparação</span>
      <div className="relative mt-6 grid gap-8 lg:grid-cols-[1.3fr_1fr]">
        <div><h1 className="font-display text-4xl font-extrabold tracking-tight text-ink sm:text-5xl">Os mesmos encontros.<br /><span className="text-primary">Muito mais você.</span></h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-muted">Cores, movimento e detalhes que deixam sua presença única. Um plano para personalizar o BORA — não para limitar suas amizades.</p>
          <a href="#personalizar" className="btn-secondary mt-6">Experimentar os visuais <ArrowRight size={16} /></a>
          <p className="mt-3 text-xs text-muted">Prévia gratuita. Nenhuma cobrança ou ativação de assinatura nesta etapa.</p>
        </div>
        <div className="rounded-2xl border border-line bg-soft/70 p-5 sm:p-6">
          <fieldset><legend className="mb-3 text-sm font-semibold text-ink">Conheça os valores planejados</legend>
            <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface p-1">{(["mensal", "anual"] as const).map((c) => <label key={c} className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg text-sm font-semibold ${ciclo === c ? "bg-primary text-white" : "text-muted"}`}>
              <input type="radio" name="pro-ciclo" className="accent-current" checked={ciclo === c} onChange={() => setCiclo(c)} />{c === "mensal" ? "Mensal" : "Anual"}
            </label>)}</div>
          </fieldset>
          <p className="mt-6 font-display text-4xl font-extrabold text-ink">{formatarReais(PRECOS_PRO[ciclo])}<span className="text-base font-medium text-muted">/{ciclo === "mensal" ? "mês" : "ano"}</span></p>
          <p className="mt-2 min-h-10 text-sm text-muted">{ciclo === "anual" ? "R$ 100 no ano — economia de R$ 20 comparado a 12 mensalidades (R$ 120)." : "R$ 10 por mês. Sem mudar o que você já faz de graça."}</p>
          <button type="button" disabled className="btn-primary mt-5 w-full"><Crown size={16} /> Contratação em breve</button>
          <p className="mt-3 text-xs leading-relaxed text-muted">Valores de apresentação. Selecionar mensal/anual não contrata, não salva uma assinatura e não cobra. Pagamentos, renovação e compras avulsas ainda não estão disponíveis.</p>
        </div>
      </div>
    </section>
    <section className="grid gap-4 sm:grid-cols-2">{BENEFICIOS.map(({ icone: Icone, titulo, texto }) => <article key={titulo} className="card p-6"><Icone className="text-primary" size={24} /><h2 className="mt-4 font-display text-xl font-bold text-ink">{titulo}</h2><p className="mt-2 text-sm leading-relaxed text-muted">{texto}</p></article>)}</section>
    <section className="card grid gap-6 p-6 sm:grid-cols-2">
      <div><h2 className="section-title">Gratuito continua completo</h2><ul className="mt-3 space-y-2 text-sm text-muted">{["Grupos, eventos e chat", "Presença, check-in e pagamentos manuais dos eventos", "Missões, ranking e foto estática", "Modo claro e escuro"].map((t) => <li key={t} className="flex gap-2"><Check size={16} className="shrink-0 text-success" />{t}</li>)}</ul></div>
      <div><h2 className="section-title">Seu acesso PRO</h2>
        {pro?.carregando ? <p role="status" className="mt-3 text-sm text-muted">Conferindo acesso...</p> : pro?.erro ? <div role="alert" className="mt-3 text-sm text-danger"><p>{pro.erro}</p><button type="button" onClick={() => void pro.atualizar()} className="mt-2 underline">Tentar novamente</button></div> : <>
          <p className="mt-3 text-sm font-semibold text-ink">{ativo ? "Acesso ativo" : pro?.acesso ? "Período encerrado" : "Plano gratuito"}</p>
          {pro?.acesso && <p className="mt-2 text-sm text-muted">{pro.acesso.ciclo === "anual" ? "Anual" : "Mensal"} · período até {formatarDataHora(pro.acesso.fim)}</p>}
          {ativo && visual && <p className="mt-2 text-sm text-primary">{medalhaPro(mesesPro(visual.sequencia_desde, visual.fim, pro?.agora))}</p>}
        </>}
      </div>
    </section>
    <ProEditor />
    <section className="card space-y-5 p-6"><h2 className="section-title">Sem letras miúdas sobre seus visuais</h2>
      <details open><summary className="cursor-pointer font-semibold text-ink">O que acontece quando o período acaba?</summary><p className="mt-2 text-sm text-muted">Quando houver cobrança, cancelar a renovação não deverá cortar o período já pago. Até seu fim, o acesso e a sequência continuam. Sem renovação, temas, GIF, bordas, banners e medalhas PRO deixam de aparecer e o contador contínuo volta a zero. A foto estática e os dados dos eventos continuam. As preferências ficam guardadas, mas uma assinatura futura inicia uma nova sequência.</p></details>
      <details><summary className="cursor-pointer font-semibold text-ink">Vou receber avisos?</summary><p className="mt-2 text-sm text-muted">Nesta fundação, mostramos um aviso dentro do app na última semana e após o vencimento, com prazo e benefícios que deixam de aparecer. E-mail e push automáticos dependem da futura integração de cobrança e ainda não são enviados.</p></details>
      <details><summary className="cursor-pointer font-semibold text-ink">E as bordas vendidas separadamente?</summary><p className="mt-2 text-sm text-muted">Ficam para uma próxima etapa. Precisam de um registro de compra própria, independente da assinatura. As bordas mostradas no estúdio estão incluídas no PRO; nenhuma é vendida agora.</p></details>
      <p className="flex gap-2 text-xs text-muted"><ShieldCheck size={16} className="shrink-0" />Acesso conferido no servidor. Nenhuma opção nesta página permite liberar PRO por conta própria.</p>
    </section>
    <Link href="/perfil" className="btn-secondary">Voltar ao perfil</Link>
  </div>;
}
