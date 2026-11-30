"use client";

import { useId } from "react";
import { Banknote, QrCode } from "lucide-react";
import type { FormaPagamento } from "@/lib/pagamentos";

export function PagamentoCampos(p: {
  cobrar: boolean; onCobrar: (v: boolean) => void;
  valor: string; onValor: (v: string) => void;
  forma: FormaPagamento | null; onForma: (v: FormaPagamento) => void;
  bloqueado?: boolean;
  legadoDuasFormas?: boolean;
  chave: string; onChave: (v: string) => void;
  recebedor: string; onRecebedor: (v: string) => void;
  cidade: string; onCidade: (v: string) => void;
}) {
  const id = useId();
  return <fieldset disabled={p.bloqueado} className="space-y-3 rounded-xl border border-line p-4 disabled:opacity-75">
    <legend className="px-1 font-semibold text-ink">Pagamento do evento</legend>
    <label className="flex items-center gap-2 text-sm font-semibold">
      <input type="checkbox" checked={p.cobrar} onChange={(e) => p.onCobrar(e.target.checked)} />
      Cobrar participação neste evento
    </label>
    <p className="text-xs text-muted">Opcional. Desmarcado: sem cobrança. Não há taxa do BORA nem processamento bancário pelo app.</p>
    {p.cobrar && <>
      {p.bloqueado && <p className="text-xs font-semibold text-muted">Pagamento bloqueado para edição: este evento já tem registros financeiros. As condições originais serão mantidas.</p>}
      {p.legadoDuasFormas && p.forma === null && <p className="text-xs text-muted">
        Configuração anterior: PIX e dinheiro.{p.bloqueado ? " Mantida para preservar os pagamentos existentes." : " Para alterar a cobrança, escolha apenas uma opção abaixo. Sem escolha, a configuração anterior será preservada."}
      </p>}
      {!(p.bloqueado && p.legadoDuasFormas) && <fieldset className="space-y-2">
        <legend className="label">Forma de pagamento</legend>
        <div className="relative isolate grid max-w-sm grid-cols-2 rounded-xl border border-line bg-soft p-1">
          {p.forma !== null && <span aria-hidden="true"
            className={`pointer-events-none absolute bottom-1 left-1 top-1 -z-10 w-[calc(50%-0.25rem)] rounded-lg bg-primary shadow-sm transition-transform duration-200 ease-out motion-reduce:transition-none ${p.forma === "dinheiro" ? "translate-x-full" : "translate-x-0"}`} />}
          {(["pix", "dinheiro"] as const).map((forma) => {
            const Icone = forma === "pix" ? QrCode : Banknote;
            return <label key={forma} className="min-w-0 cursor-pointer has-[:disabled]:cursor-not-allowed">
              <input className="peer sr-only" type="radio" name={`${id}-forma`} value={forma}
                checked={p.forma === forma} onChange={() => p.onForma(forma)} />
              <span className={`flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary motion-reduce:transition-none ${p.forma === forma ? "text-white" : "text-muted hover:text-ink"}`}>
                <Icone size={17} aria-hidden="true" />{forma === "pix" ? "PIX" : "Dinheiro"}
              </span>
            </label>;
          })}
        </div>
        <p className="text-xs text-muted">Escolha uma opção: PIX ou dinheiro, nunca as duas.</p>
      </fieldset>}
      <fieldset disabled={p.forma === null} className="space-y-3">
        <div>
          <label className="label" htmlFor={`${id}-valor`}>Valor por participante (R$)</label>
          <input id={`${id}-valor`} className="input" inputMode="decimal" placeholder="Ex: 25,00" required
            maxLength={9} value={p.valor} onChange={(e) => p.onValor(e.target.value)} />
          <p className="mt-1 text-xs text-muted">Use vírgula ou ponto para centavos, sem separador de milhar.</p>
        </div>
        {(p.forma === "pix" || (p.legadoDuasFormas && p.forma === null)) && <div className="space-y-3 rounded-lg bg-soft p-3">
          <div>
            <label className="label" htmlFor="pix-chave">Chave PIX do recebedor</label>
            <input id="pix-chave" className="input" autoComplete="off" required maxLength={77} value={p.chave} onChange={(e) => p.onChave(e.target.value)} />
            <p className="mt-1 text-xs text-muted">CPF/CNPJ somente números, e-mail, chave aleatória ou telefone com +55 e DDD. A chave será visível aos membros ativos do grupo; prefira uma chave aleatória.</p>
          </div>
          <div>
            <label className="label" htmlFor="pix-recebedor">Nome do recebedor (até 25 caracteres)</label>
            <input id="pix-recebedor" className="input" required maxLength={25} value={p.recebedor} onChange={(e) => p.onRecebedor(e.target.value)} />
          </div>
          <div>
            <label className="label" htmlFor="pix-cidade">Cidade do recebedor (até 15 caracteres)</label>
            <input id="pix-cidade" className="input" required maxLength={15} value={p.cidade} onChange={(e) => p.onCidade(e.target.value)} />
          </div>
          <p className="text-xs text-muted">O BORA gera QR e PIX Copia e Cola estáticos. O pagamento acontece no banco, sem confirmação automática. Nome e cidade serão convertidos para letras sem acentos.</p>
        </div>}
      </fieldset>
      <p className="text-xs text-muted">O participante informa o pagamento e o organizador confere o recebimento. Após o primeiro registro, valor, formas e destinatário ficam bloqueados para preservar o histórico. Eventos/grupos com registros não podem ser excluídos. Pagamento não substitui confirmação de presença ou check-in.</p>
    </>}
  </fieldset>;
}
