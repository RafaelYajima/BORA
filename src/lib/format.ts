export const FUSO_EVENTOS = "America/Sao_Paulo";
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

function dataValida(data: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const d = new Date(`${data}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === data;
}

export function formatarData(data: string, comDiaSemana = true) {
  if (!dataValida(data)) return data;
  const [, mes, dia] = data.split("-").map(Number);
  const d = new Date(`${data}T12:00:00Z`);
  return `${comDiaSemana ? `${DIAS[d.getUTCDay()]}, ` : ""}${dia} de ${MESES[mes - 1]} de ${data.slice(0, 4)}`;
}

export function formatarHora(hora: string) { return hora.slice(0, 5); }

export function formatarDataHora(iso: string) {
  const data = new Date(iso);
  if (!Number.isFinite(data.getTime())) return "Data inválida";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO_EVENTOS, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  }).format(data);
}

/** Contrato atual: eventos e calendário usam o fuso de São Paulo, não o do aparelho. */
export function hojeISO(agora = new Date()) {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: FUSO_EVENTOS, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(agora);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)!.value;
  return `${valor("year")}-${valor("month")}-${valor("day")}`;
}

/** Converte hora de parede para instante com regras IANA (inclusive histórico de DST). */
export function inicioEvento(data: string, hora: string) {
  if (!dataValida(data) || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(hora)) return new Date(NaN);
  const alvo = Date.parse(`${data}T${hora.length === 5 ? `${hora}:00` : hora}Z`);
  let instante = alvo;
  const fmt = new Intl.DateTimeFormat("sv-SE", {
    timeZone: FUSO_EVENTOS, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  for (let i = 0; i < 3; i++) {
    const local = Date.parse(`${fmt.format(new Date(instante)).replace(" ", "T")}Z`);
    const ajuste = alvo - local;
    if (!ajuste) return new Date(instante);
    instante += ajuste;
  }
  return new Date(NaN); // Horário inexistente em uma transição de fuso.
}

export function eventoEncerrado(evento: { data_evento: string; hora_evento: string }, agora = Date.now()) {
  return inicioEvento(evento.data_evento, evento.hora_evento).getTime() <= agora;
}

export function proximoEvento(data: string, hora: string) { return inicioEvento(data, hora).toISOString(); }

export function iniciais(nome: string) {
  return nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? "").join("");
}
