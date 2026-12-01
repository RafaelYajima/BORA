export const PRECOS_PRO = { mensal: 1000, anual: 10000 } as const;
export const TEMAS_PRO = [
  { id: "padrao", nome: "BORA original", cor: "#2563eb", fundo: "#2563eb" },
  { id: "oceano", nome: "Oceano", cor: "#0369a1", fundo: "linear-gradient(135deg,#0369a1,#0891b2)" },
  { id: "violeta", nome: "Violeta", cor: "#7c3aed", fundo: "#7c3aed" },
  { id: "floresta", nome: "Floresta", cor: "#047857", fundo: "linear-gradient(135deg,#047857,#0f766e)" },
  { id: "rubi", nome: "Rubi", cor: "#be123c", fundo: "#be123c" },
  { id: "aurora", nome: "Aurora", cor: "#6d28d9", fundo: "linear-gradient(120deg,#6d28d9,#0369a1,#047857)" },
  { id: "crepusculo", nome: "Crepúsculo", cor: "#9d174d", fundo: "linear-gradient(120deg,#9d174d,#9a3412)" },
] as const;
export const BORDAS_PRO = [
  { id: "nenhuma", nome: "Sem borda", fundo: "transparent" },
  { id: "safira", nome: "Safira", fundo: "#2563eb" },
  { id: "ouro", nome: "Dourada", fundo: "linear-gradient(130deg,#a16207,#fde68a,#a16207)" },
  { id: "aurora", nome: "Aurora", fundo: "linear-gradient(120deg,#7c3aed,#0891b2,#059669)" },
  { id: "pulso", nome: "Aurora pulsante", fundo: "linear-gradient(120deg,#7c3aed,#0891b2,#059669)" },
] as const;
export type VisualPro = { usuario_id: string; ativo: boolean; fim: string | null; sequencia_desde: string | null; tema: string; borda: string; gif_path: string | null; gifUrl?: string | null };
export type AcessoPro = { inicio: string; fim: string; sequencia_desde: string; ciclo: "mensal" | "anual" };
export type PreferenciasPro = { tema: string; borda: string; gif_path: string | null };
export function proVigente(visual: Pick<VisualPro, "ativo" | "fim"> | undefined, agora = Date.now()) {
  return !!visual?.ativo && !!visual.fim && Date.parse(visual.fim) > agora;
}
export function diasRestantesPro(fim: string, agora = Date.now()) { return Math.max(0, Math.ceil((Date.parse(fim) - agora) / 86400000)); }
export function mesesPro(desde: string | null, fim: string | null, agora = Date.now()) {
  if (!desde || !fim || Date.parse(fim) <= agora || Date.parse(desde) > agora) return 0;
  const inicio = new Date(desde), atual = new Date(agora);
  const meses = (atual.getUTCFullYear() - inicio.getUTCFullYear()) * 12 + atual.getUTCMonth() - inicio.getUTCMonth();
  const aniversario = new Date(inicio);
  // Ajuste de fim de mês: 31/jan → último dia de fevereiro, mantendo hora UTC.
  aniversario.setUTCDate(1); aniversario.setUTCMonth(inicio.getUTCMonth() + meses);
  const ultimo = new Date(Date.UTC(aniversario.getUTCFullYear(), aniversario.getUTCMonth() + 1, 0)).getUTCDate();
  aniversario.setUTCDate(Math.min(inicio.getUTCDate(), ultimo));
  return Math.max(0, meses - (aniversario.getTime() > agora ? 1 : 0));
}
export function medalhaPro(meses: number) {
  return meses >= 12 ? "💎 PRO · 1 ano contínuo" : meses >= 6 ? "🏅 PRO · 6 meses contínuos" : meses >= 3 ? "🥇 PRO · 3 meses contínuos" : meses >= 1 ? "🥈 PRO · 1 mês contínuo" : "✨ PRO · início da jornada";
}
export function avisoPro(acesso: AcessoPro | null, agora = Date.now()) {
  if (!acesso || Date.parse(acesso.inicio) > agora) return null;
  const dias = diasRestantesPro(acesso.fim, agora);
  if (dias > 7) return null;
  return dias === 0 ? "Seu período PRO terminou. Temas, GIF, bordas e banners foram desativados e a sequência de assinatura zerou. Suas preferências continuam salvas."
    : `Seu PRO termina em ${dias} dia${dias === 1 ? "" : "s"}. Sem um novo período ativo, você perde a exibição de temas, GIF, bordas, banners e medalhas PRO; a sequência contínua zera. Suas preferências ficam salvas.`;
}
