/** Endpoints de provedores conhecidos: nunca fazer fetch de uma URL arbitrária do cliente. */
export function endpointPushPermitido(endpoint: string) {
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.username && !url.password && (!url.port || url.port === "443")
      && [
        /^(fcm|android)\.googleapis\.com$/,
        /^updates\.push\.services\.mozilla\.com$/,
        /^web\.push\.apple\.com$/,
        /^[a-z0-9-]+\.notify\.windows\.com$/,
      ].some((host) => host.test(url.hostname));
  } catch { return false; }
}

export function escaparHtml(texto: string) {
  return texto.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}
