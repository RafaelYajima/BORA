"use client";

import { useId, useState } from "react";
import { Banknote, QrCode, Wallet } from "lucide-react";
import { validarCamposPagamento, type CampoPagamento, type FormasAceitas } from "@/lib/pagamentos";

export function PagamentoCampos(p: {
  cobrar: boolean; onCobrar: (v: boolean) => void;
  valor: string; onValor: (v: string) => void;
  forma: FormasAceitas; onForma: (v: FormasAceitas) => void;
  bloqueado?: boolean;
  mostrarErros?: boolean;
  chave: string; onChave: (v: string) => void;
  recebedor: string; onRecebedor: (v: string) => void;
  cidade: string; onCidade: (v: string) => void;
}) {
  const id = useId();
  const [tocados, setTocados] = useState<Partial<Record<CampoPagamento, boolean>>>({});
  const erros = validarCamposPagamento(p);
  const erro = (campo: CampoPagamento) => (p.mostrarErros || tocados[campo]) ? erros[campo] : undefined;
  const atributos = (campo: CampoPagamento) => ({
    className: "input",
    "data-pagamento-campo": campo,
    "aria-required": true as const,
    "aria-invalid": !!erro(campo),
    "aria-describedby": `${id}-${campo}-ajuda${erro(campo) ? ` ${id}-${campo}-erro` : ""}`,
    onBlur: () => setTocados((atuais) => ({ ...atuais, [campo]: true })),
  });
  const mensagem = (campo: CampoPagamento) => erro(campo) ? <p id={`${id}-${campo}-erro`} role="alert" className="mt-1 text-xs font-semibold text-danger">{erro(campo)}</p> : null;
  return <fieldset disabled={p.bloqueado} className="space-y-3 rounded-xl border border-line p-4 disabled:opacity-75">
    <legend className="px-1 font-semibold text-ink">Pagamento do evento</legend>
    <label className="flex items-center gap-2 text-sm font-semibold">
      <input type="checkbox" checked={p.cobrar} onChange={(e) => p.onCobrar(e.target.checked)} />
      Cobrar participação neste evento
    </label>
    <p className="text-xs text-muted">Opcional. Desmarcado: sem cobrança. Não há taxa do BORA nem processamento bancário pelo app.</p>
    {p.cobrar && <>
      {p.bloqueado && <p className="text-xs font-semibold text-muted">Pagamento bloqueado para edição: este evento já tem registros financeiros. As condições originais serão mantidas.</p>}
      <fieldset className="space-y-2">
        <legend className="label">Formas de pagamento aceitas</legend>
        <div className="relative isolate grid max-w-md grid-cols-3 rounded-xl border border-line bg-soft p-1">
          <span aria-hidden="true" style={{ width: "calc((100% - 0.5rem) / 3)" }}
            className={`pointer-events-none absolute bottom-1 left-1 top-1 -z-10 rounded-lg bg-primary shadow-sm transition-transform duration-200 ease-out motion-reduce:transition-none ${p.forma === "ambos" ? "translate-x-[200%]" : p.forma === "dinheiro" ? "translate-x-full" : "translate-x-0"}`} />
          {(["pix", "dinheiro", "ambos"] as const).map((forma) => {
            const Icone = forma === "pix" ? QrCode : forma === "dinheiro" ? Banknote : Wallet;
            return <label key={forma} className="min-w-0 cursor-pointer has-[:disabled]:cursor-not-allowed">
              <input className="peer sr-only" type="radio" name={`${id}-formas-aceitas`} value={forma}
                checked={p.forma === forma} onChange={() => p.onForma(forma)} />
              <span className={`flex min-h-11 items-center justify-center gap-2 rounded-lg px-2 py-2 text-xs font-semibold transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary motion-reduce:transition-none sm:text-sm ${p.forma === forma ? "text-white" : "text-muted hover:text-ink"}`}>
                <Icone size={17} className="hidden sm:block" aria-hidden="true" />{forma === "pix" ? "PIX" : forma === "dinheiro" ? "Dinheiro" : "Ambos"}
              </span>
            </label>;
          })}
        </div>
        <p className="text-xs text-muted">Você define o que o evento aceita. Com ambos, cada participante escolhe PIX ou dinheiro ao informar o pagamento.</p>
      </fieldset>
      <div className="space-y-3">
        <div>
          <label className="label" htmlFor={`${id}-valor`}>Valor por participante (R$)</label>
          <input id={`${id}-valor`} {...atributos("valor")} inputMode="decimal" placeholder="Ex: 25,00"
            maxLength={9} value={p.valor} onChange={(e) => p.onValor(e.target.value)} />
          {mensagem("valor")}
          <p id={`${id}-valor-ajuda`} className="mt-1 text-xs text-muted">Use vírgula ou ponto para centavos, sem separador de milhar.</p>
        </div>
        {(p.forma !== "dinheiro") && <div className="space-y-3 rounded-lg bg-soft p-3">
          <div>
            <label className="label" htmlFor={`${id}-chave`}>Chave PIX do recebedor</label>
            <input id={`${id}-chave`} {...atributos("chave")} autoComplete="off" maxLength={77} value={p.chave} onChange={(e) => p.onChave(e.target.value)} />
            {mensagem("chave")}
            <p id={`${id}-chave-ajuda`} className="mt-1 text-xs text-muted">CPF/CNPJ somente números, e-mail, chave aleatória ou telefone com +55 e DDD. A chave será visível aos membros ativos do grupo; prefira uma chave aleatória.</p>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-recebedor`}>Nome do recebedor (até 25 caracteres)</label>
            <input id={`${id}-recebedor`} {...atributos("recebedor")} maxLength={25} value={p.recebedor} onChange={(e) => p.onRecebedor(e.target.value)} />
            {mensagem("recebedor")}
            <span id={`${id}-recebedor-ajuda`} className="sr-only">Até 25 caracteres, convertido para letras sem acentos.</span>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-cidade`}>Cidade do recebedor (até 15 caracteres)</label>
            <input id={`${id}-cidade`} {...atributos("cidade")} maxLength={15} value={p.cidade} onChange={(e) => p.onCidade(e.target.value)} />
            {mensagem("cidade")}
            <span id={`${id}-cidade-ajuda`} className="sr-only">Até 15 caracteres, convertido para letras sem acentos.</span>
          </div>
          <p className="text-xs text-muted">O BORA gera QR e PIX Copia e Cola estáticos. O pagamento acontece no banco, sem confirmação automática. Nome e cidade serão convertidos para letras sem acentos.</p>
        </div>}
      </div>
      <p className="text-xs text-muted">O participante informa o pagamento e o organizador confere o recebimento. Após o primeiro registro, valor, formas e destinatário ficam bloqueados para preservar o histórico. Eventos/grupos com registros não podem ser excluídos. Pagamento não substitui confirmação de presença ou check-in.</p>
    </>}
  </fieldset>;
}
