"use client";

export function PagamentoCampos(p: {
  cobrar: boolean; onCobrar: (v: boolean) => void;
  valor: string; onValor: (v: string) => void;
  pix: boolean; onPix: (v: boolean) => void;
  dinheiro: boolean; onDinheiro: (v: boolean) => void;
  chave: string; onChave: (v: string) => void;
  recebedor: string; onRecebedor: (v: string) => void;
  cidade: string; onCidade: (v: string) => void;
}) {
  return <fieldset className="space-y-3 rounded-xl border border-line p-4">
    <legend className="px-1 font-semibold text-ink">Pagamento do evento</legend>
    <label className="flex items-center gap-2 text-sm font-semibold">
      <input type="checkbox" checked={p.cobrar} onChange={(e) => p.onCobrar(e.target.checked)} />
      Cobrar participação neste evento
    </label>
    <p className="text-xs text-muted">Opcional. Desmarcado: sem cobrança. Não há taxa do BORA nem processamento bancário pelo app.</p>
    {p.cobrar && <>
      <div>
        <label className="label" htmlFor="pagamento-valor">Valor por participante (R$)</label>
        <input id="pagamento-valor" className="input" inputMode="decimal" placeholder="Ex: 25,00" required
          maxLength={9} value={p.valor} onChange={(e) => p.onValor(e.target.value)} />
        <p className="mt-1 text-xs text-muted">Use vírgula ou ponto para centavos, sem separador de milhar.</p>
      </div>
      <fieldset className="space-y-2">
        <legend className="label">Formas aceitas (selecione ao menos uma)</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={p.pix} onChange={(e) => p.onPix(e.target.checked)} />PIX</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={p.dinheiro} onChange={(e) => p.onDinheiro(e.target.checked)} />Dinheiro</label>
        </div>
      </fieldset>
      {p.pix && <div className="space-y-3 rounded-lg bg-soft p-3">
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
      <p className="text-xs text-muted">O participante informa o pagamento e o organizador confere o recebimento. Após o primeiro registro, valor, formas e destinatário ficam bloqueados para preservar o histórico. Eventos/grupos com registros não podem ser excluídos. Pagamento não substitui confirmação de presença ou check-in.</p>
    </>}
  </fieldset>;
}
