import assert from "node:assert/strict";
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";
import { hojeISO, formatarData, inicioEvento, eventoEncerrado } from "../src/lib/format";
import { gerarIcs } from "../src/lib/calendario";
import { destinoInterno } from "../src/lib/navegacao";
import { textoPopup } from "../src/lib/mapa-texto";
import { calcularPontuacao, rankingPorResumo } from "../src/lib/pontuacao";
import { endpointPushPermitido, escaparHtml } from "../supabase/functions/_shared/push";
import { validarCamposPagamento, crc16Pix, gerarPixCopiaCola, lerCentavos, chavePixValida, formasAceitas, type FormasAceitas, type FormaPagamento } from "../src/lib/pagamentos";
import { avisoPro, diasRestantesPro, mesesPro, medalhaPro, proVigente, PRECOS_PRO } from "../src/lib/pro";
import { validarMidiaPro } from "../src/lib/pro-media";
import { Avatar } from "../src/components/ui";
import { PagamentoCampos } from "../src/components/pagamento-campos";
import { PagamentoEvento } from "../src/components/pagamento-evento";
import { createClient } from "../src/lib/supabase/client";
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

  assert.equal(crc16Pix("123456789"), "29B1"); // vetor padrão CRC-16/CCITT-FALSE
  for (const [entrada, esperado] of [["25,90",2590],["25.9",2590],["0,01",1],["999999,99",99999999],["25",2500]] as const) assert.equal(lerCentavos(entrada),esperado);
  for (const valor of ["0","-1","1e3","25,001","1.000,00","NaN","1000000"]) assert.equal(lerCentavos(valor),null);
  const configPix={valor_centavos:2590,pix_chave:"recebedor@example.test",pix_nome:"José da Silva",pix_cidade:"Araçatuba"};
  const codigo=gerarPixCopiaCola(configPix);
  const parseTlv=(texto:string) => {
    const campos:Record<string,string>={};
    while(texto.length) {
      const tag=texto.slice(0,2), tamanho=Number(texto.slice(2,4));
      assert.ok(Number.isFinite(tamanho) && tamanho>0);
      campos[tag]=texto.slice(4,4+tamanho); assert.equal(campos[tag].length,tamanho);
      texto=texto.slice(4+tamanho);
    }
    return campos;
  };
  const campos=parseTlv(codigo);
  assert.equal(campos["00"],"01"); assert.equal(campos["53"],"986"); assert.equal(campos["54"],"25.90");
  assert.equal(campos["59"],"JOSE DA SILVA"); assert.equal(campos["60"],"ARACATUBA");
  assert.equal(parseTlv(campos["26"])["01"],configPix.pix_chave);
  assert.equal(parseTlv(campos["62"])["05"],"***");
  assert.equal(codigo.slice(-4),crc16Pix(codigo.slice(0,-4)));
  for (const chave of ["12345678901","recebedor@example.test","+5518999999999","123e4567-e89b-12d3-a456-426614174000"]) assert.ok(chavePixValida(chave));
  assert.throws(()=>gerarPixCopiaCola({...configPix,pix_chave:"https://invalido.test"}));
  assert.throws(()=>gerarPixCopiaCola({...configPix,valor_centavos:0}));
  assert.throws(()=>gerarPixCopiaCola({...configPix,pix_nome:"💰"}));
  console.log("OK centavos exatos, validação PIX, TLV e vetor CRC-16 conhecido");

  // Regressão real de React: a mesma instância recebe outro conjunto ao trocar abas.
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(dom.window.document.getElementById("root")!);
  await act(async () => { root.render(createElement(ListaEventos, { eventos: [{ ...evento, nome: "Lista A" }], usuarioId: "ativo", historico: true })); });
  assert.match(dom.window.document.body.textContent!, /Lista A/);
  await act(async () => { root.render(createElement(ListaEventos, { eventos: [{ ...evento, id: "outro", nome: "Lista B" }], usuarioId: "ativo", historico: true })); });
  assert.match(dom.window.document.body.textContent!, /Lista B/);
  assert.doesNotMatch(dom.window.document.body.textContent!, /Lista A/);
  await act(async () => { root.unmount(); });
  console.log("OK troca de lista/aba na mesma instância React não conserva eventos antigos");

  // Organizador configura o conjunto aceito; "ambos" não é uma forma de pagamento individual.
  assert.deepEqual(formasAceitas("pix"),{aceita_pix:true,aceita_dinheiro:false});
  assert.deepEqual(formasAceitas("dinheiro"),{aceita_pix:false,aceita_dinheiro:true});
  assert.deepEqual(formasAceitas("ambos"),{aceita_pix:true,aceita_dinheiro:true});
  function CamposTeste({bloqueado=false,inicial="pix"}:{bloqueado?:boolean;inicial?:FormasAceitas}) {
    const [forma,setForma]=useState<FormasAceitas>(inicial);
    return createElement(PagamentoCampos,{
      cobrar:true,onCobrar:()=>{},valor:"25,90",onValor:()=>{},forma,onForma:setForma,bloqueado,
      chave:"recebedor@example.test",onChave:()=>{},recebedor:"BORA TESTE",onRecebedor:()=>{},cidade:"ARACATUBA",onCidade:()=>{},
    });
  }
  const rootCampos=createRoot(dom.window.document.getElementById("root")!);
  const radios=()=>Array.from(dom.window.document.querySelectorAll<HTMLInputElement>('input[type="radio"]'));
  try {
    await act(async()=>{rootCampos.render(createElement(CamposTeste));});
    assert.equal(radios().length,3);
    assert.ok(radios().every(r=>r.name===radios()[0].name));
    assert.deepEqual(radios().map(r=>r.checked),[true,false,false]);
    assert.equal(dom.window.document.querySelectorAll('input[type="checkbox"]').length,1);
    for (const valor of ["dinheiro","ambos","pix","ambos","dinheiro","pix"]) {
      await act(async()=>{radios().find(r=>r.value===valor)!.click();});
      assert.equal(radios().filter(r=>r.checked).length,1);
      assert.equal(radios().find(r=>r.checked)?.value,valor);
      assert.equal(!!dom.window.document.querySelector('[data-pagamento-campo="chave"]'),valor!=="dinheiro");
      const indicador=dom.window.document.querySelector('span[aria-hidden="true"]');
      assert.ok(indicador?.className.includes(valor==="ambos" ? "translate-x-[200%]" : valor==="dinheiro" ? "translate-x-full" : "translate-x-0"));
    }
    await act(async()=>{rootCampos.render(createElement(CamposTeste,{key:"ambos",inicial:"ambos"}));});
    assert.deepEqual(radios().map(r=>r.checked),[false,false,true]);
    assert.ok(dom.window.document.querySelector('[data-pagamento-campo="chave"]'));
    await act(async()=>{rootCampos.render(createElement(CamposTeste,{key:"bloqueado",bloqueado:true,inicial:"ambos"}));});
    assert.ok(radios().every(r=>r.matches(":disabled")));
    await act(async()=>{radios()[0].click();});
    assert.deepEqual(radios().map(r=>r.checked),[false,false,true]);
    console.log("OK organizador escolhe PIX/dinheiro/ambos, campos PIX e bloqueio preservados");
  } finally { await act(async()=>{rootCampos.unmount();}); }

  const pagamentoValido = { cobrar: true, forma: "pix" as FormasAceitas, valor: "10", chave: "recebedor@example.test", recebedor: "Rafael", cidade: "Araçatuba" };
  assert.deepEqual(validarCamposPagamento(pagamentoValido), {});
  assert.deepEqual(Object.keys(validarCamposPagamento({ ...pagamentoValido, chave: "1".repeat(26) })), ["chave"]);
  assert.deepEqual(Object.keys(validarCamposPagamento({ ...pagamentoValido, valor: "0", chave: "", recebedor: "💰", cidade: " ".repeat(4) })), ["valor", "chave", "recebedor", "cidade"]);
  assert.deepEqual(Object.keys(validarCamposPagamento({ ...pagamentoValido, recebedor: "A".repeat(26), cidade: "A".repeat(16) })), ["recebedor", "cidade"]);
  assert.deepEqual(validarCamposPagamento({ ...pagamentoValido, forma: "dinheiro", chave: "", recebedor: "", cidade: "" }), {});
  assert.deepEqual(validarCamposPagamento({ ...pagamentoValido, cobrar: false, valor: "", chave: "" }), {});
  assert.deepEqual(validarCamposPagamento({ ...pagamentoValido, bloqueado: true, valor: "", chave: "" }), {});
  const rootErros = createRoot(dom.window.document.getElementById("root")!);
  const renderCampos = (alteracoes: Partial<typeof pagamentoValido>, mostrarErros = true) => rootErros.render(createElement(PagamentoCampos, {
    ...pagamentoValido, ...alteracoes, mostrarErros,
    onCobrar: () => {}, onValor: () => {}, onForma: () => {}, onChave: () => {}, onRecebedor: () => {}, onCidade: () => {},
  }));
  try {
    await act(async () => { renderCampos({ chave: "1".repeat(26) }, false); });
    assert.equal(dom.window.document.querySelectorAll('[aria-invalid="true"]').length, 0);
    const chaveInput = dom.window.document.querySelector<HTMLInputElement>('[data-pagamento-campo="chave"]')!;
    await act(async () => { chaveInput.dispatchEvent(new dom.window.FocusEvent("focusout", { bubbles: true })); });
    assert.equal(chaveInput.getAttribute("aria-invalid"), "true");
    assert.match(dom.window.document.getElementById(chaveInput.getAttribute("aria-describedby")!.split(" ").at(-1)!)!.textContent!, /Chave PIX inválida/);
    await act(async () => { renderCampos({ valor: "0", chave: "", recebedor: "💰", cidade: "" }); });
    assert.equal(dom.window.document.querySelectorAll('[aria-invalid="true"]').length, 4);
    assert.equal(dom.window.document.querySelectorAll('[role="alert"]').length, 4);
    await act(async () => { renderCampos({}); });
    assert.equal(dom.window.document.querySelectorAll('[aria-invalid="true"]').length, 0);
    assert.equal(dom.window.document.querySelectorAll('[role="alert"]').length, 0);
    await act(async () => { renderCampos({ forma: "dinheiro", chave: "" }); });
    assert.equal(dom.window.document.querySelector('[data-pagamento-campo="chave"]'), null);
    assert.equal(dom.window.document.querySelectorAll('[role="alert"]').length, 0);
    console.log("OK erros de pagamento por campo: chave da captura, múltiplos erros, blur, correção e dinheiro sem PIX");
  } finally { await act(async () => { rootErros.unmount(); }); }

  const agoraPro=Date.parse("2026-11-29T12:00:00Z");
  assert.equal(PRECOS_PRO.mensal,1000);assert.equal(PRECOS_PRO.anual,10000);
  const acesso={inicio:"2026-01-01T00:00:00Z",fim:"2026-12-01T12:00:00Z",sequencia_desde:"2026-01-01T00:00:00Z",ciclo:"anual" as const};
  assert.equal(diasRestantesPro(acesso.fim,agoraPro),2);
  assert.match(avisoPro(acesso,agoraPro)!,/termina em 2 dias/);
  assert.match(avisoPro({...acesso,fim:"2026-11-29T12:00:00Z"},agoraPro)!,/sequência.*zerou/);
  assert.equal(avisoPro({...acesso,fim:"2027-01-01T00:00:00Z"},agoraPro),null);
  assert.equal(proVigente({ativo:true,fim:acesso.fim},agoraPro),true);
  assert.equal(proVigente({ativo:true,fim:"2026-11-29T12:00:00Z"},agoraPro),false);
  assert.equal(mesesPro("2026-10-29T12:00:00Z",acesso.fim,agoraPro),1);
  assert.equal(mesesPro("2026-10-29T12:00:01Z",acesso.fim,agoraPro),0);
  assert.equal(mesesPro("2026-01-31T12:00:00Z","2027-01-01T00:00:00Z",Date.parse("2026-02-28T12:00:00Z")),1);
  assert.equal(mesesPro("2025-11-29T12:00:00Z",acesso.fim,agoraPro),12);
  assert.equal(mesesPro("2025-01-01T00:00:00Z","2026-11-29T12:00:00Z",agoraPro),0);
  assert.match(medalhaPro(12),/1 ano/);assert.match(medalhaPro(6),/6 meses/);
  console.log("OK PRO: preços, avisos, mês civil, fronteira de expiração e sequência zerada");

  const gifBytes=new Uint8Array([71,73,70,56,57,97,64,0,64,0,0,0]);
  assert.equal(await validarMidiaPro(new File([gifBytes],"avatar.gif",{type:"image/gif"}),"gif"),"gif");
  await assert.rejects(validarMidiaPro(new File(["<svg></svg>"],"avatar.gif",{type:"image/gif"}),"gif"),/GIF válido/);
  const gigante=gifBytes.slice();gigante[7]=3;
  await assert.rejects(validarMidiaPro(new File([gigante],"avatar.gif",{type:"image/gif"}),"gif"),/512/);
  await assert.rejects(validarMidiaPro(new File([new Uint8Array(2*1024*1024+1)],"avatar.gif",{type:"image/gif"}),"gif"),/2 MB/);
  await assert.rejects(validarMidiaPro(new File([gifBytes],"banner.gif",{type:"image/gif"}),"banner"),/JPEG/);
  assert.equal(await validarMidiaPro(new File([new Uint8Array([255,216,255,0])],"banner.jpg",{type:"image/jpeg"}),"banner"),"jpg");
  console.log("OK mídia PRO: tipo, magic bytes, tamanho, dimensões GIF e SVG recusado");

  const rootAvatar=createRoot(dom.window.document.getElementById("root")!);
  try {
    await act(async()=>{rootAvatar.render(createElement(Avatar,{nome:"Teste",foto:"https://bora.test/foto.png",visualPreview:{usuario_id:"teste",ativo:true,fim:acesso.fim,sequencia_desde:acesso.inicio,tema:"aurora",borda:"pulso",gif_path:"teste.gif",gifUrl:"https://bora.test/privado.gif"}}));});
    assert.ok(dom.window.document.querySelector('.pro-borda-pulso'));
    assert.ok(dom.window.document.querySelector('img[src="https://bora.test/privado.gif"]'));
    assert.ok(dom.window.document.querySelector('.motion-reduce\\:inline-flex img[src="https://bora.test/foto.png"]'));
    assert.match(dom.window.document.body.textContent!,/PRO/);
    await act(async()=>{rootAvatar.render(createElement(Avatar,{nome:"Teste",foto:"https://bora.test/foto.png"}));});
    assert.equal(dom.window.document.querySelector('.pro-borda-pulso'),null);
    assert.equal(dom.window.document.querySelector('img[src="https://bora.test/privado.gif"]'),null);
    assert.doesNotMatch(dom.window.document.body.textContent!,/PRO/);
    console.log("OK avatar compartilhado: GIF/borda PRO, fallback estático e visual gratuito intacto");
  } finally { await act(async()=>{rootAvatar.unmount();}); }

  // API simulada: esta prova de UI não conecta ao Supabase nem envia pagamentos.
  process.env.NEXT_PUBLIC_SUPABASE_URL="https://teste.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY="chave-publica-ficticia-para-teste-local";
  const fetchOriginal=globalThis.fetch;
  // JSDOM não implementa canais entre abas; o BroadcastChannel do Node manteria o teste aberto.
  const canalOriginal=globalThis.BroadcastChannel;
  Object.defineProperty(globalThis,"BroadcastChannel",{value:undefined,writable:true,configurable:true});
  let declaracao:Record<string,unknown>|null=null, adminPagamento=false, recebido=false;
  let formaEsperada:FormaPagamento="pix";
  const chamadas:string[]=[];
  dom.window.confirm=()=>true;
  globalThis.fetch=async (input,init) => {
    const url=String(input); chamadas.push(url);
    if(url.includes("evento_pagamento_config")) return Response.json({...configPix,pix_nome:"JOSE DA SILVA",pix_cidade:"ARACATUBA",evento_id:"evento-pago",versao:"versao-config",aceita_pix:true,aceita_dinheiro:true});
    if(url.includes("rpc/pode_gerenciar_pagamento")) return Response.json(adminPagamento);
    if(url.includes("rpc/informar_pagamento_evento")) {
      assert.deepEqual(JSON.parse(String(init?.body)),{p_evento:"evento-pago",p_forma:formaEsperada,p_versao:"versao-config"});
      declaracao={versao:"versao-pagamento",id:"pagamento",usuario_id:"ativo",evento_id:"evento-pago",valor_centavos:2590,forma:formaEsperada,status:"informado",informado_em:"2026-11-29T12:00:00Z",observacao:null};
      return Response.json("pagamento");
    }
    if(url.includes("rpc/revisar_pagamento_evento")) {
      recebido=true; declaracao={...declaracao,status:"confirmado"};return Response.json(true);
    }
    if(url.includes("/evento_pagamentos?")) return Response.json(url.includes("usuario_id=eq.") ? declaracao : declaracao ? [{...declaracao,profiles:{nome:"Teste",tag:"#1234"}}] : []);
    throw new Error(`Fetch inesperado no teste: ${url}`);
  };
  const rootPagamento=createRoot(dom.window.document.getElementById("root")!);
  const botao=(texto:string)=>Array.from(dom.window.document.querySelectorAll("button")).find(b=>b.textContent===texto)!;
  async function clicar(texto:string) {
    assert.ok(botao(texto),`Botão ${texto}`);
    await act(async()=>{botao(texto).click();await new Promise(r=>setTimeout(r,25));});
  }
  try {
    await act(async()=>{rootPagamento.render(createElement(PagamentoEvento,{eventoId:"evento-pago",usuarioId:"ativo"}));});
    assert.equal(chamadas.length,0); // carregamento sob demanda
    await clicar(" Pagamento do evento");
    assert.match(dom.window.document.body.textContent!,/25,90/);
    assert.ok(dom.window.document.body.textContent!.includes("Não" ) || dom.window.document.body.textContent!.includes("não"));
    assert.equal(recebido,false);
    assert.equal(radios().length,2); // nunca oferecer "ambos" ao participante
    assert.ok(radios().every(r=>r.name===radios()[0].name));
    await act(async()=>{radios().find(r=>r.value==="dinheiro")!.click();});
    assert.deepEqual(radios().map(r=>r.checked),[false,true]);
    assert.ok(botao("Já entreguei o dinheiro — informar"));
    await act(async()=>{radios().find(r=>r.value==="pix")!.click();});
    assert.deepEqual(radios().map(r=>r.checked),[true,false]);
    await clicar("Já fiz o PIX — informar ao organizador");
    assert.match(dom.window.document.body.textContent!,/Aguardando conferência/);
    assert.equal(recebido,false);
    assert.doesNotMatch(dom.window.document.body.textContent!,/Recebimento confirmado manualmente/);
    adminPagamento=true;
    await clicar("Atualizar pagamentos");
    await clicar("Confirmar recebimento");
    assert.equal(recebido,true);
    assert.match(dom.window.document.body.textContent!,/Recebimento confirmado manualmente/);
    console.log("OK React: PIX informado não confirma recebimento; conferência manual separada");
    declaracao=null; adminPagamento=false; recebido=false; formaEsperada="dinheiro";
    await act(async()=>{rootPagamento.render(createElement(PagamentoEvento,{key:"dinheiro",eventoId:"evento-pago",usuarioId:"ativo"}));});
    await clicar(" Pagamento do evento");
    await act(async()=>{radios().find(r=>r.value==="dinheiro")!.click();});
    assert.equal(radios().filter(r=>r.checked).length,1);
    await clicar("Já entreguei o dinheiro — informar");
    assert.match(dom.window.document.body.textContent!,/Aguardando conferência/);
    assert.equal(recebido,false);
    assert.doesNotMatch(dom.window.document.body.textContent!,/Recebimento confirmado manualmente/);
    console.log("OK participante escolhe uma forma entre as duas aceitas e informa só dinheiro");
  } finally {
    await act(async()=>{rootPagamento.unmount();});
    await createClient().auth.stopAutoRefresh();
    globalThis.fetch=fetchOriginal;
    globalThis.BroadcastChannel=canalOriginal;
    dom.window.close();
  }
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
