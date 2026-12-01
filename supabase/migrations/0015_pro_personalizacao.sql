-- Fundação PRO sem cobrança: somente serviço confiável concede períodos.
begin;
set local lock_timeout='5s';

create table public.pro_acessos (
  usuario_id uuid primary key references public.profiles(id) on delete cascade,
  inicio timestamptz not null,
  fim timestamptz not null,
  sequencia_desde timestamptz not null,
  ciclo text not null check(ciclo in ('mensal','anual')),
  check(fim>inicio and sequencia_desde>=inicio and sequencia_desde<fim)
);
alter table public.pro_acessos enable row level security;
revoke all on public.pro_acessos from public,anon,authenticated;
grant select on public.pro_acessos to authenticated;
grant all on public.pro_acessos to service_role;
create policy "titular lê período PRO" on public.pro_acessos for select to authenticated using(usuario_id=auth.uid());

create function public.pro_ativo(p_usuario uuid default auth.uid()) returns boolean
language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.pro_acessos where usuario_id=p_usuario and inicio<=now() and fim>now());
$$;
revoke all on function public.pro_ativo(uuid) from public,anon;
grant execute on function public.pro_ativo(uuid) to authenticated,service_role;

-- Futuro webhook deve validar assinatura, idempotência e conciliar cobrança ANTES desta RPC.
-- Cancelamento de renovação não altera fim: o acesso dura até o prazo concedido.
create function public.definir_periodo_pro(p_usuario uuid,p_inicio timestamptz,p_fim timestamptz,p_ciclo text)
returns void language plpgsql security definer set search_path=public as $$
declare v_anterior public.pro_acessos%rowtype; v_sequencia timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended('pro:'||p_usuario::text,0));
  if p_inicio is null or p_fim is null or p_inicio>now() or p_fim<=now() or p_fim<=p_inicio
    or p_fim-p_inicio>interval '367 days' or p_ciclo is null or p_ciclo not in ('mensal','anual') then
    raise exception 'Período PRO inválido.';
  end if;
  select * into v_anterior from public.pro_acessos where usuario_id=p_usuario for update;
  if found and p_fim<v_anterior.fim then raise exception 'Não reduza período já concedido por esta RPC.'; end if;
  -- Após interrupção, nem uma concessão retroativa restaura a sequência antiga.
  v_sequencia:=case when v_anterior.fim>now() and p_inicio<=v_anterior.fim
    then v_anterior.sequencia_desde else greatest(p_inicio,now()) end;
  insert into public.pro_acessos(usuario_id,inicio,fim,sequencia_desde,ciclo)
    values(p_usuario,least(p_inicio,v_sequencia),p_fim,v_sequencia,p_ciclo)
    on conflict(usuario_id) do update set inicio=excluded.inicio,fim=excluded.fim,
      sequencia_desde=excluded.sequencia_desde,ciclo=excluded.ciclo;
end;
$$;
revoke all on function public.definir_periodo_pro(uuid,timestamptz,timestamptz,text) from public,anon,authenticated;
grant execute on function public.definir_periodo_pro(uuid,timestamptz,timestamptz,text) to service_role;

create table public.pro_visuais (
  usuario_id uuid primary key references public.profiles(id) on delete cascade,
  tema text not null default 'padrao' check(tema in ('padrao','oceano','violeta','floresta','rubi','aurora','crepusculo')),
  borda text not null default 'nenhuma' check(borda in ('nenhuma','safira','ouro','aurora','pulso')),
  gif_path text,
  check(gif_path is null or (gif_path like usuario_id::text||'/%' and gif_path ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}\.gif$'))
);
alter table public.pro_visuais enable row level security;
revoke all on public.pro_visuais from public,anon,authenticated;
grant select on public.pro_visuais to authenticated;
create policy "titular lê preferências PRO" on public.pro_visuais for select to authenticated using(usuario_id=auth.uid());

create table public.pro_banners (
  id uuid primary key default gen_random_uuid(),
  grupo_id uuid unique references public.grupos(id) on delete cascade,
  evento_id uuid unique references public.eventos(id) on delete cascade,
  usuario_id uuid not null references public.profiles(id) on delete cascade,
  imagem_path text not null,
  check(num_nonnulls(grupo_id,evento_id)=1),
  check(imagem_path like usuario_id::text||'/%' and imagem_path ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}\.(png|jpg|webp)$')
);
alter table public.pro_banners enable row level security;
revoke all on public.pro_banners from public,anon,authenticated;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values('pro-media','pro-media',false,5242880,array['image/gif','image/jpeg','image/png','image/webp']);

-- Sem URLs arbitrárias/HTML/CSS: apenas objetos presentes em bucket privado.
create function public.salvar_visual_pro(p_tema text,p_borda text,p_gif text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if not public.pro_ativo() then raise exception 'PRO ativo necessário para personalizar.'; end if;
  if p_gif is not null and not exists(select 1 from storage.objects where bucket_id='pro-media' and name=p_gif
    and name like auth.uid()::text||'/%' and name ~ '\.gif$') then raise exception 'GIF inválido ou indisponível.'; end if;
  insert into public.pro_visuais(usuario_id,tema,borda,gif_path) values(auth.uid(),p_tema,p_borda,p_gif)
    on conflict(usuario_id) do update set tema=excluded.tema,borda=excluded.borda,gif_path=excluded.gif_path;
end;
$$;
revoke all on function public.salvar_visual_pro(text,text,text) from public,anon;
grant execute on function public.salvar_visual_pro(text,text,text) to authenticated;

create function public.ler_visuais_pro(p_usuarios uuid[])
returns table(usuario_id uuid,ativo boolean,fim timestamptz,sequencia_desde timestamptz,tema text,borda text,gif_path text)
language sql stable security definer set search_path=public as $$
  select p.id,public.pro_ativo(p.id),case when public.pro_ativo(p.id) then a.fim end,
    case when public.pro_ativo(p.id) then a.sequencia_desde end,
    case when public.pro_ativo(p.id) and p.id=auth.uid() then coalesce(v.tema,'padrao') else 'padrao' end,
    case when public.pro_ativo(p.id) then coalesce(v.borda,'nenhuma') else 'nenhuma' end,
    case when public.pro_ativo(p.id) then v.gif_path end
  from public.profiles p left join public.pro_acessos a on a.usuario_id=p.id left join public.pro_visuais v on v.usuario_id=p.id
  where p.id=any(p_usuarios[1:100]) and (p.id=auth.uid() or exists(
    select 1 from public.grupo_membros eu join public.grupo_membros outro on outro.grupo_id=eu.grupo_id
    where eu.usuario_id=auth.uid() and eu.status='ativo' and outro.usuario_id=p.id and outro.status='ativo'));
$$;
revoke all on function public.ler_visuais_pro(uuid[]) from public,anon;
grant execute on function public.ler_visuais_pro(uuid[]) to authenticated;

create function public.salvar_banner_pro(p_grupo uuid,p_evento uuid,p_imagem text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if num_nonnulls(p_grupo,p_evento)<>1 then raise exception 'Escolha um grupo ou evento.'; end if;
  if (p_grupo is not null and not public.is_grupo_admin(p_grupo)) or
    (p_evento is not null and not public.pode_gerenciar_pagamento(p_evento)) then raise exception 'Sem permissão para este banner.'; end if;
  -- Remover banner continua permitido ao organizador mesmo sem PRO.
  if p_imagem is null then delete from public.pro_banners where grupo_id=p_grupo or evento_id=p_evento; return; end if;
  if not public.pro_ativo() then raise exception 'PRO ativo necessário para adicionar banner.'; end if;
  if not exists(select 1 from storage.objects where bucket_id='pro-media' and name=p_imagem and name like auth.uid()::text||'/%'
    and name ~ '\.(jpg|png|webp)$') then raise exception 'Imagem inválida ou indisponível.'; end if;
  if p_grupo is not null then
    insert into public.pro_banners(grupo_id,usuario_id,imagem_path) values(p_grupo,auth.uid(),p_imagem)
      on conflict(grupo_id) do update set usuario_id=excluded.usuario_id,imagem_path=excluded.imagem_path;
  else
    insert into public.pro_banners(evento_id,usuario_id,imagem_path) values(p_evento,auth.uid(),p_imagem)
      on conflict(evento_id) do update set usuario_id=excluded.usuario_id,imagem_path=excluded.imagem_path;
  end if;
end;
$$;

create function public.banner_pro_visivel(p_id uuid)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.pro_banners b where b.id=p_id and public.pro_ativo(b.usuario_id) and (
    (b.grupo_id is not null and public.is_grupo_admin(b.grupo_id,b.usuario_id) and public.is_grupo_membro(b.grupo_id)) or
    (b.evento_id is not null and exists(select 1 from public.eventos e where e.id=b.evento_id
      and public.is_grupo_membro(e.grupo_id,b.usuario_id) and (e.criador_id=b.usuario_id or public.is_grupo_admin(e.grupo_id,b.usuario_id))
      and public.is_grupo_membro(e.grupo_id)))
  ));
$$;
create function public.ler_banner_pro(p_grupo uuid,p_evento uuid)
returns table(imagem_path text,fim timestamptz)
language sql stable security definer set search_path=public as $$
  select b.imagem_path,a.fim from public.pro_banners b join public.pro_acessos a on a.usuario_id=b.usuario_id
  where num_nonnulls(p_grupo,p_evento)=1 and (b.grupo_id=p_grupo or b.evento_id=p_evento) and public.banner_pro_visivel(b.id);
$$;
revoke all on function public.salvar_banner_pro(uuid,uuid,text),public.banner_pro_visivel(uuid),public.ler_banner_pro(uuid,uuid) from public,anon;
grant execute on function public.salvar_banner_pro(uuid,uuid,text),public.ler_banner_pro(uuid,uuid) to authenticated;
-- Helper interno não precisa ser executável pelo cliente.
revoke all on function public.banner_pro_visivel(uuid) from authenticated;

create function public.pode_ler_midia_pro(p_nome text)
returns boolean language sql stable security definer set search_path=public as $$
  select exists(select 1 from public.pro_acessos a where p_nome like a.usuario_id::text||'/%' and public.pro_ativo(a.usuario_id) and (
    a.usuario_id=auth.uid() or exists(select 1 from public.pro_visuais v where v.usuario_id=a.usuario_id and v.gif_path=p_nome and exists(
      select 1 from public.grupo_membros eu join public.grupo_membros outro on outro.grupo_id=eu.grupo_id
      where eu.usuario_id=auth.uid() and eu.status='ativo' and outro.usuario_id=a.usuario_id and outro.status='ativo'))
    or exists(select 1 from public.pro_banners b where b.imagem_path=p_nome and public.banner_pro_visivel(b.id))
  ));
$$;
revoke all on function public.pode_ler_midia_pro(text) from public,anon;
grant execute on function public.pode_ler_midia_pro(text) to authenticated;
create policy "PRO envia mídia própria" on storage.objects for insert to authenticated with check(bucket_id='pro-media'
  and public.pro_ativo() and name like auth.uid()::text||'/%' and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}\.(gif|jpg|png|webp)$');
create policy "mídia PRO contextual" on storage.objects for select to authenticated using(bucket_id='pro-media' and public.pode_ler_midia_pro(name));
create policy "titular remove mídia PRO" on storage.objects for delete to authenticated using(bucket_id='pro-media' and name like auth.uid()::text||'/%');
commit;
