/** Aceita somente caminhos internos normalizados; rejeita //, barras invertidas e controles. */
export function destinoInterno(valor: string | null | undefined, padrao = "/dashboard") {
  if (!valor || !valor.startsWith("/") || valor.startsWith("//") || /%(2f|5c)/i.test(valor) || /[\\\u0000-\u0020\u007f]/.test(valor)) return padrao;
  try {
    const url = new URL(valor, "https://bora.invalid");
    if (url.origin !== "https://bora.invalid") return padrao;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch { return padrao; }
}
