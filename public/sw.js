self.addEventListener("push", (event) => {
  let dados = {};
  try {
    dados = event.data ? event.data.json() : {};
  } catch {
    dados = {};
  }
  const titulo = dados.title || "BORA! Lembrete de encontro";
  const corpo = dados.body || "Seu encontro começa em breve. Confira o cronograma!";
  event.waitUntil(
    self.registration.showNotification(titulo, {
      body: corpo,
      tag: dados.tag || "bora-lembrete",
      data: { url: dados.url || "/dashboard" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const valor = event.notification.data?.url;
  const url = new URL(typeof valor === "string" ? valor : "/dashboard", self.location.origin);
  const destino = url.origin === self.location.origin ? url.href : `${self.location.origin}/dashboard`;
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((janelas) => {
      const existente = janelas.find((janela) => janela.url === destino && "focus" in janela);
      if (existente) return existente.focus();
      return clients.openWindow(destino);
    }),
  );
});
