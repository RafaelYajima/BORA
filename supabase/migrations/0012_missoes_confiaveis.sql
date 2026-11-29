begin;

-- Sem writes diretos: catálogo, baseline, prazo e transições pertencem ao servidor.
revoke insert,update,delete on public.missoes_adaptativas,public.missao_eventos from authenticated,anon;
drop policy "membro ativo recebe missão" on public.missoes_adaptativas;
drop policy "usuário aceita ou recusa sua missão" on public.missoes_adaptativas;
drop policy "usuário registra eventos das suas missões" on public.missao_eventos;
-- Missões ativas antigas tinham parâmetros do cliente; não continuar a premiá-las.
-- Histórico concluído é preservado para revisão, não apagado silenciosamente.
update public.missoes_adaptativas set status='expirada'
  where status in ('oferecida','aceita');

create or replace function public.contagens_engajamento(p_grupo uuid,p_usuario uuid)
returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object(
    'eventos_criados',(select count(*) from public.eventos where grupo_id=p_grupo and criador_id=p_usuario),
    'presencas_confirmadas',(select count(*) from public.presencas p join public.eventos e on e.id=p.evento_id
      where e.grupo_id=p_grupo and p.usuario_id=p_usuario and p.status='vou'),
    'presencas_antecipadas',(select count(*) from public.presencas p join public.eventos e on e.id=p.evento_id
      where e.grupo_id=p_grupo and p.usuario_id=p_usuario and p.status='vou'
      and public.inicio_evento(e.data_evento,e.hora_evento)>=p.respondido_em+interval '1 day'),
    'mensagens',(select count(*) from public.mensagens where grupo_id=p_grupo and usuario_id=p_usuario)
  );
$$;
-- Helper interno: sem EXECUTE para clientes; nunca pode ser usado para enumerar terceiros.
revoke all on function public.contagens_engajamento(uuid,uuid) from public,anon,authenticated;

create or replace function public.resumo_engajamento_grupo(p_grupo uuid)
returns table(usuario_id uuid,contagens jsonb,bonus integer)
language plpgsql stable security definer set search_path=public as $$
begin
  if not public.is_grupo_membro(p_grupo) then raise exception 'Sem acesso a este grupo.'; end if;
  return query select m.usuario_id,public.contagens_engajamento(p_grupo,m.usuario_id),
    coalesce((select sum(a.recompensa)::integer from public.missoes_adaptativas a
      where a.grupo_id=p_grupo and a.usuario_id=m.usuario_id and a.status='concluida'),0)
    from public.grupo_membros m where m.grupo_id=p_grupo and m.status='ativo';
end;
$$;
grant execute on function public.resumo_engajamento_grupo(uuid) to authenticated;

-- Janela semanal em São Paulo. Lock por usuário/grupo evita ofertas duplicadas entre abas.
-- Até três ofertas (duas trocas) e uma conclusão por semana.
create or replace function public.oferecer_missao(p_grupo uuid)
returns setof public.missoes_adaptativas
language plpgsql security definer set search_path=public as $$
declare
  v_m public.missoes_adaptativas%rowtype; v_c jsonb; v_perfil text; v_indice double precision;
  v_admin boolean; v_restrito boolean; v_desde timestamptz; v_total integer;
  v_semana timestamptz := date_trunc('week',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
  v_alvo integer:=2; v_historico integer; v_taxa double precision; v_qtd integer;
  v_explorar boolean; v_catalogo record; v_disponiveis integer; v_antecipaveis integer;
begin
  if auth.uid() is null or not public.is_grupo_membro(p_grupo) then raise exception 'Sem acesso a este grupo.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('missao:'||p_grupo::text||':'||auth.uid()::text,0));
  update public.missoes_adaptativas set status='expirada' where grupo_id=p_grupo and usuario_id=auth.uid()
    and status in ('oferecida','aceita') and expira_em<=now();
  select * into v_m from public.missoes_adaptativas where grupo_id=p_grupo and usuario_id=auth.uid()
    and status in ('oferecida','aceita') order by criado_em desc limit 1;
  if found then return next v_m; return; end if;
  select * into v_m from public.missoes_adaptativas where grupo_id=p_grupo and usuario_id=auth.uid()
    and criado_em>=v_semana and status='concluida' order by criado_em desc limit 1;
  if found then return next v_m; return; end if;
  if (select count(*) from public.missoes_adaptativas where grupo_id=p_grupo and usuario_id=auth.uid() and criado_em>=v_semana)>=3 then
    raise exception 'Você já recebeu três ofertas nesta semana. Novos desafios na próxima segunda-feira.';
  end if;

  v_c:=public.contagens_engajamento(p_grupo,auth.uid());
  select is_admin,criado_em into v_admin,v_desde from public.grupo_membros where grupo_id=p_grupo and usuario_id=auth.uid();
  select chat_restrito into v_restrito from public.grupos where id=p_grupo;
  select count(*) into v_total from public.eventos where grupo_id=p_grupo;
  v_indice:=0.25*least(1.0,(v_c->>'presencas_confirmadas')::numeric/greatest(1,v_total))
    +0.20*least(1.0,(v_c->>'eventos_criados')::numeric/greatest(1,v_total))
    +0.20*least(1.0,(v_c->>'presencas_antecipadas')::numeric/greatest(1,(v_c->>'presencas_confirmadas')::int))
    +0.15*least(1.0,(v_c->>'mensagens')::numeric/10)
    +0.20*least(1.0,greatest(0,extract(epoch from now()-v_desde)/86400)/60);
  v_perfil:=case when (v_c->>'eventos_criados')::int>=3 and v_indice>=0.6 then 'embaixador'
    when v_admin or (v_c->>'eventos_criados')::int>=1 or (v_c->>'mensagens')::int>=6 then 'organizador'
    when (v_c->>'presencas_confirmadas')::int>=2 or v_indice>=0.45 then 'participante' else 'iniciante' end;
  select count(*),avg(case when status='concluida' then 1.0 else 0.0 end) into v_qtd,v_taxa from (
    select status from public.missoes_adaptativas where grupo_id=p_grupo and usuario_id=auth.uid()
      and criado_em>=now()-interval '42 days' and status in ('concluida','expirada','recusada')
      order by criado_em desc limit 5
  ) h;
  if v_qtd>=2 then v_alvo:=case when v_taxa>=0.8 then 3 when v_taxa<=0.2 then 1 else 2 end; end if;
  v_alvo:=greatest(case when v_perfil='embaixador' then 2 else 1 end,
    least(case when v_perfil='iniciante' then 1 when v_perfil='participante' then 2 else 3 end,v_alvo));
  select count(*) into v_historico from public.missoes_adaptativas where grupo_id=p_grupo and usuario_id=auth.uid();
  v_explorar:=random()<greatest(0.02,0.15/(1+0.08*v_historico));
  select count(*),count(*) filter(where public.inicio_evento(e.data_evento,e.hora_evento)>=now()+interval '1 day')
    into v_disponiveis,v_antecipaveis from public.eventos e where grupo_id=p_grupo
    and public.inicio_evento(e.data_evento,e.hora_evento)>now()
    and not exists(select 1 from public.presencas p where p.evento_id=e.id and p.usuario_id=auth.uid() and p.status='vou');

  with catalogo(tipo,metrica,meta,dificuldade,recompensa) as (values
    ('confirmar','presencas_confirmadas',1,1,8),('antecipar','presencas_antecipadas',1,1,10),
    ('mensagem','mensagens',2,1,10),('antecipar','presencas_antecipadas',2,2,20),
    ('criar_evento','eventos_criados',1,2,24),('mensagem','mensagens',4,2,20),
    ('confirmar','presencas_confirmadas',3,3,32),('criar_evento','eventos_criados',2,3,45)
  ), candidatas as (
    select c.*,
      (1.0+(select count(*) from public.missoes_adaptativas h where h.grupo_id=p_grupo and h.usuario_id=auth.uid() and h.tipo=c.tipo and h.status='concluida')) /
      (2.0+(select count(*) from public.missoes_adaptativas h where h.grupo_id=p_grupo and h.usuario_id=auth.uid() and h.tipo=c.tipo and h.status in ('concluida','expirada','recusada'))) as probabilidade
    from catalogo c where
      c.dificuldade between (case when v_perfil='embaixador' then 2 else 1 end)
        and (case when v_perfil='iniciante' then 1 when v_perfil='participante' then 2 else 3 end)
      and (c.tipo<>'mensagem' or not v_restrito or v_admin)
      and (c.tipo<>'confirmar' or c.meta<=v_disponiveis)
      and (c.tipo<>'antecipar' or c.meta<=v_antecipaveis)
  ) select * into v_catalogo from candidatas c order by
    case when v_explorar then random() else c.probabilidade*c.recompensa/(c.dificuldade*10.0)*(case when c.dificuldade=v_alvo then 1.15 else 1 end) end desc,
    c.tipo,c.meta limit 1;
  if not found then return; end if; -- Sem oportunidades, não oferecer desafio impossível.
  insert into public.missoes_adaptativas(usuario_id,grupo_id,tipo,metrica,meta,dificuldade,recompensa,perfil,justificativa,baseline,expira_em)
    values(auth.uid(),p_grupo,v_catalogo.tipo,v_catalogo.metrica,v_catalogo.meta,v_catalogo.dificuldade,v_catalogo.recompensa,v_perfil,
      format('Perfil %s. Contagens verificadas no banco; meta %s, nível %s. Escolha por %s entre desafios disponíveis.',v_perfil,v_catalogo.meta,v_catalogo.dificuldade,case when v_explorar then 'exploração' else 'utilidade estimada' end),
      v_c,v_semana+interval '7 days') returning * into v_m;
  insert into public.missao_eventos(missao_id,usuario_id,evento) values(v_m.id,auth.uid(),'exposicao');
  return next v_m;
end;
$$;
grant execute on function public.oferecer_missao(uuid) to authenticated;

create or replace function public.responder_missao(p_missao uuid,p_aceitar boolean)
returns setof public.missoes_adaptativas language plpgsql security definer set search_path=public as $$
declare v_m public.missoes_adaptativas%rowtype;
begin
  select * into v_m from public.missoes_adaptativas where id=p_missao and usuario_id=auth.uid() for update;
  if not found or not public.is_grupo_membro(v_m.grupo_id) or v_m.expira_em<=now()
    or v_m.status not in ('oferecida','aceita') then raise exception 'Esta missão não está disponível.'; end if;
  if p_aceitar and v_m.status='aceita' then return next v_m; return; end if;
  update public.missoes_adaptativas set status=case when p_aceitar then 'aceita' else 'recusada' end,
    aceita_em=case when p_aceitar then now() else aceita_em end where id=p_missao returning * into v_m;
  insert into public.missao_eventos(missao_id,usuario_id,evento) values(p_missao,auth.uid(),case when p_aceitar then 'aceite' else 'recusa' end);
  return next v_m;
end;
$$;
grant execute on function public.responder_missao(uuid,boolean) to authenticated;

create or replace function public.concluir_missao(p_missao uuid)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_m public.missoes_adaptativas%rowtype; v_c jsonb;
begin
  select * into v_m from public.missoes_adaptativas where id=p_missao and usuario_id=auth.uid() for update;
  if not found or not public.is_grupo_membro(v_m.grupo_id) then return false; end if;
  if v_m.status='concluida' then return true; end if; -- retry não duplica evento/recompensa
  if v_m.status<>'aceita' or v_m.expira_em<=now() then return false; end if;
  v_c:=public.contagens_engajamento(v_m.grupo_id,auth.uid());
  if (v_c->>v_m.metrica)::integer-(v_m.baseline->>v_m.metrica)::integer<v_m.meta then return false; end if;
  update public.missoes_adaptativas set status='concluida',concluida_em=now() where id=p_missao;
  insert into public.missao_eventos(missao_id,usuario_id,evento) values(p_missao,auth.uid(),'conclusao');
  return true;
end;
$$;

-- Expiração idempotente, sem SELECT/UPDATE separados que duplicam logs concorrentes.
create or replace function public.expirar_missoes_adaptativas()
returns integer language plpgsql security definer set search_path=public as $$
declare v_total integer;
begin
  with expiradas as (
    update public.missoes_adaptativas set status='expirada'
      where status in ('oferecida','aceita') and expira_em<=now() returning id,usuario_id
  ), logs as (
    insert into public.missao_eventos(missao_id,usuario_id,evento)
      select id,usuario_id,'expiracao' from expiradas returning id
  ) select count(*)::integer into v_total from logs;
  return v_total;
end;
$$;

commit;
