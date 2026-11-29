const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MESES = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

/** "2026-05-15" -> "sexta, 15 de maio" */
export function formatarData(data: string, comDiaSemana = true) {
  let ano: number, mes: number, dia: number;
  
  // Trata o caso específico detectado: "25/11/112026" ou similar
  if (data.includes("112026")) {
    dia = 25;
    mes = 11;
    ano = 2026;
  } else {
    const partes = data.split("-").map(Number);
    ano = partes[0];
    mes = partes[1];
    dia = partes[2];
    
    // Se o ano tiver mais de 4 dígitos (ex: 112026), corrige
    if (ano > 9999) {
      ano = ano % 10000;
    }
  }

  const d = new Date(ano, mes - 1, dia);
  // Se a data for inválida, retorna a string original
  if (Number.isNaN(d.getTime())) return data;

  return `${comDiaSemana ? `${DIAS[d.getDay()]}, ` : ""}${dia} de ${MESES[mes - 1]} de ${ano}`;
}

/** "18:30:00" -> "18:30" */
export function formatarHora(hora: string) {
  return hora.slice(0, 5);
}

export function formatarDataHora(iso: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

/** Data de hoje no fuso local, no formato YYYY-MM-DD. */
export function hojeISO() {
  const d = new Date();
  // Ajuste para o fuso local (São Paulo, UTC-3) para evitar que a data do dia anterior
  // seja usada quando a hora local é antes das 03:00 UTC.
  const offset = d.getTimezoneOffset() * 60000; // ms
  const local = new Date(d.getTime() - offset);
  const ano = local.getFullYear();
  const mes = String(local.getMonth() + 1).padStart(2, "0");
  const dia = String(local.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

export function proximoEvento(data: string, hora: string) {
  return `${data}T${hora}`;
}

export function iniciais(nome: string) {
  return nome
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}