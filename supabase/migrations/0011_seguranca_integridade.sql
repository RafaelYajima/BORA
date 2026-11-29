-- Revisão de segurança. Aplicar em staging antes de produção (ver docs/implantacao-correcoes.md).
begin;

-- REVOKE de PUBLIC sozinho não remove os grants explícitos do Supabase.
revoke execute on all functions in schema public from public, anon;
revoke execute on function public.buscar_lembretes_pendentes() from authenticated;
revoke execute on function public.marcar_lembrete_enviado(uuid, text) from authenticated;
revoke execute on function public.encerrar_enquetes_expiradas() from authenticated;
revoke execute on function public.expirar_missoes_adaptativas() from authenticated;
grant execute on function public.buscar_lembretes_pendentes(), public.marcar_lembrete_enviado(uuid,text), public.encerrar_enquetes_expiradas(), public.expirar_missoes_adaptativas() to service_role;
-- Novas funções só terão EXECUTE concedido explicitamente.
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- Membership não é uma operação livre de INSERT. Toda entrada valida convite ou visibilidade.
drop policy "entrar no grupo ou admin adicionar membro" on public.grupo_membros;
revoke insert on public.grupo_membros from anon, authenticated;
drop policy "membros legíveis por usuários autenticados" on public.grupo_membros;
create policy "membros visíveis no contexto do grupo" on public.grupo_membros
  for select to authenticated using (usuario_id = auth.uid() or public.is_grupo_membro(grupo_id));
drop policy "sair do grupo ou admin remover membro" on public.grupo_membros;
create policy "somente vínculos ativos podem ser removidos" on public.grupo_membros
  for delete to authenticated using (
    status = 'ativo' and (usuario_id = auth.uid() or public.is_grupo_admin(grupo_id))
  );

create or replace function public.entrar_grupo_por_codigo(p_codigo text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_grupo uuid; v_status text;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta para participar.'; end if;
  select id into v_grupo from public.grupos where codigo = upper(trim(p_codigo)) for update;
  if v_grupo is null then raise exception 'Código não encontrado. Confira seu convite.'; end if;
  select status into v_status from public.grupo_membros where grupo_id=v_grupo and usuario_id=auth.uid();
  if v_status = 'banido' then raise exception 'Seu acesso a este grupo foi bloqueado.'; end if;
  insert into public.grupo_membros(grupo_id,usuario_id) values(v_grupo,auth.uid())
    on conflict(grupo_id,usuario_id) do nothing;
  return v_grupo;
end;
$$;
grant execute on function public.entrar_grupo_por_codigo(text) to authenticated;

create or replace function public.entrar_grupo_publico(p_grupo uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_publico boolean; v_status text;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta para participar.'; end if;
  select publico into v_publico from public.grupos where id=p_grupo for update;
  if not coalesce(v_publico,false) then raise exception 'Este grupo não está aberto para entrada pública.'; end if;
  select status into v_status from public.grupo_membros where grupo_id=p_grupo and usuario_id=auth.uid();
  if v_status='banido' then raise exception 'Seu acesso a este grupo foi bloqueado.'; end if;
  insert into public.grupo_membros(grupo_id,usuario_id) values(p_grupo,auth.uid())
    on conflict(grupo_id,usuario_id) do nothing;
  return true;
end;
$$;

-- UPDATE de linha não equivale a permissão para alterar FKs/autoria/timestamps.
revoke update on public.grupos, public.grupo_membros, public.eventos, public.presencas,
  public.enquetes, public.enquete_votos, public.evento_itens, public.profiles from authenticated, anon;
grant update(nome,descricao,codigo,chat_restrito,publico) on public.grupos to authenticated;
grant update(is_admin,status) on public.grupo_membros to authenticated;
grant update(nome,descricao,data_evento,hora_evento,local_evento,latitude,longitude,publico) on public.eventos to authenticated;
grant update(status) on public.presencas to authenticated;
grant update(titulo,descricao,encerrada,encerra_em) on public.enquetes to authenticated;
grant update(opcao_id) on public.enquete_votos to authenticated;
grant update(usuario_id) on public.evento_itens to authenticated;
grant update(nome,foto) on public.profiles to authenticated;

-- Preservar pelo menos um admin ativo. O lock do grupo serializa ações concorrentes.
create or replace function public.proteger_ultimo_admin()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  perform 1 from public.grupos where id=old.grupo_id for update;
  if not found then return old; end if; -- exclusão em cascata do grupo
  if old.is_admin and old.status='ativo'
    and (tg_op='DELETE' or not new.is_admin or new.status<>'ativo')
    and not exists(select 1 from public.grupo_membros where grupo_id=old.grupo_id
      and id<>old.id and is_admin and status='ativo') then
    raise exception 'Promova outro administrador antes de sair ou remover o último admin.';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
create trigger proteger_ultimo_admin before update or delete on public.grupo_membros
  for each row execute function public.proteger_ultimo_admin();

-- O contrato temporal preserva data/hora existentes e explicita São Paulo.
create or replace function public.inicio_evento(p_data date, p_hora time)
returns timestamptz language sql immutable set search_path=public as $$
  select (p_data + p_hora) at time zone 'America/Sao_Paulo';
$$;
grant execute on function public.inicio_evento(date,time) to authenticated, service_role;
create or replace function public.validar_data_evento()
returns trigger language plpgsql set search_path=public as $$
begin
  if tg_op='UPDATE' and public.inicio_evento(old.data_evento,old.hora_evento)<=now() then
    raise exception 'Eventos encerrados não podem ser editados.';
  end if;
  if public.inicio_evento(new.data_evento,new.hora_evento)<=now() then
    raise exception 'Escolha uma data e um horário futuros para o evento.';
  end if;
  -- O servidor é a autoridade dos timestamps; não aceitar datas para inflar o ranking.
  if tg_op='INSERT' then new.criado_em:=now(); end if;
  return new;
end;
$$;
drop trigger evento_data_futura on public.eventos;
create trigger evento_data_futura before insert or update on public.eventos
  for each row execute function public.validar_data_evento();

drop policy "criador ou admin edita evento" on public.eventos;
create policy "criador ou admin edita evento" on public.eventos for update to authenticated
  using(public.is_grupo_membro(grupo_id) and (criador_id=auth.uid() or public.is_grupo_admin(grupo_id)))
  with check(public.is_grupo_membro(grupo_id) and (criador_id=auth.uid() or public.is_grupo_admin(grupo_id)));
drop policy "criador ou admin exclui evento" on public.eventos;
create policy "criador ou admin exclui evento" on public.eventos for delete to authenticated
  using(public.is_grupo_membro(grupo_id) and (criador_id=auth.uid() or public.is_grupo_admin(grupo_id)));

drop policy "presenças legíveis por usuários autenticados" on public.presencas;
create policy "presenças visíveis no grupo ou ao titular" on public.presencas for select to authenticated
  using(usuario_id=auth.uid() or public.is_evento_grupo_membro(evento_id));
drop policy "usuário altera sua presença" on public.presencas;
create policy "membro altera sua presença" on public.presencas for update to authenticated
  using(usuario_id=auth.uid() and public.is_evento_grupo_membro(evento_id))
  with check(usuario_id=auth.uid() and public.is_evento_grupo_membro(evento_id));
create or replace function public.validar_presenca()
returns trigger language plpgsql set search_path=public as $$
begin
  if not exists(select 1 from public.eventos where id=new.evento_id
    and public.inicio_evento(data_evento,hora_evento)>now()) then
    raise exception 'Este evento já começou ou não está disponível.';
  end if;
  if tg_op='INSERT' or new.status is distinct from old.status then new.respondido_em:=now();
  else new.respondido_em:=old.respondido_em; end if;
  return new;
end;
$$;
create trigger validar_presenca before insert or update on public.presencas
  for each row execute function public.validar_presenca();

-- Garantir que opção e voto sejam da MESMA enquete. NOT VALID preserva legados
-- inconsistentes para revisão, mas aplica a invariável a novos INSERTs/UPDATEs.
alter table public.enquete_opcoes add constraint enquete_opcoes_id_enquete_unique unique(id,enquete_id);
alter table public.enquete_votos add constraint voto_opcao_da_enquete
  foreign key(opcao_id,enquete_id) references public.enquete_opcoes(id,enquete_id) on delete cascade not valid;
drop policy "membro vota uma vez por enquete aberta" on public.enquete_votos;
drop policy "membro troca seu voto em enquete aberta" on public.enquete_votos;
create policy "membro vota uma vez por enquete aberta" on public.enquete_votos for insert to authenticated
  with check(usuario_id=auth.uid() and public.is_enquete_grupo_membro(enquete_id)
    and exists(select 1 from public.enquetes e where e.id=enquete_votos.enquete_id
      and not e.encerrada and (e.encerra_em is null or e.encerra_em>now())));
create policy "membro troca voto em enquete aberta" on public.enquete_votos for update to authenticated
  using(usuario_id=auth.uid() and public.is_enquete_grupo_membro(enquete_id))
  with check(usuario_id=auth.uid() and public.is_enquete_grupo_membro(enquete_id)
    and exists(select 1 from public.enquetes e where e.id=enquete_votos.enquete_id
      and not e.encerrada and (e.encerra_em is null or e.encerra_em>now())));
-- USING também deve rejeitar a troca em enquete encerrada, inclusive noop.
create or replace function public.validar_voto()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  perform 1 from public.enquetes where id=new.enquete_id and not encerrada
    and (encerra_em is null or encerra_em>now()) for share;
  if not found then raise exception 'Esta enquete está encerrada.'; end if;
  return new;
end;
$$;
create trigger validar_voto before insert or update on public.enquete_votos
  for each row execute function public.validar_voto();

drop policy "membro assume item livre ou edita o seu" on public.evento_itens;
create policy "membro assume item livre" on public.evento_itens for update to authenticated
  using(public.is_evento_grupo_membro(evento_id) and (usuario_id is null or usuario_id=auth.uid()))
  with check(public.is_evento_grupo_membro(evento_id) and usuario_id=auth.uid());

drop policy "criador ou admin encerra enquete" on public.enquetes;
create policy "criador ou admin encerra enquete" on public.enquetes for update to authenticated
  using(public.is_grupo_membro(grupo_id) and (criador_id=auth.uid() or public.is_grupo_admin(grupo_id)))
  with check(public.is_grupo_membro(grupo_id) and (criador_id=auth.uid() or public.is_grupo_admin(grupo_id)));

drop policy "criador ou admin exclui enquete" on public.enquetes;
create policy "criador ou admin exclui enquete" on public.enquetes for delete to authenticated
  using(public.is_grupo_membro(grupo_id) and (criador_id=auth.uid() or public.is_grupo_admin(grupo_id)));
drop policy "sugeridor, responsável ou admin remove item" on public.evento_itens;
create policy "membro autorizado remove item" on public.evento_itens for delete to authenticated using (
  public.is_evento_grupo_membro(evento_id) and (usuario_id=auth.uid() or sugerido_por=auth.uid() or public.is_evento_grupo_admin(evento_id))
);

-- Reconciliar colunas legadas encontradas no remoto sem apagá-las ou usá-las como segredo.
-- A UI não apresenta cobrança PIX simulada nem usa codigo_presenca para check-in.
alter table public.eventos add column if not exists formas_pagamento text[];
alter table public.eventos add column if not exists codigo_pagamento text;
alter table public.eventos add column if not exists codigo_presenca text;
comment on column public.eventos.codigo_presenca is 'Legado sem uso. Tokens válidos ficam somente em evento_checkin_tokens.';

-- Remoção/banimento revoga também privilégios herdados de autoria no check-in.
drop policy "eventos legíveis conforme privacidade" on public.eventos;
create policy "eventos legíveis conforme privacidade" on public.eventos for select to authenticated using (
  public.is_grupo_membro(grupo_id) or (publico and exists(select 1 from public.grupos g where g.id=eventos.grupo_id and g.publico))
);
drop policy "organizador lê token de check-in" on public.evento_checkin_tokens;
create policy "organizador ativo lê token de check-in" on public.evento_checkin_tokens for select to authenticated using (
  public.is_evento_grupo_membro(evento_id) and exists(select 1 from public.eventos e where e.id=evento_checkin_tokens.evento_id
    and (e.criador_id=auth.uid() or public.is_grupo_admin(e.grupo_id)))
);
create or replace function public.obter_token_checkin(p_evento uuid)
returns uuid language sql stable security definer set search_path=public as $$
  select t.token from public.evento_checkin_tokens t join public.eventos e on e.id=t.evento_id
    where t.evento_id=p_evento and public.is_grupo_membro(e.grupo_id)
      and (e.criador_id=auth.uid() or public.is_grupo_admin(e.grupo_id));
$$;
create or replace function public.rotacionar_token_checkin(p_evento uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_token uuid;
begin
  if not exists(select 1 from public.eventos e where e.id=p_evento and public.is_grupo_membro(e.grupo_id)
    and (e.criador_id=auth.uid() or public.is_grupo_admin(e.grupo_id))) then
    raise exception 'Sem permissão para rotacionar o QR do evento.';
  end if;
  update public.evento_checkin_tokens set token=gen_random_uuid(),atualizado_em=now()
    where evento_id=p_evento returning token into v_token;
  return v_token;
end;
$$;

create or replace function public.registrar_checkin(p_evento uuid,p_token uuid)
returns table(sucesso boolean,mensagem text,evento_nome text,horario timestamptz)
language plpgsql security definer set search_path=public as $$
declare v_evento public.eventos%rowtype; v_horario timestamptz; v_inicio timestamptz;
begin
  if auth.uid() is null then raise exception 'Entre na sua conta para fazer check-in.'; end if;
  select * into v_evento from public.eventos where id=p_evento;
  if not found or not public.is_grupo_membro(v_evento.grupo_id) then
    return query select false,'Evento indisponível para esta conta.',null::text,null::timestamptz; return;
  end if;
  -- Lock compartilhado serializa com rotação; não há duas fontes de token.
  perform 1 from public.evento_checkin_tokens where evento_id=p_evento and token=p_token for share;
  if not found then
    return query select false,'QR inválido. Peça um novo QR ao organizador.',null::text,null::timestamptz; return;
  end if;
  select criado_em into v_horario from public.evento_checkins where evento_id=p_evento and usuario_id=auth.uid();
  if found then
    return query select true,'Você já havia feito check-in neste evento.',v_evento.nome,v_horario; return;
  end if;
  v_inicio:=public.inicio_evento(v_evento.data_evento,v_evento.hora_evento);
  if now()<v_inicio-interval '2 hours' or now()>v_inicio+interval '12 hours' then
    return query select false,'Check-in disponível de 2 horas antes até 12 horas após o início.',v_evento.nome,null::timestamptz; return;
  end if;
  insert into public.evento_checkins(evento_id,usuario_id) values(p_evento,auth.uid())
    on conflict(evento_id,usuario_id) do nothing;
  select criado_em into v_horario from public.evento_checkins where evento_id=p_evento and usuario_id=auth.uid();
  return query select true,'Check-in registrado!',v_evento.nome,v_horario;
end;
$$;

-- Autoria e timestamps de novas mensagens são definidos pelo servidor.
create or replace function public.timestamp_mensagem()
returns trigger language plpgsql set search_path=public as $$
begin new.criado_em:=now(); return new; end;
$$;
create trigger timestamp_mensagem before insert on public.mensagens
  for each row execute function public.timestamp_mensagem();

update storage.buckets set file_size_limit=5242880,
  allowed_mime_types=array['image/jpeg','image/png','image/webp'] where id='avatars';

commit;
