import { test as base, expect, type Page } from "@playwright/test";

// Integração de UI em navegador real, API simulada. Nunca usa contas, pagamentos ou rede de produção.
const usuarioId = "11111111-1111-4111-8111-111111111111";
const grupoId = "22222222-2222-4222-8222-222222222222";
const eventoId = "33333333-3333-4333-8333-333333333333";
const perfil = { id: usuarioId, nome: "Rafael Teste", tag: "#TESTE", foto: null, criado_em: "2026-01-01T12:00:00Z" };
const grupo = { id: grupoId, nome: "Grupo de teste", codigo: "ABC123", criador_id: usuarioId, descricao: "Somente fixture", publico: false, chat_restrito: false, criado_em: perfil.criado_em };
const usuario = { id: usuarioId, email: "teste@example.test", aud: "authenticated", role: "authenticated", user_metadata: { nome: perfil.nome }, app_metadata: {}, created_at: perfil.criado_em };
const evento = { id: eventoId, grupo_id: grupoId, criador_id: usuarioId, nome: "Encontro de teste", descricao: "Um encontro para reunir a turma, conversar e combinar os próximos planos. Traga suas ideias e confira os detalhes antes de participar.", data_evento: "2099-12-31", hora_evento: "19:00:00", local_evento: null, latitude: null, longitude: null, publico: false, criado_em: perfil.criado_em, grupos: grupo, presencas: [] };

type Api = { falhar: Set<string>; chamadas: string[]; autenticado: boolean; comGrupos: boolean; comEventos: boolean; comHistorico: boolean; confirmarEmail: boolean; acessoPro: boolean; senhaFalha: boolean };
const test = base.extend<{ api: Api }>({
  api: async ({ page }, disponibilizar) => {
    const api: Api = { falhar: new Set(), chamadas: [], autenticado: true, comGrupos: false, comEventos: false, comHistorico: false, confirmarEmail: false, acessoPro: false, senhaFalha: false };
    const erros: string[] = [];
    page.on("pageerror", (e) => erros.push(e.message));
    await page.addInitScript(({ usuario }) => {
      const jwt = `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ sub: usuario.id, exp: 4102444800, role: "authenticated" }))}.fixture`;
      localStorage.setItem("sb-bora-test-auth-token", JSON.stringify({ access_token: jwt, refresh_token: "fixture-refresh", token_type: "bearer", expires_at: 4102444800, expires_in: 86400, user: usuario }));
    }, { usuario });
    await page.route("**/*", async (route) => {
      const req = route.request(), url = new URL(req.url());
      if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return route.continue();
      if (url.hostname !== "bora-test.supabase.co") return route.abort();
      const caminho = url.pathname;
      api.chamadas.push(`${req.method()} ${caminho}`);
      const responder = (body: unknown, status = 200, headers = {}) => route.fulfill({ status, json: body, headers: { "access-control-allow-origin": "*", ...headers } });
      if (req.method() === "OPTIONS") return responder({}, 200, { "access-control-allow-headers": "*", "access-control-allow-methods": "*" });
      if (api.falhar.has(caminho) || api.falhar.has(caminho.split("/").at(-1)!)) return responder({ message: "Falha simulada", code: "XX000" }, 500);
      if (caminho === "/auth/v1/user") {
        if (req.method() === "PUT" && api.senhaFalha) return responder({ msg: "Senha recusada no teste", code: "weak_password" }, 422);
        return api.autenticado ? responder(usuario) : responder({ msg: "Sessão inválida", code: "bad_jwt" }, 401);
      }
      if (caminho === "/auth/v1/signup") return responder({ user: usuario, session: null });
      if (caminho === "/auth/v1/token") return responder({ msg: api.confirmarEmail ? "Email not confirmed" : "Invalid login credentials", code: api.confirmarEmail ? "email_not_confirmed" : "invalid_credentials" }, 400);
      if (caminho === "/auth/v1/recover" || caminho === "/auth/v1/logout") return responder({});
      const rpc = caminho.split("/rpc/")[1];
      if (rpc) {
        if (rpc === "obter_token_checkin") return responder("44444444-4444-4444-8444-444444444444");
        if (rpc === "salvar_evento_com_pagamento") return responder(eventoId);
        if (rpc === "entrar_grupo_por_codigo") return responder(grupoId);
        if (rpc === "ler_visuais_pro") return responder([{ usuario_id: usuarioId, ativo: api.acessoPro, fim: api.acessoPro ? "2099-12-31T23:59:00Z" : null, sequencia_desde: api.acessoPro ? "2026-01-01T12:00:00Z" : null, tema: "padrao", borda: "nenhuma", gif_path: null }]);
        return responder([]);
      }
      const tabela = caminho.split("/rest/v1/")[1];
      const unico = req.headers().accept?.includes("application/vnd.pgrst.object+json");
      if (req.method() === "HEAD") return route.fulfill({ status: 200, headers: { "content-range": "0-0/0", "access-control-expose-headers": "content-range", "access-control-allow-origin": "*" } });
      if (req.method() !== "GET") {
        if (tabela === "presencas") return responder({ id: "presenca-teste", evento_id: eventoId, usuario_id: usuarioId, status: "vou", respondido_em: perfil.criado_em });
        return route.fulfill({ status: 204 });
      }
      let dados: unknown[] = [];
      if (tabela === "profiles") dados = [perfil];
      if (tabela === "grupos") dados = [grupo];
      if (tabela === "grupo_membros") dados = api.comGrupos || url.searchParams.has("grupo_id") ? [{ id: "membro", grupo_id: grupoId, usuario_id: usuarioId, is_admin: true, status: "ativo", grupos: grupo, profiles: perfil }] : [];
      if (tabela === "eventos") dados = [...(api.comEventos ? [evento] : []), ...(api.comHistorico ? [{ ...evento, id: "55555555-5555-4555-8555-555555555555", nome: "Encontro passado", data_evento: "2020-01-01" }] : [])];
      if (tabela === "pro_acessos" && api.acessoPro) dados = [{ inicio: "2026-01-01T12:00:00Z", fim: "2099-12-31T23:59:00Z", sequencia_desde: "2026-01-01T12:00:00Z", ciclo: "anual" }];
      return responder(unico ? dados[0] ?? null : dados);
    });
    await disponibilizar(api);
    expect(erros, "nenhuma exceção não tratada no navegador").toEqual([]);
  },
});

async function semOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

for (const [rota, mensagem] of [["/dashboard", "Nenhum evento próximo"], ["/grupos", "Nenhum grupo ainda"], ["/cronograma", "Cronograma"], ["/perfil", "Meu perfil"]]) {
  test(`carregamento e recuperação de falha em ${rota}`, async ({ page, api }) => {
    api.falhar.add(rota === "/perfil" ? "mensagens" : "grupo_membros");
    await page.goto(rota);
    await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("Não foi possível carregar");
    if (rota === "/grupos") await expect(page.getByText("Nenhum grupo ainda")).toHaveCount(0);
    api.falhar.clear();
    await page.getByRole("button", { name: "Tentar novamente", exact: true }).click();
    await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0);
    await expect(page.getByText(mensagem, { exact: false }).first()).toBeVisible();
    await semOverflow(page);
  });
}

test("cadastro: espaços e confirmação errada são indicados no campo; confirmação por e-mail não é erro", async ({ page, api }) => {
  api.confirmarEmail = true;
  await page.goto("/cadastro");
  await page.getByLabel("Nome", { exact: true }).fill("   ");
  await page.getByLabel("E-mail", { exact: true }).fill("teste@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("senha123");
  await page.getByLabel("Confirmar senha", { exact: true }).fill("diferente");
  await page.getByRole("button", { name: "Criar conta", exact: true }).click();
  await expect(page.getByLabel("Nome", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Confirmar senha", { exact: true })).toHaveAttribute("aria-invalid", "true");
  expect(api.chamadas.some((c) => c.includes("signup"))).toBe(false);
  await page.getByLabel("Nome", { exact: true }).fill("Rafael");
  await page.getByLabel("Confirmar senha", { exact: true }).fill("senha123");
  await page.getByRole("button", { name: "Criar conta", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Confira seu e-mail");
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0);
  await semOverflow(page);
});

test("login inválido libera nova tentativa e recuperação exibe orientação sem prometer entrega", async ({ page, api }) => {
  api.autenticado = false;
  await page.goto("/login");
  await page.getByLabel("E-mail", { exact: true }).fill("teste@example.test");
  await page.getByLabel("Senha", { exact: true }).fill("errada123");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("E-mail ou senha incorretos");
  await expect(page.getByRole("button", { name: "Entrar", exact: true })).toBeEnabled();
  await page.getByRole("link", { name: "Esqueci minha senha" }).click();
  await page.getByLabel("E-mail da conta").fill("teste@example.test");
  await page.getByRole("button", { name: "Enviar link" }).click();
  await expect(page.getByRole("status")).toContainText("Se houver uma conta");
});

test("grupo: rejeita nome em branco e recupera falha ao salvar", async ({ page, api }) => {
  await page.goto("/grupos/novo");
  await page.getByLabel("Nome do grupo").fill("   ");
  await page.getByRole("button", { name: "Criar grupo", exact: true }).click();
  await expect(page.getByLabel("Nome do grupo")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("Nome do grupo").fill("Grupo válido");
  api.falhar.add("grupos");
  await page.getByRole("button", { name: "Criar grupo", exact: true }).click();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("Falha simulada");
  await expect(page.getByRole("button", { name: "Criar grupo", exact: true })).toBeEnabled();
});

test("evento: falha de consulta permite tentar novamente; PIX inválido destaca apenas a chave, dinheiro dispensa PIX", async ({ page, api }) => {
  api.falhar.add("grupos");
  await page.goto(`/grupos/${grupoId}/eventos/novo`);
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("Não foi possível carregar");
  api.falhar.clear();
  await page.getByRole("button", { name: "Tentar novamente", exact: true }).click();
  await page.getByLabel("Nome do evento").fill("Evento teste");
  await page.getByLabel("Data *", { exact: true }).fill("2099-12-31");
  await page.getByLabel("Horário *", { exact: true }).fill("19:00");
  await page.getByLabel("Cobrar participação").check();
  await page.getByLabel("Valor por participante").fill("10");
  await page.getByLabel("Chave PIX do recebedor").fill("1".repeat(26));
  await page.getByLabel("Nome do recebedor").fill("Rafael");
  await page.getByLabel("Cidade do recebedor").fill("Araçatuba");
  await page.getByRole("button", { name: "Criar evento", exact: true }).click();
  const chave = page.getByLabel("Chave PIX do recebedor");
  await expect(chave).toBeFocused();
  await expect(page.locator('input[aria-invalid="true"]')).toHaveCount(1);
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("Chave PIX inválida");
  expect(await chave.evaluate((el) => getComputedStyle(el).borderTopColor)).toBe("rgb(220, 38, 38)");
  expect(api.chamadas.some((c) => c.includes("salvar_evento_com_pagamento"))).toBe(false);
  await page.getByRole("button", { name: "Alternar tema", exact: true }).click();
  await expect(chave).toHaveCSS("border-top-color", "rgb(248, 113, 113)");
  await semOverflow(page);
  await page.getByText("Dinheiro", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Dinheiro", exact: true })).toBeChecked();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0);
  await page.getByRole("button", { name: "Criar evento", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/grupos/${grupoId}$`));
  expect(api.chamadas.some((c) => c.includes("salvar_evento_com_pagamento"))).toBe(true);
});

test("perfil: senha opcional, erro de confirmação local e nome atualizado mesmo se a troca de senha falhar", async ({ page, api }) => {
  await page.goto("/perfil/editar");
  await page.getByLabel("Nome", { exact: true }).fill("Nome atualizado");
  await page.getByLabel("Nova senha", { exact: true }).fill("nova1234");
  await page.getByLabel("Confirmar senha", { exact: true }).fill("outra1234");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.getByLabel("Confirmar senha", { exact: true })).toBeFocused();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("As senhas não coincidem");
  api.senhaFalha = true;
  await page.getByLabel("Confirmar senha", { exact: true }).fill("nova1234");
  await page.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("Nome salvo, mas a senha falhou");
  await expect(page.getByRole("button", { name: "Salvar alterações" })).toBeEnabled();
  await semOverflow(page);
});

test("PRO: acesso grátis, prévia e preços não ativam assinatura; sem overflow", async ({ page, api }) => {
  await page.goto("/pro");
  await expect(page.getByText("Plano gratuito", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Contratação em breve" })).toBeDisabled();
  await page.getByRole("radio", { name: "Anual", exact: true }).check();
  await expect(page.getByText(/economia de R\$ 20/)).toBeVisible();
  await semOverflow(page);
  expect(api.chamadas.some((c) => c.includes("definir_periodo_pro"))).toBe(false);
});

test("grupo com evento: navegação e confirmação de presença sem pagamento automático", async ({ page, api }) => {
  api.comGrupos = true; api.comEventos = true;
  await page.goto(`/grupos/${grupoId}`);
  await expect(page.getByRole("heading", { name: "Grupo de teste", exact: true })).toBeVisible();
  await expect(page.getByText("Encontro de teste", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ver detalhes de Encontro de teste", exact: true }).click();
  await page.getByRole("button", { name: /Vou/, exact: true }).click();
  await expect(page.getByRole("button", { name: "Você vai!", exact: true })).toBeEnabled();
  expect(api.chamadas.some((c) => c === "POST /rest/v1/presencas")).toBe(true);
  expect(api.chamadas.some((c) => c.includes("informar_pagamento"))).toBe(false);
  await semOverflow(page);
});

test("check-in: código inválido mostra erro sem chamar RPC", async ({ page, api }) => {
  await page.goto("/checkin");
  await page.getByLabel("Ou digite o código do QR").fill("codigo-errado");
  await page.getByRole("button", { name: "Registrar check-in" }).click();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("Código inválido");
  await expect(page.getByRole("button", { name: "Registrar check-in" })).toBeEnabled();
  expect(api.chamadas.some((c) => c.includes("registrar_checkin"))).toBe(false);
  await semOverflow(page);
});

test("explorar: falha não aparece como ausência de eventos, com recuperação", async ({ page, api }) => {
  api.falhar.add("eventos");
  await page.goto("/explorar");
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("Não foi possível carregar os eventos públicos");
  api.falhar.clear();
  await page.getByRole("button", { name: "Tentar novamente", exact: true }).click();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /Explorar/ })).toBeVisible();
  await semOverflow(page);
});

test("redefinição de senha: confirmação incorreta é local, erro do servidor libera nova tentativa", async ({ page, api }) => {
  await page.goto("/redefinir-senha");
  await page.getByLabel("Nova senha", { exact: true }).fill("senha123");
  await page.getByLabel("Confirmar nova senha", { exact: true }).fill("senha456");
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page.getByLabel("Confirmar nova senha")).toHaveAttribute("aria-invalid", "true");
  expect(api.chamadas.some((c) => c === "PUT /auth/v1/user")).toBe(false);
  api.senhaFalha = true;
  await page.getByLabel("Confirmar nova senha").fill("senha123");
  await page.getByRole("button", { name: "Salvar nova senha" }).click();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("Senha recusada");
  await expect(page.getByRole("button", { name: "Salvar nova senha" })).toBeEnabled();
});

test("enquetes: erro de leitura não é lista vazia; retry mantém o restante do grupo", async ({ page, api }) => {
  api.comGrupos = true; api.falhar.add("enquetes");
  await page.goto(`/grupos/${grupoId}`);
  await page.getByRole("button", { name: "Enquetes", exact: true }).click();
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("Não foi possível carregar as enquetes");
  await expect(page.getByText("Nenhuma enquete por aqui.", { exact: false })).toHaveCount(0);
  api.falhar.clear();
  await page.getByRole("button", { name: "Tentar novamente", exact: true }).click();
  await expect(page.getByText("Nenhuma enquete por aqui.", { exact: false })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Grupo de teste", exact: true })).toBeVisible();
});

test("PRO: falha na consulta não libera visuais ou contratação; recarga confirma acesso do servidor", async ({ page, api }) => {
  api.falhar.add("pro_acessos");
  await page.goto("/pro");
  await expect(page.getByText("Personalizações PRO indisponíveis.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Salvar tema e borda" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Tentar novamente", exact: true })).toBeVisible();
  api.falhar.clear(); api.acessoPro = true;
  await page.reload();
  await expect(page.getByText("Acesso ativo", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Salvar tema e borda" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Contratação em breve" })).toBeDisabled();
});

test("evento: horário passado de hoje aponta para o campo de horário", async ({ page, api }) => {
  // Congela apenas Date: timers/rede continuam reais, sem depender da hora da execução.
  await page.clock.setFixedTime(new Date("2099-12-31T18:00:00Z"));
  await page.goto(`/grupos/${grupoId}/eventos/novo`);
  await page.getByLabel("Nome do evento").fill("Evento no passado");
  await page.getByLabel("Data *", { exact: true }).fill("2099-12-31");
  await page.getByLabel("Horário *", { exact: true }).fill("01:00");
  await page.getByRole("button", { name: "Criar evento", exact: true }).click();
  await expect(page.getByLabel("Horário *", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator('[role="alert"]:not(#__next-route-announcer__)')).toContainText("Escolha um horário futuro");
  expect(api.chamadas.some((c) => c.includes("salvar_evento_com_pagamento"))).toBe(false);
});


test("grupo limpo: eventos compactos, detalhes sob demanda e seções independentes", async ({ page, api }, testInfo) => {
  api.comGrupos = true; api.comEventos = true; api.comHistorico = true;
  await page.goto(`/grupos/${grupoId}`);
  const cartao = page.getByRole("article", { name: "Encontro de teste", exact: true });
  const abrir = cartao.getByRole("button", { name: "Ver detalhes de Encontro de teste", exact: true });
  await page.getByText("Gerenciar", { exact: true }).click();
  await expect(page.getByRole("link", { name: "Editar grupo", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Excluir grupo", exact: true })).toBeVisible();
  await page.getByText("Gerenciar", { exact: true }).click();
  await expect(abrir).toHaveAttribute("aria-expanded", "false");
  await expect(abrir.getByText(evento.descricao, { exact: true })).toHaveClass(/line-clamp-2/);
  await expect(cartao.getByRole("button", { name: "Vou!", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Participantes", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Ranking do grupo", exact: true })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Mensagem para o grupo" })).toHaveCount(0);
  expect(api.chamadas.some((c) => c.includes("obter_token_checkin"))).toBe(false);
  expect(api.chamadas.some((c) => c.includes("/rest/v1/enquetes"))).toBe(false);
  await semOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("grupo-inicial.png"), fullPage: true });
  // O cartão inteiro é um botão nativo, acionável também pelo teclado.
  await abrir.focus(); await page.keyboard.press("Enter");
  await expect(cartao.getByRole("button", { name: "Recolher Encontro de teste", exact: true })).toHaveAttribute("aria-expanded", "true");
  await expect(cartao.getByRole("button", { name: "Vou!", exact: true })).toBeVisible();
  await expect(cartao.getByRole("button", { name: "Pagamento do evento", exact: true })).toBeVisible();
  await expect(cartao.getByRole("link", { name: "Editar evento", exact: true })).toBeVisible();
  await expect(cartao.getByRole("button", { name: "Gerar novo QR", exact: true })).toBeVisible();
  const consultasToken = api.chamadas.filter((c) => c.includes("obter_token_checkin")).length;
  await cartao.getByRole("button", { name: "Recolher Encontro de teste", exact: true }).click();
  await expect(cartao.getByRole("button", { name: "Vou!", exact: true })).toBeHidden();
  await abrir.click();
  await expect(cartao.getByRole("button", { name: "Vou!", exact: true })).toBeVisible();
  expect(api.chamadas.filter((c) => c.includes("obter_token_checkin")).length).toBe(consultasToken);
  const secoes = page.getByRole("navigation", { name: "Seções do grupo" });
  await secoes.getByRole("button", { name: /Mural/ }).click();
  const texto = page.getByRole("textbox", { name: "Mensagem para o grupo" });
  await texto.fill("Rascunho que deve ser preservado");
  await expect(cartao).toBeHidden();
  await secoes.getByRole("button", { name: /Pessoas/ }).click();
  await expect(page.getByRole("heading", { name: "Participantes", exact: true })).toBeVisible();
  await expect(texto).toBeHidden();
  await secoes.getByRole("button", { name: /Atividade/ }).click();
  await expect(page.getByRole("heading", { name: "Ranking do grupo", exact: true })).toBeVisible();
  await secoes.getByRole("button", { name: /Mural/ }).click();
  await expect(texto).toHaveValue("Rascunho que deve ser preservado");
  await secoes.getByRole("button", { name: /Eventos/ }).click();
  await page.getByRole("button", { name: /Histórico/ }).click();
  await expect(page.getByText("Encontro passado", { exact: true })).toBeVisible();
  await expect(cartao).toHaveCount(0);
  const passado = page.getByRole("article", { name: "Encontro passado", exact: true });
  await passado.getByRole("button", { name: "Ver detalhes de Encontro passado" }).click();
  await expect(passado.getByRole("button", { name: "Pagamento do evento", exact: true })).toBeVisible();
  await expect(passado.getByRole("button", { name: "Vou!", exact: true })).toHaveCount(0);
  await expect(passado.getByRole("link", { name: "Editar evento", exact: true })).toHaveCount(0);
  await semOverflow(page);
});
