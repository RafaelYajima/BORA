import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import { hojeISO, formatarData, inicioEvento, eventoEncerrado } from "../src/lib/format";
import { gerarIcs } from "../src/lib/calendario";
import { destinoInterno } from "../src/lib/navegacao";
import { textoPopup } from "../src/lib/mapa-texto";
import { calcularPontuacao, rankingPorResumo } from "../src/lib/pontuacao";
import { endpointPushPermitido, escaparHtml } from "../supabase/functions/_shared/push";
import { ListaEventos } from "../src/components/eventos-lista";
import type { Evento } from "../src/lib/types";

async function main() {
  for (const tz of ["UTC", "America/Sao_Paulo", "Asia/Tokyo"]) {
    process.env.TZ = tz;
    assert.equal(hojeISO(new Date("2026-11-29T04:00:00Z")), "2026-11-29");
    assert.equal(hojeISO(new Date("2026-11-29T01:00:00Z")), "2026-11-28");
    assert.equal(hojeISO(new Date("2027-01-01T02:00:00Z")), "2026-12-31");
    assert.equal(inicioEvento("2026-11-29", "19:00").toISOString(), "2026-11-29T22:00:00.000Z");
  }
  assert.equal(formatarData("26/11/112026"), "26/11/112026");
  assert.equal(formatarData("2026-02-30"), "2026-02-30");
  assert.match(formatarData("2028-02-29"), /29 de fevereiro de 2028/);
  assert.ok(Number.isNaN(inicioEvento("2026-02-30", "19:00").getTime()));
  assert.ok(Number.isNaN(inicioEvento("2026-11-29", "24:10").getTime()));
  const e = { data_evento: "2026-11-29", hora_evento: "19:00:00" };
  assert.equal(eventoEncerrado(e, Date.parse("2026-11-29T21:59:00Z")), false);
  assert.equal(eventoEncerrado(e, Date.parse("2026-11-29T22:00:00Z")), true);
  console.log("OK datas, fusos, madrugada, virada de ano, entrada inválida e horário encerrado");

  const evento: Evento = {
    id: "evento", grupo_id: "grupo", criador_id: "autor", nome: "🎉".repeat(90), descricao: "A, B; C\nD",
    ...e, local_evento: null, latitude: null, longitude: null, publico: false, criado_em: "2026-11-01T00:00:00Z",
  };
  const ics = gerarIcs(evento);
  assert.match(ics, /DTSTART:20261129T220000Z/);
  assert.match(ics, /DTEND:20261129T230000Z/);
  assert.ok(ics.split("\r\n").every((linha) => Buffer.byteLength(linha, "utf8") <= 75));
  assert.match(ics, /A\\, B\\; C\\nD/);
  console.log("OK calendário UTC e quebra de linhas por bytes UTF-8");

  for (const destino of ["https://evil.test", "//evil.test", "/\\evil.test", "/%5cevil.test", "/%2f%2fevil.test", "/\nevil.test"]) {
    assert.equal(destinoInterno(destino), "/dashboard");
  }
  assert.equal(destinoInterno("/grupos/entrar?codigo=TESTE1"), "/grupos/entrar?codigo=TESTE1");
  console.log("OK destino interno seguro e continuidade do convite");

  const dom = new JSDOM("<html><body><div id='root'></div></body></html>", { url: "https://bora.test" });
  const titulo = '<img src=x onerror="alert(1)"><script>alert(1)</script>';
  const popup = textoPopup(titulo, dom.window.document);
  assert.equal(popup.textContent, titulo);
  assert.equal(popup.querySelector("img,script"), null);
  assert.equal(popup.children.length, 0);
  console.log("OK títulos de mapas não são interpretados como HTML");

  const ranking = calcularPontuacao([{ usuario_id: "ativo" }], [{
    id: "e", criador_id: "banido", ...e,
    presencas: [{ usuario_id: "banido", status: "vou", respondido_em: "2026-01-01T00:00:00Z" }],
  }], [{ usuario_id: "banido" }]);
  assert.deepEqual(ranking.map((r) => r.usuarioId), ["ativo"]);
  const resumo = rankingPorResumo([{ usuario_id: "ativo", bonus: 200, contagens: {
    eventos_criados: 2, presencas_confirmadas: 3, presencas_antecipadas: 1, mensagens: 160,
  } }]);
  assert.equal(resumo[0].pontos, 258);
  console.log("OK ranking exclui ex-membros e soma contagens/bônus canônicos");

  for (const endpoint of ["https://127.0.0.1/push", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://evil.test@fcm.googleapis.com/x", "https://fcm.googleapis.com:444/x", "file:///tmp/a"]) {
    assert.equal(endpointPushPermitido(endpoint), false);
  }
  for (const endpoint of ["https://fcm.googleapis.com/fcm/send/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/Qx", "https://wns.notify.windows.com/x"]) {
    assert.equal(endpointPushPermitido(endpoint), true);
  }
  assert.equal(escaparHtml('<a href="x">&'), "&lt;a href=&quot;x&quot;&gt;&amp;");
  console.log("OK allowlist de provedores push e escape de e-mail");

  // Regressão real de React: a mesma instância recebe outro conjunto ao trocar abas.
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(dom.window.document.getElementById("root")!);
  await act(async () => { root.render(createElement(ListaEventos, { eventos: [{ ...evento, nome: "Lista A" }], usuarioId: "ativo", historico: true })); });
  assert.match(dom.window.document.body.textContent!, /Lista A/);
  await act(async () => { root.render(createElement(ListaEventos, { eventos: [{ ...evento, id: "outro", nome: "Lista B" }], usuarioId: "ativo", historico: true })); });
  assert.match(dom.window.document.body.textContent!, /Lista B/);
  assert.doesNotMatch(dom.window.document.body.textContent!, /Lista A/);
  await act(async () => { root.unmount(); });
  dom.window.close();
  console.log("OK troca de lista/aba na mesma instância React não conserva eventos antigos");
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
