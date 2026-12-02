import type { EventoPagamentoConfig } from "./types";

export type FormaPagamento = "pix" | "dinheiro";

/** O organizador configura as opções aceitas; cada participante usa uma FormaPagamento. */
export type FormasAceitas = FormaPagamento | "ambos";

export function formasAceitas(forma: FormasAceitas) {
  return { aceita_pix: forma !== "dinheiro", aceita_dinheiro: forma !== "pix" };
}

export function formatarReais(centavos: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(centavos / 100);
}

/** Não usa ponto flutuante nem interpreta separador de milhar de forma ambígua. */
export function lerCentavos(valor: string): number | null {
  const texto = valor.trim();
  if (!/^\d{1,6}([,.]\d{1,2})?$/.test(texto)) return null;
  const [inteiro, decimal = ""] = texto.split(/[,.]/);
  const centavos = Number(inteiro) * 100 + Number(decimal.padEnd(2, "0"));
  return centavos >= 1 && centavos <= 99999999 ? centavos : null;
}

export function textoPix(valor: string) {
  return valor.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

export function chavePixValida(chave: string) {
  return chave.length >= 3 && chave.length <= 77 && (
    /^(\d{11}|\d{14}|\+[1-9]\d{7,14}|[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(chave)
    || /^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$/.test(chave)
  );
}

export type CampoPagamento = "valor" | "chave" | "recebedor" | "cidade";
export type ErrosPagamento = Partial<Record<CampoPagamento, string>>;

/** Validação por campo, com as mesmas normalizações do PIX Copia e Cola. */
export function validarCamposPagamento(p: {
  cobrar: boolean; bloqueado?: boolean; forma: FormasAceitas;
  valor: string; chave: string; recebedor: string; cidade: string;
}): ErrosPagamento {
  const erros: ErrosPagamento = {};
  if (!p.cobrar || p.bloqueado) return erros;
  if (lerCentavos(p.valor) === null) erros.valor = "Informe um valor de R$ 0,01 a R$ 999.999,99, com até duas casas decimais e sem separador de milhar.";
  if (p.forma !== "dinheiro") {
    if (!chavePixValida(p.chave.trim())) erros.chave = "Chave PIX inválida. Use CPF (11 dígitos), CNPJ (14 dígitos), e-mail, chave aleatória ou telefone com +55 e DDD.";
    const nome = textoPix(p.recebedor), cidade = textoPix(p.cidade);
    if (!nome || nome.length > 25) erros.recebedor = "Informe o nome do recebedor com letras ou números, até 25 caracteres.";
    if (!cidade || cidade.length > 15) erros.cidade = "Informe a cidade do recebedor com letras ou números, até 15 caracteres.";
  }
  return erros;
}

export function crc16Pix(texto: string) {
  let crc = 0xffff;
  for (const byte of new TextEncoder().encode(texto)) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ ((crc & 0x8000) ? 0x1021 : 0)) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** BR Code estático: não cria cobrança bancária nem comprova liquidação. */
export function gerarPixCopiaCola(config: Pick<EventoPagamentoConfig, "valor_centavos" | "pix_chave" | "pix_nome" | "pix_cidade">) {
  const chave = config.pix_chave?.trim() ?? "";
  const nome = textoPix(config.pix_nome ?? ""), cidade = textoPix(config.pix_cidade ?? "");
  if (!chavePixValida(chave) || !nome || nome.length > 25 || !cidade || cidade.length > 15
    || !Number.isInteger(config.valor_centavos) || config.valor_centavos < 1 || config.valor_centavos > 99999999) {
    throw new Error("Confira valor, chave PIX, nome (até 25 caracteres) e cidade (até 15 caracteres) do recebedor.");
  }
  const campo = (id: string, valor: string) => {
    const tamanho = new TextEncoder().encode(valor).length;
    if (tamanho > 99) throw new Error("Dados PIX excedem o tamanho permitido.");
    return `${id}${String(tamanho).padStart(2, "0")}${valor}`;
  };
  const payload = campo("00", "01") + campo("26", campo("00", "br.gov.bcb.pix") + campo("01", chave))
    + campo("52", "0000") + campo("53", "986") + campo("54", (config.valor_centavos / 100).toFixed(2))
    + campo("58", "BR") + campo("59", nome) + campo("60", cidade) + campo("62", campo("05", "***")) + "6304";
  return payload + crc16Pix(payload);
}
