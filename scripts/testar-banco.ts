import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

// PostgreSQL real em WASM, descartável. Nunca usa credenciais/rede do Supabase.
const db = new PGlite();
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const admin = uid(1), membro = uid(2), externo = uid(3), banido = uid(4);
const grupo = uid(10), outroGrupo = uid(11), evento = uid(20);
let total = 0;
async function caso(nome: string, fn: () => Promise<void>) {
  await db.exec("begin");
  try { await fn(); console.log(`OK ${nome}`); total++; }
  finally { await db.exec("rollback"); }
}
async function como(id: string | null, papel = "authenticated") {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub','${id ?? ""}',true); set local role ${papel}`);
}
async function falha(sql: string, esperado?: RegExp) {
  await db.exec("savepoint tentativa");
  try {
    await assert.rejects(db.exec(sql), esperado ?? /./);
  } finally { await db.exec("rollback to savepoint tentativa; release savepoint tentativa"); }
}

async function main() {
  await db.exec(`
    create role anon nologin;
    create role authenticated nologin;
    create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema public,auth to anon,authenticated,service_role;
    grant execute on function auth.uid() to anon,authenticated,service_role;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant usage,select on sequences to anon,authenticated,service_role;
    -- Simula também grants explícitos padrão para detectar o bug do REVOKE PUBLIC.
    alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;
  `);
  for (const arquivo of (await readdir("supabase/migrations")).filter((f) => f.endsWith(".sql")).sort()) {
    let sql = await readFile(`supabase/migrations/${arquivo}`, "utf8");
    // Extensão pgcrypto e publicação realtime são infraestrutura, indisponíveis no WASM.
    // gen_random_uuid é nativo; todas as tabelas, policies e funções de negócio são executadas intactas.
    if (arquivo === "0001_init.sql") {
      sql = sql.replace("create extension if not exists pgcrypto;", "");
      sql = sql.slice(0, sql.indexOf("--Chat em tempo real."));
    }
    await db.exec(sql);
    console.log(`Migração OK ${arquivo}`);
  }
  await db.exec(`
    insert into auth.users(id,email,raw_user_meta_data) values
      ('${admin}','admin@example.test','{"nome":"Admin"}'),
      ('${membro}','membro@example.test','{"nome":"Membro"}'),
      ('${externo}','externo@example.test','{"nome":"Externo"}'),
      ('${banido}','banido@example.test','{"nome":"Banido"}');
    insert into public.grupos(id,nome,codigo,criador_id) values
      ('${grupo}','Grupo A','TESTE1','${admin}'),('${outroGrupo}','Grupo B','TESTE2','${externo}');
    insert into public.grupo_membros(grupo_id,usuario_id,status) values
      ('${grupo}','${membro}','ativo'),('${grupo}','${banido}','banido');
    insert into public.eventos(id,grupo_id,criador_id,nome,data_evento,hora_evento)
      values('${evento}','${grupo}','${admin}','Encontro',(now() at time zone 'America/Sao_Paulo')::date+2,'18:00');
  `);

  await caso("RPCs administrativas não podem ser executadas por anon/autenticado", async () => {
    for (const papel of ["anon", "authenticated"]) {
      await como(papel === "anon" ? null : externo, papel);
      await falha("select * from public.buscar_lembretes_pendentes()", /permission denied/);
      await falha(`select public.marcar_lembrete_enviado('${uid(99)}','1h')`, /permission denied/);
      await falha("select public.expirar_missoes_adaptativas()", /permission denied/);
      await falha("select public.encerrar_enquetes_expiradas()", /permission denied/);
    }
  });
  await caso("INSERT direto não permite entrar só pelo UUID", async () => {
    await como(externo);
    await falha(`insert into public.grupo_membros(grupo_id,usuario_id) values('${grupo}','${externo}')`, /permission denied/);
    const r = await db.query<{ id: string }>("select id from public.grupo_membros");
    assert.equal(r.rows.length, 1); // só vínculo do próprio usuário no grupo B
  });
  await caso("entrada por convite é validada e idempotente", async () => {
    await como(externo);
    await falha("select public.entrar_grupo_por_codigo('ERRADO')", /Código não encontrado/);
    for (let i = 0; i < 2; i++) {
      const r = await db.query<{ id: string }>("select public.entrar_grupo_por_codigo(' teste1 ') as id");
      assert.equal(r.rows[0].id, grupo);
    }
  });
  await caso("banido não apaga bloqueio nem volta por convite/entrada pública", async () => {
    await db.exec(`update public.grupos set publico=true where id='${grupo}'`);
    await como(banido);
    await db.exec(`delete from public.grupo_membros where grupo_id='${grupo}' and usuario_id='${banido}'`);
    const r = await db.query<{ status: string }>(`select status from public.grupo_membros where grupo_id='${grupo}'`);
    assert.equal(r.rows[0].status, "banido");
    await falha("select public.entrar_grupo_por_codigo('TESTE1')", /bloqueado/);
    await falha(`select public.entrar_grupo_publico('${grupo}')`, /bloqueado/);
  });
  await caso("presenças privadas não são enumeráveis por outra conta", async () => {
    await db.exec(`insert into public.presencas(evento_id,usuario_id,status) values('${evento}','${membro}','vou')`);
    await como(externo);
    const r = await db.query("select * from public.presencas");
    assert.equal(r.rows.length, 0);
  });
  await caso("último administrador não pode ser removido", async () => {
    await como(admin);
    await falha(`delete from public.grupo_membros where grupo_id='${grupo}' and usuario_id='${admin}'`, /último admin/);
  });
  await caso("FKs/autoria/timestamps não são editáveis pelo cliente", async () => {
    await como(admin);
    await falha(`update public.eventos set grupo_id='${outroGrupo}' where id='${evento}'`, /permission denied/);
    await falha(`update public.eventos set criado_em=now()-interval '30 days' where id='${evento}'`, /permission denied/);
  });
  await caso("voto em opção de outra enquete falha em INSERT e UPDATE", async () => {
    const e1=uid(30),e2=uid(31),o1=uid(32),o2=uid(33);
    await db.exec(`insert into public.enquetes(id,grupo_id,criador_id,titulo) values('${e1}','${grupo}','${admin}','Um'),('${e2}','${grupo}','${admin}','Dois');
      insert into public.enquete_opcoes(id,enquete_id,data_hora) values('${o1}','${e1}',now()+interval '1 day'),('${o2}','${e2}',now()+interval '2 days');`);
    await como(membro);
    await falha(`insert into public.enquete_votos(enquete_id,opcao_id,usuario_id) values('${e1}','${o2}','${membro}')`, /voto_opcao_da_enquete/);
    await db.exec(`insert into public.enquete_votos(enquete_id,opcao_id,usuario_id) values('${e1}','${o1}','${membro}')`);
    await falha(`update public.enquete_votos set opcao_id='${o2}' where enquete_id='${e1}'`, /voto_opcao_da_enquete/);
  });
  await caso("prazo da enquete bloqueia votos sem esperar cron", async () => {
    const e=uid(30),o=uid(32);
    await db.exec(`insert into public.enquetes(id,grupo_id,criador_id,titulo,encerra_em) values('${e}','${grupo}','${admin}','Expirou',now()-interval '1 minute');
      insert into public.enquete_opcoes(id,enquete_id,data_hora) values('${o}','${e}',now()+interval '1 day');`);
    await como(membro);
    await falha(`insert into public.enquete_votos(enquete_id,opcao_id,usuario_id) values('${e}','${o}','${membro}')`, /encerrada|row-level security/);
  });
  await caso("datas futuras usam São Paulo mesmo com sessão em UTC", async () => {
    const r = await db.query<{ inicio: string }>("select public.inicio_evento('2026-11-29','19:00')::text as inicio");
    assert.match(r.rows[0].inicio, /22:00:00/);
  });
  await caso("missão é canônica, não aceita writes diretos nem baseline fabricado", async () => {
    await como(membro);
    await falha(`insert into public.missoes_adaptativas(usuario_id,grupo_id) values('${membro}','${grupo}')`, /permission denied/);
    const r = await db.query<{ id: string; recompensa: number; baseline: Record<string,number> }>(`select * from public.oferecer_missao('${grupo}')`);
    assert.equal(r.rows.length,1);
    assert.ok([8,10].includes(r.rows[0].recompensa));
    assert.equal(r.rows[0].baseline.mensagens,0);
    await falha(`update public.missoes_adaptativas set recompensa=100 where id='${r.rows[0].id}'`, /permission denied/);
    const again = await db.query<{id:string}>(`select * from public.oferecer_missao('${grupo}')`);
    assert.equal(again.rows[0].id,r.rows[0].id);
  });
  await caso("missão não é oferecida a não membro e contadores internos não vazam", async () => {
    await como(externo);
    await falha(`select * from public.oferecer_missao('${grupo}')`, /Sem acesso/);
    await falha(`select * from public.resumo_engajamento_grupo('${grupo}')`, /Sem acesso/);
    await falha(`select public.contagens_engajamento('${grupo}','${admin}')`, /permission denied/);
  });
  await caso("sem oportunidade e com mural restrito não há missão impossível", async () => {
    await db.exec(`update public.grupos set chat_restrito=true where id='${grupo}'; delete from public.eventos where id='${evento}'`);
    await como(membro);
    const r=await db.query(`select * from public.oferecer_missao('${grupo}')`);
    assert.equal(r.rows.length,0);
  });
  await caso("check-in é idempotente e valida token e janela", async () => {
    // Evento 30 minutos no futuro no fuso canônico.
    await db.exec(`update public.eventos set data_evento=((now()+interval '30 minutes') at time zone 'America/Sao_Paulo')::date,
      hora_evento=((now()+interval '30 minutes') at time zone 'America/Sao_Paulo')::time where id='${evento}'`);
    const t = await db.query<{token:string}>(`select token from public.evento_checkin_tokens where evento_id='${evento}'`);
    await como(membro);
    const ruim=await db.query<{sucesso:boolean}>(`select * from public.registrar_checkin('${evento}','${uid(99)}')`);
    assert.equal(ruim.rows[0].sucesso,false);
    for(let i=0;i<2;i++) {
      const ok=await db.query<{sucesso:boolean}>(`select * from public.registrar_checkin('${evento}','${t.rows[0].token}')`);
      assert.equal(ok.rows[0].sucesso,true);
    }
    const c=await db.query("select * from public.evento_checkins");
    assert.equal(c.rows.length,1);
  });
  await caso("aceite/conclusão são idempotentes e dão apenas uma missão concluída na semana", async () => {
    await db.exec(`delete from public.eventos where id='${evento}'`); // só desafio de mensagem é elegível
    await como(membro);
    const r=await db.query<{id:string;tipo:string}>(`select * from public.oferecer_missao('${grupo}')`);
    const id=r.rows[0].id;
    assert.equal(r.rows[0].tipo,"mensagem");
    await db.exec(`select * from public.responder_missao('${id}',true); select * from public.responder_missao('${id}',true)`);
    const antes=await db.query<{ok:boolean}>(`select public.concluir_missao('${id}') as ok`);
    assert.equal(antes.rows[0].ok,false);
    await db.exec(`insert into public.mensagens(grupo_id,usuario_id,mensagem) values('${grupo}','${membro}','Olá'),('${grupo}','${membro}','Bora!')`);
    for(let i=0;i<2;i++) {
      const c=await db.query<{ok:boolean}>(`select public.concluir_missao('${id}') as ok`);
      assert.equal(c.rows[0].ok,true);
    }
    const logs=await db.query(`select * from public.missao_eventos where missao_id='${id}' and evento='conclusao'`);
    assert.equal(logs.rows.length,1);
    const a=await db.query(`select * from public.missao_eventos where missao_id='${id}' and evento='aceite'`);
    assert.equal(a.rows.length,1);
    const oferta=await db.query<{id:string}>(`select * from public.oferecer_missao('${grupo}')`);
    assert.equal(oferta.rows[0].id,id);
  });
  await caso("três ofertas por semana: recusar não libera farming ilimitado", async () => {
    await como(membro);
    for(let i=0;i<3;i++) {
      const r=await db.query<{id:string}>(`select * from public.oferecer_missao('${grupo}')`);
      await db.exec(`select * from public.responder_missao('${r.rows[0].id}',false)`);
    }
    await falha(`select * from public.oferecer_missao('${grupo}')`,/três ofertas/);
  });
  await caso("missão vencida libera uma nova oferta sem aguardar cron", async () => {
    await como(membro);
    const r=await db.query<{id:string}>(`select * from public.oferecer_missao('${grupo}')`);
    await db.exec("reset role");
    await db.exec(`update public.missoes_adaptativas set expira_em=now()-interval '1 minute' where id='${r.rows[0].id}'`);
    await como(membro);
    const nova=await db.query<{id:string}>(`select * from public.oferecer_missao('${grupo}')`);
    assert.notEqual(nova.rows[0].id,r.rows[0].id);
  });
  await caso("resumo usa todas as mensagens, não a janela de 150 do mural", async () => {
    await db.exec(`insert into public.mensagens(grupo_id,usuario_id,mensagem) select '${grupo}','${membro}','Mensagem' from generate_series(1,160)`);
    await como(membro);
    const r=await db.query<{usuario_id:string;contagens:{mensagens:number}}>(`select * from public.resumo_engajamento_grupo('${grupo}')`);
    assert.equal(r.rows.find((r)=>r.usuario_id===membro)!.contagens.mensagens,160);
  });
  await caso("timestamps de presença são canônicos e não aceitam retrodatação", async () => {
    await como(membro);
    await db.exec(`insert into public.presencas(evento_id,usuario_id,status,respondido_em) values('${evento}','${membro}','vou','2000-01-01')`);
    const r=await db.query<{recente:boolean}>(`select respondido_em>now()-interval '1 minute' as recente from public.presencas where evento_id='${evento}'`);
    assert.equal(r.rows[0].recente,true);
    await falha(`update public.presencas set respondido_em='2000-01-01' where evento_id='${evento}'`,/permission denied/);
  });
  await caso("editar evento passado é bloqueado mesmo sem alterar data/hora", async () => {
    await db.exec("alter table public.eventos disable trigger evento_data_futura");
    await db.exec(`update public.eventos set data_evento=current_date-1 where id='${evento}'`);
    await db.exec("alter table public.eventos enable trigger evento_data_futura");
    await como(admin);
    await falha(`update public.eventos set nome='Tentativa' where id='${evento}'`,/encerrados/);
  });
  await caso("lembrete de 1h não perde evento que começa em 20 minutos", async () => {
    await db.exec(`update public.eventos set data_evento=((now()+interval '20 minutes') at time zone 'America/Sao_Paulo')::date,
      hora_evento=((now()+interval '20 minutes') at time zone 'America/Sao_Paulo')::time where id='${evento}';
      insert into public.evento_lembretes(evento_id,usuario_id,canal) values('${evento}','${membro}','email')`);
    await como(null,"service_role");
    const r=await db.query<{janela:string}>("select * from public.buscar_lembretes_pendentes()");
    assert.deepEqual(r.rows.map((r)=>r.janela),["1h"]);
  });
  await caso("claim de lembrete impede dois workers e confirmação exige token correto", async () => {
    await db.exec(`update public.eventos set data_evento=((now()+interval '40 minutes') at time zone 'America/Sao_Paulo')::date,
      hora_evento=((now()+interval '40 minutes') at time zone 'America/Sao_Paulo')::time where id='${evento}';
      insert into public.evento_lembretes(id,evento_id,usuario_id,canal) values('${uid(90)}','${evento}','${membro}','email')`);
    await como(null,"service_role");
    const r=await db.query<{token:string}>(`select public.reservar_lembrete('${uid(90)}','1h') as token`);
    assert.ok(r.rows[0].token);
    const segundo=await db.query<{token:string|null}>(`select public.reservar_lembrete('${uid(90)}','1h') as token`);
    assert.equal(segundo.rows[0].token,null);
    const ruim=await db.query<{ok:boolean}>(`select public.finalizar_lembrete('${uid(90)}','1h','${uid(99)}',true) as ok`);
    assert.equal(ruim.rows[0].ok,false);
    await db.exec(`select public.finalizar_lembrete('${uid(90)}','1h','${r.rows[0].token}',true)`);
    const pendentes=await db.query("select * from public.buscar_lembretes_pendentes()");
    assert.equal(pendentes.rows.length,0);
  });
  await caso("lembretes não são enviados para banidos ou quem respondeu não vou", async () => {
    await db.exec(`update public.eventos set data_evento=((now()+interval '40 minutes') at time zone 'America/Sao_Paulo')::date,
      hora_evento=((now()+interval '40 minutes') at time zone 'America/Sao_Paulo')::time where id='${evento}';
      insert into public.evento_lembretes(evento_id,usuario_id,canal) values('${evento}','${membro}','email'),('${evento}','${banido}','email');
      insert into public.presencas(evento_id,usuario_id,status) values('${evento}','${membro}','nao_vou')`);
    await como(null,"service_role");
    const r=await db.query("select * from public.buscar_lembretes_pendentes()");
    assert.equal(r.rows.length,0);
  });
  await caso("endpoint arbitrário de push é rejeitado no banco", async () => {
    await como(membro);
    await falha(`insert into public.push_subscriptions(endpoint,usuario_id,p256dh,auth) values('https://127.0.0.1/push','${membro}','x','y')`,/push_endpoint_provedor/);
  });
  await caso("com outro admin ativo é permitido sair, e excluir grupo preserva cascata", async () => {
    await db.exec(`update public.grupo_membros set is_admin=true where grupo_id='${grupo}' and usuario_id='${membro}'`);
    await como(admin);
    await db.exec(`delete from public.grupo_membros where grupo_id='${grupo}' and usuario_id='${admin}'`);
    await como(membro);
    await db.exec(`delete from public.grupos where id='${grupo}'`);
    const r=await db.query(`select * from public.grupos where id='${grupo}'`);
    assert.equal(r.rows.length,0);
  });
  await caso("organizador removido não lê nem rotaciona token", async () => {
    await db.exec(`update public.grupo_membros set is_admin=true where grupo_id='${grupo}' and usuario_id='${membro}';
      delete from public.grupo_membros where grupo_id='${grupo}' and usuario_id='${admin}'`);
    await como(admin);
    const r=await db.query<{token:string|null}>(`select public.obter_token_checkin('${evento}') as token`);
    assert.equal(r.rows[0].token,null);
    await falha(`select public.rotacionar_token_checkin('${evento}')`,/Sem permissão/);
  });
  await caso("membro comum não consegue ler token nem forjar check-in direto", async () => {
    await como(membro);
    const t=await db.query("select * from public.evento_checkin_tokens");
    assert.equal(t.rows.length,0);
    await falha(`insert into public.evento_checkins(evento_id,usuario_id) values('${evento}','${membro}')`,/row-level security/);
  });
  await caso("catálogo não permite missão de mensagem para membro em mural restrito", async () => {
    await db.exec(`update public.grupos set chat_restrito=true where id='${grupo}'`);
    await como(membro);
    const r=await db.query<{tipo:string}>(`select * from public.oferecer_missao('${grupo}')`);
    assert.equal(r.rows.length,1);
    assert.notEqual(r.rows[0].tipo,"mensagem");
  });
  await caso("item livre só pode ser assumido por membro e não muda de evento", async () => {
    await db.exec(`insert into public.evento_itens(id,evento_id,nome,sugerido_por) values('${uid(80)}','${evento}','Água','${admin}')`);
    await como(externo);
    await db.exec(`update public.evento_itens set usuario_id='${externo}' where id='${uid(80)}'`);
    await como(membro);
    const a=await db.query<{usuario_id:string|null}>(`select usuario_id from public.evento_itens where id='${uid(80)}'`);
    assert.equal(a.rows[0].usuario_id,null);
    await db.exec(`update public.evento_itens set usuario_id='${membro}' where id='${uid(80)}'`);
    await falha(`update public.evento_itens set evento_id='${uid(99)}' where id='${uid(80)}'`,/permission denied/);
  });
  const pagamento = {valor_centavos:2500,aceita_pix:true,aceita_dinheiro:true,pix_chave:"recebedor@example.test",pix_nome:"BORA TESTE",pix_cidade:"ARACATUBA"};
  const salvarPagamento = (config: unknown = pagamento, titulo?: string) => `select public.salvar_evento_com_pagamento('${evento}','${grupo}',
    (select to_jsonb(e) ${titulo ? `|| jsonb_build_object('nome','${titulo}')` : ""} from public.eventos e where id='${evento}'),'${JSON.stringify(config)}'::jsonb)`;
  async function configurar(config: unknown = pagamento) { await como(admin); await db.exec(salvarPagamento(config)); }
  async function informar(forma="pix") {
    await como(membro);
    return (await db.query<{id:string}>(`select public.informar_pagamento_evento('${evento}','${forma}',(select versao from public.evento_pagamento_config where evento_id='${evento}')) as id`)).rows[0].id;
  }
  await caso("pagamento é opcional, salvar evento e configuração é atômico", async () => {
    await configurar(null);
    assert.equal((await db.query("select * from public.evento_pagamento_config")).rows.length,0);
    await falha(salvarPagamento({...pagamento,valor_centavos:0},"Não persistir"),/check constraint/);
    assert.equal((await db.query<{nome:string}>(`select nome from public.eventos where id='${evento}'`)).rows[0].nome,"Encontro");
    const dados=JSON.stringify({nome:"Novo inválido",data_evento:"2099-01-02",hora_evento:"18:00"});
    await falha(`select public.salvar_evento_com_pagamento(null,'${grupo}','${dados}','{"valor_centavos":0,"aceita_pix":false,"aceita_dinheiro":true}')`,/check constraint/);
    assert.equal((await db.query("select id from public.eventos where nome='Novo inválido'")).rows.length,0);
  });
  await caso("somente organizador/admin ativo configura, membro pode criar seu evento pago", async () => {
    await como(externo);
    await falha(salvarPagamento(),/Sem acesso/);
    await como(membro);
    await falha(salvarPagamento(),/Sem permissão/);
    const r=await db.query<{id:string}>(`select public.salvar_evento_com_pagamento(null,'${grupo}',
      '{"nome":"Pago novo","data_evento":"2099-01-02","hora_evento":"18:00","criador_id":"${externo}"}',
      '${JSON.stringify(pagamento)}') as id`);
    const e=await db.query<{criador_id:string}>(`select criador_id from public.eventos where id='${r.rows[0].id}'`);
    assert.equal(e.rows[0].criador_id,membro);
  });
  await caso("validar valor, formas e destinatário PIX no servidor", async () => {
    await como(admin);
    for (const config of [{...pagamento,valor_centavos:-1},{...pagamento,valor_centavos:100000000},
      {...pagamento,aceita_pix:false,aceita_dinheiro:false},{...pagamento,pix_chave:"https://invalido.test"},
      {...pagamento,pix_chave:null},{...pagamento,pix_nome:""},{...pagamento,pix_cidade:"<script>"}]) {
      await falha(salvarPagamento(config),/constraint/);
    }
    await db.exec(salvarPagamento({...pagamento,aceita_pix:false}));
    const r=await db.query<{pix_chave:null}>("select pix_chave from public.evento_pagamento_config");
    assert.equal(r.rows[0].pix_chave,null);
  });
  await caso("chave PIX privada mesmo se evento/grupo são públicos; banido sem acesso", async () => {
    await configurar();
    await db.exec(`update public.grupos set publico=true where id='${grupo}'; update public.eventos set publico=true where id='${evento}'`);
    for (const user of [externo,banido]) {
      await como(user);
      assert.equal((await db.query("select * from public.evento_pagamento_config")).rows.length,0);
      await falha(`select public.informar_pagamento_evento('${evento}','pix',(select versao from public.evento_pagamento_config where evento_id='${evento}'))`,/Sem acesso/);
    }
  });
  await caso("declaração usa valor do servidor e é idempotente, sem confirmar recebimento", async () => {
    await configurar();
    const id=await informar();
    assert.equal(await informar(),id);
    const r=await db.query<{valor_centavos:number;status:string}>(`select * from public.evento_pagamentos where id='${id}'`);
    assert.equal(r.rows[0].valor_centavos,2500); assert.equal(r.rows[0].status,"informado");
    assert.equal((await db.query("select * from public.evento_pagamento_historico")).rows.length,1);
    await falha(`select public.informar_pagamento_evento('${evento}','dinheiro',(select versao from public.evento_pagamento_config where evento_id='${evento}'))`,/outra forma/);
    await falha(`select public.revisar_pagamento_evento('${id}',true,(select versao from public.evento_pagamentos where id='${id}'))`,/Somente o organizador/);
    await falha(`update public.evento_pagamentos set status='confirmado' where id='${id}'`,/permission denied/);
  });
  await caso("dinheiro também exige conferência; formas desabilitadas são rejeitadas", async () => {
    await configurar({...pagamento,aceita_pix:false});
    await como(membro);
    await falha(`select public.informar_pagamento_evento('${evento}','pix',(select versao from public.evento_pagamento_config where evento_id='${evento}'))`,/indisponível/);
    await falha(`select public.informar_pagamento_evento('${evento}',null,(select versao from public.evento_pagamento_config where evento_id='${evento}'))`,/indisponível/);
    const id=await informar("dinheiro");
    await como(admin);
    await db.exec(`select public.revisar_pagamento_evento('${id}',true,(select versao from public.evento_pagamentos where id='${id}')); select public.revisar_pagamento_evento('${id}',true,(select versao from public.evento_pagamentos where id='${id}'))`);
    const r=await db.query<{status:string;revisado_por:string}>(`select * from public.evento_pagamentos where id='${id}'`);
    assert.equal(r.rows[0].status,"confirmado");assert.equal(r.rows[0].revisado_por,admin);
    assert.equal((await db.query("select * from public.evento_pagamento_historico")).rows.length,2);
    assert.equal((await db.query("select * from public.evento_checkins")).rows.length,0);
  });
  await caso("valor/formas/chave ficam imutáveis após declaração e alterações no evento são revertidas", async () => {
    await configurar(); await informar(); await como(admin);
    await falha(salvarPagamento({...pagamento,valor_centavos:3500},"Não persistir"),/Já há registros/);
    await falha(salvarPagamento({...pagamento,pix_chave:"outro@example.test"}),/Já há registros/);
    await falha(salvarPagamento(null),/Já há registros/);
    assert.equal((await db.query<{nome:string}>(`select nome from public.eventos where id='${evento}'`)).rows[0].nome,"Encontro");
    await db.exec(salvarPagamento(pagamento,"Nome atualizado"));
    await falha(`delete from public.eventos where id='${evento}'`,/histórico financeiro/);
    await falha(`delete from public.grupos where id='${grupo}'`,/histórico financeiro/);
  });
  await caso("titular e organizador leem registro/histórico, outro membro não", async () => {
    await configurar(); await informar();
    await como(admin);
    await db.exec(`select public.entrar_grupo_por_codigo('TESTE1')`);
    await db.exec(`reset role; insert into public.grupo_membros(grupo_id,usuario_id) values('${grupo}','${externo}')`);
    await como(externo);
    assert.equal((await db.query("select * from public.evento_pagamentos")).rows.length,0);
    assert.equal((await db.query("select * from public.evento_pagamento_historico")).rows.length,0);
    await como(membro);
    assert.equal((await db.query("select * from public.evento_pagamento_historico")).rows.length,1);
  });
  await caso("recusa/correção exige motivo e preserva histórico ao reenviar", async () => {
    await configurar(); const id=await informar(); await como(admin);
    await db.exec(`select public.revisar_pagamento_evento('${id}',true,(select versao from public.evento_pagamentos where id='${id}'))`);
    await falha(`select public.revisar_pagamento_evento('${id}',false,(select versao from public.evento_pagamentos where id='${id}'))`,/motivo/);
    await falha(`select public.revisar_pagamento_evento('${id}',null,(select versao from public.evento_pagamentos where id='${id}'))`,/decisão/);
    await db.exec(`select public.revisar_pagamento_evento('${id}',false,(select versao from public.evento_pagamentos where id='${id}'),'Valor não localizado')`);
    assert.equal(await informar("dinheiro"),id);
    const r=await db.query<{status:string}>("select status from public.evento_pagamento_historico order by id");
    assert.deepEqual(r.rows.map(x=>x.status),["informado","confirmado","recusado","informado"]);
  });
  await caso("organizador banido perde revisão e titular banido não é confirmado", async () => {
    await configurar(); const id=await informar();
    await db.exec(`reset role; update public.grupo_membros set is_admin=true where grupo_id='${grupo}' and usuario_id='${membro}';
      update public.grupo_membros set status='banido' where grupo_id='${grupo}' and usuario_id='${admin}'`);
    await como(admin);
    await falha(`select public.revisar_pagamento_evento('${id}',true,(select versao from public.evento_pagamentos where id='${id}'))`,/Somente/);
    await db.exec(`reset role; update public.grupo_membros set status='ativo' where grupo_id='${grupo}' and usuario_id='${admin}';
      update public.grupo_membros set status='banido' where grupo_id='${grupo}' and usuario_id='${membro}'`);
    await como(admin);
    await falha(`select public.revisar_pagamento_evento('${id}',true,(select versao from public.evento_pagamentos where id='${id}'))`,/Participante não está ativo/);
  });
  await caso("não há writes diretos nem RPC de pagamento anônima", async () => {
    await configurar();
    await como(membro);
    await falha(`insert into public.evento_pagamentos(evento_id,usuario_id,valor_centavos,forma,status) values('${evento}','${membro}',1,'pix','confirmado')`,/permission denied/);
    await falha(`delete from public.evento_pagamento_config where evento_id='${evento}'`,/permission denied/);
    await falha(`insert into public.evento_pagamento_historico(pagamento_id,status,forma) values('${uid(99)}','confirmado','pix')`,/permission denied/);
    await como(null,"anon");
    await falha(`select public.informar_pagamento_evento('${evento}','pix',(select versao from public.evento_pagamento_config where evento_id='${evento}'))`,/permission denied/);
    await falha(salvarPagamento(),/permission denied/);
  });
  await caso("pagamentos continuam acessíveis após início sem liberar edição de evento passado", async () => {
    await configurar();
    await db.exec(`reset role; alter table public.eventos disable trigger evento_data_futura;
      update public.eventos set data_evento=current_date-1 where id='${evento}';
      alter table public.eventos enable trigger evento_data_futura`);
    const id=await informar(); await como(admin);
    await db.exec(`select public.revisar_pagamento_evento('${id}',true,(select versao from public.evento_pagamentos where id='${id}'))`);
    await falha(salvarPagamento(),/encerrados/);
  });
  await caso("configuração antiga e conferência desatualizada não aceitam mutação silenciosa", async () => {
    await configurar();
    const anterior=(await db.query<{versao:string}>("select versao from public.evento_pagamento_config")).rows[0].versao;
    await db.exec(salvarPagamento({...pagamento,valor_centavos:3000}));
    await como(membro);
    await falha(`select public.informar_pagamento_evento('${evento}','pix','${anterior}')`,/dados de pagamento mudaram/);
    const id=await informar();
    const versao=(await db.query<{versao:string}>("select versao from public.evento_pagamentos")).rows[0].versao;
    await como(admin);
    await db.exec(`select public.revisar_pagamento_evento('${id}',false,'${versao}','Conferir novamente')`);
    await informar("dinheiro");
    await como(admin);
    await falha(`select public.revisar_pagamento_evento('${id}',true,'${versao}')`,/registro mudou/);
  });
  async function concederPro(user=admin) {
    await db.exec(`reset role; select public.definir_periodo_pro('${user}',now()-interval '1 hour',now()+interval '30 days','mensal')`);
  }
  const gifPro=`${admin}/${uid(120)}.gif`, bannerPro=`${admin}/${uid(121)}.png`;
  async function midiasPro() {
    await db.exec(`reset role; insert into storage.objects(bucket_id,name) values('pro-media','${gifPro}'),('pro-media','${bannerPro}')`);
  }
  await caso("PRO não pode ser autoativado: grants, writes e anonimato bloqueados", async () => {
    await como(membro);
    await falha(`select public.definir_periodo_pro('${membro}',now(),now()+interval '30 days','mensal')`,/permission denied/);
    await falha(`insert into public.pro_acessos(usuario_id,inicio,fim,sequencia_desde,ciclo) values('${membro}',now(),now()+interval '1 day',now(),'mensal')`,/permission denied/);
    await falha(`select public.salvar_visual_pro('violeta','ouro',null)`,/PRO ativo/);
    await falha(`insert into public.pro_visuais(usuario_id,tema) values('${membro}','violeta')`,/permission denied/);
    await como(null,'anon');
    await falha(`select public.ler_visuais_pro(array['${admin}']::uuid[])`,/permission denied/);
    await falha(`select public.salvar_visual_pro('violeta','ouro',null)`,/permission denied/);
  });
  await caso("concessão PRO pelo serviço valida período, não inventa pagamento", async () => {
    await como(null,'service_role');
    await db.exec(`select public.definir_periodo_pro('${admin}',now(),now()+interval '30 days','mensal')`);
    await falha(`select public.definir_periodo_pro('${admin}',now(),now()+interval '10 days','mensal')`,/Não reduza/);
    await falha(`select public.definir_periodo_pro('${membro}',now()+interval '1 day',now()+interval '10 days','mensal')`,/inválido/);
    await falha(`select public.definir_periodo_pro('${membro}',now(),now()+interval '400 days','anual')`,/inválido/);
    await falha(`select public.definir_periodo_pro('${membro}',now(),now()+interval '10 days',null)`,/inválido/);
    const r=await db.query<{ativo:boolean}>(`select public.pro_ativo('${admin}') as ativo`); assert.equal(r.rows[0].ativo,true);
    await como(membro);
    assert.equal((await db.query('select * from public.pro_acessos')).rows.length,0);
  });
  await caso("PRO renova sequência ativa, mas após interrupção reinicia sem retroatividade", async () => {
    await db.exec(`insert into public.pro_acessos values('${admin}',now()-interval '120 days',now()+interval '1 day',now()-interval '120 days','mensal')`);
    await db.exec(`select public.definir_periodo_pro('${admin}',now(),now()+interval '31 days','mensal')`);
    let r=await db.query<{dias:number}>(`select floor(extract(epoch from now()-sequencia_desde)/86400)::integer as dias from public.pro_acessos where usuario_id='${admin}'`);
    assert.equal(r.rows[0].dias,120);
    await db.exec(`update public.pro_acessos set fim=now()-interval '1 second' where usuario_id='${admin}';
      select public.definir_periodo_pro('${admin}',now()-interval '100 days',now()+interval '10 days','mensal')`);
    r=await db.query<{dias:number}>(`select floor(extract(epoch from now()-sequencia_desde)/86400)::integer as dias from public.pro_acessos where usuario_id='${admin}'`);
    assert.equal(r.rows[0].dias,0);
  });
  await caso("visuais PRO limitados ao catálogo e mídia própria presente no bucket", async () => {
    await concederPro(); await midiasPro(); await como(admin);
    await db.exec(`select public.salvar_visual_pro('aurora','pulso','${gifPro}')`);
    await falha(`select public.salvar_visual_pro('url(javascript:1)','ouro',null)`,/check constraint/);
    await falha(`select public.salvar_visual_pro('aurora','comprada',null)`,/check constraint/);
    await falha(`select public.salvar_visual_pro('aurora','ouro','${membro}/${uid(120)}.gif')`,/GIF inválido/);
    await falha(`select public.salvar_visual_pro('aurora','ouro','${bannerPro}')`,/GIF inválido/);
    const r=await db.query<{tema:string}>(`select * from public.ler_visuais_pro(array['${admin}']::uuid[])`);
    assert.equal(r.rows[0].tema,'aurora');
  });
  await caso("colegas ativos veem avatar PRO; externo/banido não enumeram dados", async () => {
    await concederPro(); await midiasPro(); await como(admin);
    await db.exec(`select public.salvar_visual_pro('violeta','ouro','${gifPro}')`);
    await como(membro);
    const r=await db.query<{borda:string;tema:string;gif_path:string}>(`select * from public.ler_visuais_pro(array['${admin}']::uuid[])`);
    assert.equal(r.rows[0].borda,'ouro');assert.equal(r.rows[0].tema,'padrao');assert.equal(r.rows[0].gif_path,gifPro);
    assert.equal((await db.query('select * from public.pro_visuais')).rows.length,0);
    for (const u of [externo,banido]) {
      await como(u);
      assert.equal((await db.query(`select * from public.ler_visuais_pro(array['${admin}']::uuid[])`)).rows.length,0);
      const media=await db.query<{ok:boolean}>(`select public.pode_ler_midia_pro('${gifPro}') as ok`); assert.equal(media.rows[0].ok,false);
    }
  });
  await caso("expiração PRO mascara GIF/borda/medalha sem cron e preserva preferências", async () => {
    await concederPro(); await midiasPro(); await como(admin);
    await db.exec(`select public.salvar_visual_pro('violeta','pulso','${gifPro}'); reset role;
      update public.pro_acessos set inicio=now()-interval '40 days',sequencia_desde=now()-interval '40 days',fim=now() where usuario_id='${admin}'`);
    await como(admin);
    const r=await db.query<{ativo:boolean;borda:string;tema:string;gif_path:null;sequencia_desde:null}>(`select * from public.ler_visuais_pro(array['${admin}']::uuid[])`);
    assert.deepEqual([r.rows[0].ativo,r.rows[0].borda,r.rows[0].tema,r.rows[0].gif_path,r.rows[0].sequencia_desde],[false,'nenhuma','padrao',null,null]);
    assert.equal((await db.query<{tema:string}>('select tema from public.pro_visuais')).rows[0].tema,'violeta');
    await falha(`select public.salvar_visual_pro('aurora','ouro',null)`,/PRO ativo/);
    assert.equal((await db.query<{ok:boolean}>(`select public.pode_ler_midia_pro('${gifPro}') as ok`)).rows[0].ok,false);
  });
  await caso("banner exige PRO e permissão; é privado, expira e pode ser removido sem PRO", async () => {
    await concederPro(); await midiasPro(); await como(admin);
    await db.exec(`select public.salvar_banner_pro('${grupo}',null,'${bannerPro}'); select public.salvar_banner_pro(null,'${evento}','${bannerPro}')`);
    await como(membro);
    assert.equal((await db.query(`select * from public.ler_banner_pro('${grupo}',null)`)).rows.length,1);
    await falha(`select public.salvar_banner_pro('${grupo}',null,'${bannerPro}')`,/Sem permissão/);
    await falha(`select public.salvar_banner_pro(null,'${evento}','${bannerPro}')`,/Sem permissão/);
    await como(externo);assert.equal((await db.query(`select * from public.ler_banner_pro('${grupo}',null)`)).rows.length,0);
    await db.exec(`reset role; update public.pro_acessos set inicio=now()-interval '2 days',sequencia_desde=now()-interval '2 days',fim=now() where usuario_id='${admin}'`);
    await como(admin);
    assert.equal((await db.query(`select * from public.ler_banner_pro(null,'${evento}')`)).rows.length,0);
    await falha(`select public.salvar_banner_pro('${grupo}',null,'${bannerPro}')`,/PRO ativo/);
    await db.exec(`select public.salvar_banner_pro('${grupo}',null,null)`);
  });
  await caso("ex-admin não mantém banner visível nem pode substituir, mesmo com PRO", async () => {
    await concederPro(); await midiasPro(); await como(admin);
    await db.exec(`select public.salvar_banner_pro('${grupo}',null,'${bannerPro}'); select public.salvar_banner_pro(null,'${evento}','${bannerPro}');
      reset role; update public.grupo_membros set is_admin=true where grupo_id='${grupo}' and usuario_id='${membro}';
      update public.grupo_membros set status='banido' where grupo_id='${grupo}' and usuario_id='${admin}'`);
    await como(membro);
    assert.equal((await db.query(`select * from public.ler_banner_pro('${grupo}',null)`)).rows.length,0);
    assert.equal((await db.query(`select * from public.ler_banner_pro(null,'${evento}')`)).rows.length,0);
    await como(admin);await falha(`select public.salvar_banner_pro('${grupo}',null,'${bannerPro}')`,/Sem permissão/);
  });
  await caso("RLS de upload PRO restringe diretório e leitura após expiração", async () => {
    await db.exec('grant usage on schema storage to authenticated; grant select,insert,delete on storage.objects to authenticated');
    await como(membro);
    await falha(`insert into storage.objects(bucket_id,name) values('pro-media','${membro}/${uid(120)}.gif')`,/row-level security/);
    await concederPro();await como(admin);
    await falha(`insert into storage.objects(bucket_id,name) values('pro-media','${membro}/${uid(120)}.gif')`,/row-level security/);
    await falha(`insert into storage.objects(bucket_id,name) values('pro-media','${admin}/${uid(120)}.svg')`,/row-level security/);
    await db.exec(`insert into storage.objects(bucket_id,name) values('pro-media','${gifPro}')`);
    await db.exec(`select public.salvar_visual_pro('aurora','ouro','${gifPro}')`);
    assert.equal((await db.query(`select * from storage.objects where bucket_id='pro-media'`)).rows.length,1);
    await como(externo);assert.equal((await db.query(`select * from storage.objects where bucket_id='pro-media'`)).rows.length,0);
    await db.exec(`reset role; update public.pro_acessos set inicio=now()-interval '2 days',sequencia_desde=now()-interval '2 days',fim=now() where usuario_id='${admin}'`);
    await como(admin);
    // SELECT do objeto é negado após expiração; cleanup administrativo pode ser necessário.
    assert.equal((await db.query(`select * from storage.objects where bucket_id='pro-media'`)).rows.length,0);
  });
  console.log(`\n${total} cenários de banco passaram. Nenhum banco remoto foi acessado.`);
}
main().catch((e) => { console.error(e); process.exitCode=1; }).finally(() => db.close());
