"use client";

import { useState } from "react";

/** Erros locais próximos ao campo; falhas de rede/servidor continuam no alerta do formulário. */
export function useValidacaoCampos(erros: Partial<Record<string, string>>) {
  const [tentou, setTentou] = useState(false);
  const [tocados, setTocados] = useState<Record<string, boolean>>({});
  const mensagem = (campo: string) => (tentou || tocados[campo]) ? erros[campo] : undefined;
  const tocar = (campo: string) => setTocados((atual) => ({ ...atual, [campo]: true }));
  return {
    validar(form: HTMLFormElement) {
      setTentou(true);
      const campo = Object.keys(erros).find((chave) => erros[chave]);
      if (!campo) return true;
      const input = form.elements.namedItem(campo);
      if (input instanceof HTMLElement) input.focus();
      return false;
    },
    atributos(campo: string) {
      return {
        "aria-invalid": !!mensagem(campo),
        "aria-describedby": mensagem(campo) ? `${campo}-erro` : undefined,
        onInvalid: () => tocar(campo),
      };
    },
    aviso(campo: string) {
      return mensagem(campo) ? <p id={`${campo}-erro`} role="alert" className="mt-1 text-xs font-semibold text-danger">{mensagem(campo)}</p> : null;
    },
  };
}

export function errosSenha(senha: string, confirmacao: string, opcional = false) {
  if (opcional && !senha && !confirmacao) return {};
  return {
    senha: senha.length < 6 ? "A senha precisa ter pelo menos 6 caracteres." : undefined,
    confirmacao: senha !== confirmacao ? "As senhas não coincidem. Repita a senha informada acima." : undefined,
  };
}
