import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
// @deno-types="npm:@types/web-push@3.6.4"
import webpush from "npm:web-push@3.6.7";

Deno.test("Web Push gera payload criptografado e JWT ES256 verificável em P1363", async () => {
  const vapid = webpush.generateVAPIDKeys();
  const dispositivo = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const p256dh = Buffer.from(await crypto.subtle.exportKey("raw", dispositivo.publicKey)).toString("base64url");
  const auth = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
  const detalhes = webpush.generateRequestDetails({
    endpoint: "https://fcm.googleapis.com/fcm/send/fixture", keys: { p256dh, auth },
  }, JSON.stringify({ title: "Encontro privado", body: "Não aparece em texto puro" }), {
    TTL: 3600, vapidDetails: { subject: "mailto:teste@example.test", publicKey: vapid.publicKey, privateKey: vapid.privateKey },
  });
  assert.equal(detalhes.headers["Content-Encoding"], "aes128gcm");
  assert.ok(detalhes.body && detalhes.body.length > 0);
  assert.equal(detalhes.body.toString().includes("Encontro privado"), false);
  const autorizacao = String(detalhes.headers.Authorization);
  const jwt = autorizacao.match(/t=([^,]+)/)![1];
  const [header, payload, assinatura] = jwt.split(".");
  assert.equal(Buffer.from(assinatura, "base64url").length, 64);
  const chave = await crypto.subtle.importKey("raw", Buffer.from(vapid.publicKey, "base64url"), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.equal(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, chave,
    Buffer.from(assinatura, "base64url"), new TextEncoder().encode(`${header}.${payload}`)), true);
});
