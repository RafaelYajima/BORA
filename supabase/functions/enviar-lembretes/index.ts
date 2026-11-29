// Deploy: supabase functions deploy enviar-lembretes --no-verify-jwt
// Autenticada exclusivamente pelo CRON_SECRET, nunca pela sessão de um usuário.
// @deno-types="npm:@types/web-push@3.6.4"
import webpush from "npm:web-push@3.6.7";
import { endpointPushPermitido, escaparHtml } from "../_shared/push.ts";

type Pendente = {
  lembrete_id: string; evento_id: string; evento_nome: string; inicio: string;
  local_evento: string | null; usuario_id: string; email: string;
  canal: "push" | "email"; janela: "24h" | "1h";
};
type Inscricao = { endpoint: string; p256dh: string; auth: string };

Deno.serve(async (req) => {
  const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), {
    status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
  if (req.method !== "POST") return json({ erro: "Método não permitido" }, 405);
  const segredo = Deno.env.get("CRON_SECRET");
  if (!segredo || req.headers.get("x-cron-secret") !== segredo) return json({ erro: "Não autorizado" }, 401);
  const url = Deno.env.get("SUPABASE_URL"), chave = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !chave) return json({ erro: "Configuração do serviço incompleta" }, 500);
  const cabecalhos = { apikey: chave, Authorization: `Bearer ${chave}`, "Content-Type": "application/json" };
  const rest = async (caminho: string, method = "GET", body?: unknown) => {
    const r = await fetch(`${url}/rest/v1/${caminho}`, {
      method, headers: cabecalhos, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10000), redirect: "error",
    });
    if (!r.ok) throw new Error(`REST ${r.status}`); // não registrar dados pessoais ou tokens
    const texto = await r.text();
    return texto ? JSON.parse(texto) : null;
  };
  let processados = 0, enviados = 0, erros = 0;
  const inicioExecucao = Date.now();
  try {
    const pendentes = await rest("rpc/buscar_lembretes_pendentes", "POST", {}) as Pendente[];
    for (const item of pendentes) {
      if (Date.now() - inicioExecucao > 45000) break; // restante fica na fila, sem claim
      const token = await rest("rpc/reservar_lembrete", "POST", { p_lembrete: item.lembrete_id, p_janela: item.janela }) as string | null;
      if (!token) continue;
      processados++;
      let sucesso = false;
      try {
        const horario = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }).format(new Date(item.inicio));
        const corpo = `${item.evento_nome}: ${horario}.${item.local_evento ? ` Local: ${item.local_evento}.` : ""}`;
        if (item.canal === "push") {
          const publico = Deno.env.get("VAPID_PUBLIC_KEY"), privado = Deno.env.get("VAPID_PRIVATE_KEY");
          if (!publico || !privado) throw new Error("VAPID não configurado");
          const inscricoes = await rest(`push_subscriptions?usuario_id=eq.${encodeURIComponent(item.usuario_id)}&select=endpoint,p256dh,auth`) as Inscricao[];
          const resultados = await Promise.all(inscricoes.map(async (s) => {
            if (!endpointPushPermitido(s.endpoint)) return false;
            try {
              // Biblioteca implementa VAPID/JWS correto e criptografia aes128gcm do payload.
              const detalhes = webpush.generateRequestDetails({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify({
                title: "BORA! Lembrete de encontro", body: corpo,
                url: `/checkin?evento=${item.evento_id}`, tag: `bora-${item.evento_id}-${item.janela}`,
              }), { TTL: 3600, urgency: "high", vapidDetails: {
                subject: Deno.env.get("VAPID_SUBJECT") ?? "mailto:contato@bora.app", publicKey: publico, privateKey: privado,
              } });
              const r = await fetch(s.endpoint, {
                method: "POST", headers: detalhes.headers, body: new Uint8Array(detalhes.body ?? []),
                signal: AbortSignal.timeout(10000), redirect: "error",
              });
              if (r.status === 404 || r.status === 410) await rest(`push_subscriptions?endpoint=eq.${encodeURIComponent(s.endpoint)}`, "DELETE");
              return r.ok;
            } catch { return false; }
          }));
          // Pelo menos um dispositivo recebeu. Entrega push é at-least-once em retries/crashes.
          sucesso = resultados.some(Boolean);
        } else {
          const apiKey = Deno.env.get("RESEND_API_KEY"), from = Deno.env.get("EMAIL_FROM");
          if (!apiKey || !from) throw new Error("E-mail não configurado");
          const r = await fetch("https://api.resend.com/emails", {
            method: "POST", signal: AbortSignal.timeout(10000), redirect: "error",
            headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Idempotency-Key": `bora-${item.lembrete_id}-${item.janela}` },
            body: JSON.stringify({ from, to: [item.email], subject: `Lembrete: ${item.evento_nome}`, html: `<p>${escaparHtml(corpo)}</p>` }),
          });
          sucesso = r.ok;
        }
      } catch { sucesso = false; }
      const finalizado = await rest("rpc/finalizar_lembrete", "POST", {
        p_lembrete: item.lembrete_id, p_janela: item.janela, p_token: token, p_sucesso: sucesso,
      });
      if (sucesso && finalizado) enviados++; else erros++;
    }
    return json({ processados, enviados, erros });
  } catch {
    return json({ erro: "Falha no processamento dos lembretes", processados, enviados, erros }, 500);
  }
});
