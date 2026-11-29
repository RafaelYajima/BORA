-- BORA 2.0 — gamificação adaptativa com missões semanais.
-- A escolha da missão acontece no cliente; a conclusão é validada no banco.

create table public.missoes_adaptativas (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.profiles (id) on delete cascade,
  grupo_id uuid not null references public.grupos (id) on delete cascade,
  tipo text not null check (tipo in ('confirmar', 'antecipar', 'criar_evento', 'mensagem')),
  metrica text not null check (metrica in ('presencas_confirmadas', 'presencas_antecipadas', 'eventos_criados', 'mensagens')),
  meta integer not null check (meta between 1 and 10),
  dificuldade integer not null check (dificuldade between 1 and 3),
  recompensa integer not null check (recompensa between 1 and 100),
  perfil text not null check (perfil in ('iniciante', 'participante', 'organizador', 'embaixador')),
  justificativa text not null check (char_length(justificativa) between 1 and 1000),
  baseline jsonb not null check (
    baseline ?& array['eventos_criados', 'presencas_confirmadas', 'presencas_antecipadas', 'mensagens']
  ),
  status text not null default 'oferecida' check (
    status in ('oferecida', 'aceita', 'recusada', 'concluida', 'expirada')
  ),
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null default (now() + interval '7 days'),
  aceita_em timestamptz,
  concluida_em timestamptz,
  check (
    (tipo = 'confirmar' and metrica = 'presencas_confirmadas')
    or (tipo = 'antecipar' and metrica = 'presencas_antecipadas')
    or (tipo = 'criar_evento' and metrica = 'eventos_criados')
    or (tipo = 'mensagem' and metrica = 'mensagens')
  )
);

create index missoes_usuario_grupo_idx on public.missoes_adaptativas (usuario_id, grupo_id, criado_em desc);
create index missoes_grupo_status_idx on public.missoes_adaptativas (grupo_id, status);
-- Apenas uma missão ativa por pessoa e grupo; trocar/recusar libera a próxima.
create unique index missoes_ativas_por_usuario_idx
  on public.missoes_adaptativas (usuario_id, grupo_id)
  where status in ('oferecida', 'aceita');

create table public.missao_eventos (
  id uuid primary key default gen_random_uuid(),
  missao_id uuid not null references public.missoes_adaptativas (id) on delete cascade,
  usuario_id uuid not null references public.profiles (id) on delete cascade,
  evento text not null check (evento in ('exposicao', 'aceite', 'recusa', 'conclusao', 'expiracao')),
  criado_em timestamptz not null default now()
);

create index missao_eventos_missao_idx on public.missao_eventos (missao_id, criado_em);
create index missao_eventos_usuario_idx on public.missao_eventos (usuario_id, evento, criado_em);

create or replace function public.is_missao_propria(p_missao uuid, p_usuario uuid default auth.uid())
returns boolean language sql security definer stable set search_path = public as $$
  select exists (
    select 1 from public.missoes_adaptativas m
    where m.id = p_missao and m.usuario_id = p_usuario
  );
$$;

grant execute on function public.is_missao_propria(uuid, uuid) to authenticated;

alter table public.missoes_adaptativas enable row level security;
alter table public.missao_eventos enable row level security;

-- Cada usuário vê suas missões; o grupo vê só as concluídas para compor o ranking.
create policy "missões visíveis para o próprio usuário e concluídas no grupo" on public.missoes_adaptativas
  for select to authenticated using (
    usuario_id = auth.uid()
    or (status = 'concluida' and public.is_grupo_membro(grupo_id))
  );

create policy "membro ativo recebe missão" on public.missoes_adaptativas
  for insert to authenticated with check (
    usuario_id = auth.uid()
    and status = 'oferecida'
    and public.is_grupo_membro(grupo_id)
  );

-- Aceite/recusa são ações do usuário; conclusão só pela RPC validada abaixo.
create policy "usuário aceita ou recusa sua missão" on public.missoes_adaptativas
  for update to authenticated
  using (usuario_id = auth.uid() and status in ('oferecida', 'aceita'))
  with check (usuario_id = auth.uid() and status in ('aceita', 'recusada'));

create policy "usuário lê os eventos das suas missões" on public.missao_eventos
  for select to authenticated using (
    usuario_id = auth.uid() and public.is_missao_propria(missao_id)
  );

create policy "usuário registra eventos das suas missões" on public.missao_eventos
  for insert to authenticated with check (
    usuario_id = auth.uid()
    and public.is_missao_propria(missao_id)
    and evento in ('exposicao', 'aceite', 'recusa')
  );

-- A conclusão é atômica: a meta é comparada com os dados reais do banco.
create or replace function public.concluir_missao(p_missao uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_missao public.missoes_adaptativas%rowtype;
  v_inicial integer;
  v_atual integer := 0;
begin
  select * into v_missao
  from public.missoes_adaptativas
  where id = p_missao
    and usuario_id = auth.uid()
    and status = 'aceita'
    and expira_em > now();

  if not found then
    return false;
  end if;

  v_inicial := coalesce((v_missao.baseline ->> v_missao.metrica)::integer, 0);

  select case v_missao.metrica
    when 'presencas_confirmadas' then (
      select count(*)::integer
      from public.presencas p
      join public.eventos e on e.id = p.evento_id
      where e.grupo_id = v_missao.grupo_id
        and p.usuario_id = v_missao.usuario_id
        and p.status = 'vou'
    )
    when 'presencas_antecipadas' then (
      select count(*)::integer
      from public.presencas p
      join public.eventos e on e.id = p.evento_id
      where e.grupo_id = v_missao.grupo_id
        and p.usuario_id = v_missao.usuario_id
        and p.status = 'vou'
        and (e.data_evento + e.hora_evento) > timezone('America/Sao_Paulo', p.respondido_em) + interval '1 day'
    )
    when 'eventos_criados' then (
      select count(*)::integer
      from public.eventos
      where grupo_id = v_missao.grupo_id and criador_id = v_missao.usuario_id
    )
    when 'mensagens' then (
      select count(*)::integer
      from public.mensagens
      where grupo_id = v_missao.grupo_id and usuario_id = v_missao.usuario_id
    )
    else 0
  end into v_atual;

  if v_atual - v_inicial < v_missao.meta then
    return false;
  end if;

  update public.missoes_adaptativas
    set status = 'concluida', concluida_em = now()
    where id = p_missao;

  insert into public.missao_eventos (missao_id, usuario_id, evento)
  values (p_missao, v_missao.usuario_id, 'conclusao');

  return true;
end;
$$;

grant execute on function public.concluir_missao(uuid) to authenticated;

create or replace function public.expirar_missoes_adaptativas()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_missao record;
  v_total integer := 0;
begin
  for v_missao in
    select id, usuario_id
    from public.missoes_adaptativas
    where status in ('oferecida', 'aceita') and expira_em <= now()
  loop
    update public.missoes_adaptativas
      set status = 'expirada'
      where id = v_missao.id;
    insert into public.missao_eventos (missao_id, usuario_id, evento)
    values (v_missao.id, v_missao.usuario_id, 'expiracao');
    v_total := v_total + 1;
  end loop;
  return v_total;
end;
$$;
