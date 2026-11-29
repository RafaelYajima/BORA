-- Cobrança opcional, sem gateway: declarar pagamento NÃO comprova recebimento.
begin;
set local lock_timeout = '5s';

create table public.evento_pagamento_config (
  evento_id uuid primary key references public.eventos(id) on delete cascade,
  valor_centavos integer not null check(valor_centavos between 1 and 99999999),
  aceita_pix boolean not null,
  aceita_dinheiro boolean not null,
  pix_chave text,
  pix_nome text,
  pix_cidade text,
  versao uuid not null default gen_random_uuid(),
  check(aceita_pix or aceita_dinheiro),
  check((not aceita_pix and pix_chave is null and pix_nome is null and pix_cidade is null) or
    (aceita_pix and pix_chave is not null and char_length(pix_chave) between 3 and 77
      and (pix_chave ~ '^[0-9]{11}$|^[0-9]{14}$|^\+[1-9][0-9]{7,14}$|^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$' or pix_chave ~ '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$')
      and pix_nome is not null and pix_nome ~ '^[A-Z0-9][A-Z0-9 ]{0,24}$'
      and pix_cidade is not null and pix_cidade ~ '^[A-Z0-9][A-Z0-9 ]{0,14}$'))
);
create table public.evento_pagamentos (
  id uuid primary key default gen_random_uuid(),
  evento_id uuid not null references public.eventos(id) on delete restrict,
  usuario_id uuid not null references public.profiles(id) on delete restrict,
  valor_centavos integer not null check(valor_centavos>0),
  forma text not null check(forma in ('pix','dinheiro')),
  status text not null check(status in ('informado','confirmado','recusado')),
  informado_em timestamptz not null default now(),
  versao uuid not null default gen_random_uuid(),
  config_versao uuid not null,
  revisado_em timestamptz,
  revisado_por uuid references public.profiles(id) on delete set null,
  observacao text check(char_length(observacao)<=300),
  unique(evento_id,usuario_id)
);
create table public.evento_pagamento_historico (
  id bigint generated always as identity primary key,
  pagamento_id uuid not null references public.evento_pagamentos(id) on delete restrict,
  ator_id uuid references public.profiles(id) on delete set null,
  status text not null check(status in ('informado','confirmado','recusado')),
  forma text not null check(forma in ('pix','dinheiro')),
  observacao text,
  criado_em timestamptz not null default now()
);
create index evento_pagamentos_usuario_idx on public.evento_pagamentos(usuario_id);
create index evento_pagamento_historico_pagamento_idx on public.evento_pagamento_historico(pagamento_id,id);
alter table public.evento_pagamento_config enable row level security;
alter table public.evento_pagamentos enable row level security;
alter table public.evento_pagamento_historico enable row level security;
revoke all on public.evento_pagamento_config,public.evento_pagamentos,public.evento_pagamento_historico from public,anon,authenticated;
grant select on public.evento_pagamento_config,public.evento_pagamentos,public.evento_pagamento_historico to authenticated;

create function public.pode_gerenciar_pagamento(p_evento uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.eventos e where e.id=p_evento and public.is_grupo_membro(e.grupo_id)
    and (e.criador_id=auth.uid() or public.is_grupo_admin(e.grupo_id)));
$$;
revoke all on function public.pode_gerenciar_pagamento(uuid) from public,anon;
grant execute on function public.pode_gerenciar_pagamento(uuid) to authenticated;
create policy "membros ativos leem configuração de pagamento" on public.evento_pagamento_config for select to authenticated
  using(public.is_evento_grupo_membro(evento_id));
create policy "titular ativo ou organizador lê pagamento" on public.evento_pagamentos for select to authenticated
  using(public.is_evento_grupo_membro(evento_id) and (usuario_id=auth.uid() or public.pode_gerenciar_pagamento(evento_id)));
create policy "histórico segue acesso ao pagamento" on public.evento_pagamento_historico for select to authenticated
  using(exists(select 1 from public.evento_pagamentos p where p.id=pagamento_id));

-- Salva evento e configuração na MESMA transação. Não recebe autoria/timestamps do cliente.
create function public.salvar_evento_com_pagamento(p_evento uuid,p_grupo uuid,p_dados jsonb,p_pagamento jsonb)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_evento uuid; v_config public.evento_pagamento_config%rowtype; v_nova public.evento_pagamento_config%rowtype;
begin
  if auth.uid() is null or not public.is_grupo_membro(p_grupo) then raise exception 'Sem acesso a este grupo.'; end if;
  if p_evento is null then
    insert into public.eventos(grupo_id,criador_id,nome,descricao,data_evento,hora_evento,local_evento,latitude,longitude,publico)
      values(p_grupo,auth.uid(),trim(p_dados->>'nome'),p_dados->>'descricao',(p_dados->>'data_evento')::date,
        (p_dados->>'hora_evento')::time,p_dados->>'local_evento',(p_dados->>'latitude')::double precision,
        (p_dados->>'longitude')::double precision,coalesce((p_dados->>'publico')::boolean,false)) returning id into v_evento;
  else
    select id into v_evento from public.eventos where id=p_evento and grupo_id=p_grupo for update;
    if v_evento is null or not public.pode_gerenciar_pagamento(v_evento) then raise exception 'Sem permissão para editar este evento.'; end if;
    update public.eventos set nome=trim(p_dados->>'nome'),descricao=p_dados->>'descricao',data_evento=(p_dados->>'data_evento')::date,
      hora_evento=(p_dados->>'hora_evento')::time,local_evento=p_dados->>'local_evento',latitude=(p_dados->>'latitude')::double precision,
      longitude=(p_dados->>'longitude')::double precision,publico=coalesce((p_dados->>'publico')::boolean,false) where id=v_evento;
  end if;
  select * into v_config from public.evento_pagamento_config where evento_id=v_evento;
  if p_pagamento is not null and p_pagamento<>'null'::jsonb then
    v_nova:=jsonb_populate_record(null::public.evento_pagamento_config,p_pagamento);
    v_nova.evento_id:=v_evento;
    v_nova.versao:=coalesce(v_config.versao,gen_random_uuid());
    if not coalesce(v_nova.aceita_pix,false) then v_nova.pix_chave:=null; v_nova.pix_nome:=null; v_nova.pix_cidade:=null; end if;
  end if;
  if exists(select 1 from public.evento_pagamentos where evento_id=v_evento) and v_config is distinct from v_nova then
    raise exception 'Já há registros de pagamento. Valor, formas e destinatário não podem ser alterados nem removidos.';
  end if;
  if v_nova.evento_id is not null and v_config is distinct from v_nova then v_nova.versao:=gen_random_uuid(); end if;
  if v_nova.evento_id is null then
    delete from public.evento_pagamento_config where evento_id=v_evento;
  else
    insert into public.evento_pagamento_config select v_nova.* on conflict(evento_id) do update set
      valor_centavos=excluded.valor_centavos,aceita_pix=excluded.aceita_pix,aceita_dinheiro=excluded.aceita_dinheiro,
      pix_chave=excluded.pix_chave,pix_nome=excluded.pix_nome,pix_cidade=excluded.pix_cidade,versao=excluded.versao;
  end if;
  return v_evento;
end;
$$;

-- Lock do evento compartilhado pelas operações financeiras/configuração, sempre antes do pagamento.
create function public.informar_pagamento_evento(p_evento uuid,p_forma text,p_versao uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_config public.evento_pagamento_config%rowtype; v_p public.evento_pagamentos%rowtype;
begin
  perform 1 from public.eventos where id=p_evento for update;
  if not found or auth.uid() is null or not public.is_evento_grupo_membro(p_evento) then raise exception 'Sem acesso a este evento.'; end if;
  select * into v_config from public.evento_pagamento_config where evento_id=p_evento;
  if not found or p_forma is null or p_forma not in ('pix','dinheiro') or
    (p_forma='pix' and not v_config.aceita_pix) or (p_forma='dinheiro' and not v_config.aceita_dinheiro) then
    raise exception 'Forma de pagamento indisponível.';
  end if;
  if p_versao is distinct from v_config.versao then raise exception 'Os dados de pagamento mudaram. Atualize a página. Se já pagou, não pague de novo: contate o organizador.'; end if;
  select * into v_p from public.evento_pagamentos where evento_id=p_evento and usuario_id=auth.uid() for update;
  if found and v_p.status in ('informado','confirmado') then
    if v_p.forma<>p_forma then raise exception 'Já há um registro em análise ou confirmado com outra forma de pagamento.'; end if;
    return v_p.id;
  end if;
  insert into public.evento_pagamentos(evento_id,usuario_id,valor_centavos,forma,status,config_versao)
    values(p_evento,auth.uid(),v_config.valor_centavos,p_forma,'informado',v_config.versao)
    on conflict(evento_id,usuario_id) do update set forma=excluded.forma,status='informado',informado_em=now(),
      revisado_em=null,revisado_por=null,observacao=null,versao=gen_random_uuid(),config_versao=excluded.config_versao returning * into v_p;
  insert into public.evento_pagamento_historico(pagamento_id,ator_id,status,forma) values(v_p.id,auth.uid(),'informado',p_forma);
  return v_p.id;
end;
$$;

create function public.revisar_pagamento_evento(p_pagamento uuid,p_confirmar boolean,p_versao uuid,p_observacao text default null)
returns boolean language plpgsql security definer set search_path=public as $$
declare v_evento uuid; v_p public.evento_pagamentos%rowtype; v_status text; v_obs text:=nullif(trim(p_observacao),'');
begin
  select evento_id into v_evento from public.evento_pagamentos where id=p_pagamento;
  perform 1 from public.eventos where id=v_evento for update;
  if not found or not public.pode_gerenciar_pagamento(v_evento) then raise exception 'Somente o organizador ativo ou administrador pode conferir pagamentos.'; end if;
  if p_confirmar is null then raise exception 'Informe a decisão.'; end if;
  if not p_confirmar and v_obs is null then raise exception 'Informe o motivo da recusa ou correção.'; end if;
  if char_length(v_obs)>300 then raise exception 'Observação limitada a 300 caracteres.'; end if;
  select * into v_p from public.evento_pagamentos where id=p_pagamento for update;
  v_status:=case when p_confirmar then 'confirmado' else 'recusado' end;
  if v_p.status=v_status then return true; end if;
  if p_versao is distinct from v_p.versao then raise exception 'Este registro mudou. Atualize os pagamentos antes de conferir novamente.'; end if;
  -- Não validar declaração de alguém removido/banido. Correções financeiras continuam possíveis.
  if p_confirmar and not public.is_evento_grupo_membro(v_evento,v_p.usuario_id) then raise exception 'Participante não está ativo neste grupo.'; end if;
  update public.evento_pagamentos set status=v_status,revisado_em=now(),revisado_por=auth.uid(),observacao=v_obs,versao=gen_random_uuid() where id=p_pagamento;
  insert into public.evento_pagamento_historico(pagamento_id,ator_id,status,forma,observacao)
    values(p_pagamento,auth.uid(),v_status,v_p.forma,v_obs);
  return true;
end;
$$;
revoke all on function public.salvar_evento_com_pagamento(uuid,uuid,jsonb,jsonb),public.informar_pagamento_evento(uuid,text,uuid),public.revisar_pagamento_evento(uuid,boolean,uuid,text) from public,anon;
grant execute on function public.salvar_evento_com_pagamento(uuid,uuid,jsonb,jsonb),public.informar_pagamento_evento(uuid,text,uuid),public.revisar_pagamento_evento(uuid,boolean,uuid,text) to authenticated;

-- Sem exclusão silenciosa de registros financeiros por DELETE de evento/grupo.
create function public.proteger_evento_com_pagamentos()
returns trigger language plpgsql set search_path=public security definer as $$
begin
  if exists(select 1 from public.evento_pagamentos where evento_id=old.id) then
    raise exception 'Eventos com registros de pagamento não podem ser excluídos. Preserve o histórico financeiro.';
  end if;
  return old;
end;
$$;
create trigger proteger_evento_com_pagamentos before delete on public.eventos for each row execute function public.proteger_evento_com_pagamentos();
commit;
