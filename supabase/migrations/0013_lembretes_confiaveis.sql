begin;

create table public.lembrete_processamentos(
  lembrete_id uuid not null references public.evento_lembretes(id) on delete cascade,
  janela text not null check(janela in ('24h','1h')),
  token uuid not null,
  bloqueado_ate timestamptz not null,
  tentativas integer not null default 1,
  primary key(lembrete_id,janela)
);
alter table public.lembrete_processamentos enable row level security;
revoke all on public.lembrete_processamentos from anon,authenticated;
grant all on public.lembrete_processamentos to service_role;


-- A fila usa vencimento + confirmação, não uma janela menor que o intervalo do cron.
create or replace function public.buscar_lembretes_pendentes()
returns table(lembrete_id uuid,evento_id uuid,evento_nome text,inicio timestamptz,local_evento text,
  usuario_id uuid,email text,canal text,janela text)
language sql security definer stable set search_path=public as $$
  select l.id,e.id,e.nome,public.inicio_evento(e.data_evento,e.hora_evento),e.local_evento,
    l.usuario_id,u.email,l.canal,j.janela
  from public.evento_lembretes l join public.eventos e on e.id=l.evento_id
  join auth.users u on u.id=l.usuario_id
  cross join (values('24h',interval '24 hours',interval '1 hour'),('1h',interval '1 hour',interval '0 hours')) j(janela,antes,limite)
  where public.is_grupo_membro(e.grupo_id,l.usuario_id)
    and not exists(select 1 from public.presencas p where p.evento_id=e.id and p.usuario_id=l.usuario_id and p.status='nao_vou')
    and now()>=public.inicio_evento(e.data_evento,e.hora_evento)-j.antes
    and now()<public.inicio_evento(e.data_evento,e.hora_evento)-j.limite
    and not exists(select 1 from public.lembretes_enviados le where le.lembrete_id=l.id and le.janela=j.janela)
    and not exists(select 1 from public.lembrete_processamentos pr where pr.lembrete_id=l.id and pr.janela=j.janela
      and (pr.tentativas>=5 or pr.bloqueado_ate>now()))
  order by public.inicio_evento(e.data_evento,e.hora_evento),l.id limit 200;
$$;


create or replace function public.reservar_lembrete(p_lembrete uuid,p_janela text)
returns uuid language plpgsql security definer set search_path=public as $$
declare v_token uuid;
begin
  if not exists(select 1 from public.buscar_lembretes_pendentes() p where p.lembrete_id=p_lembrete and p.janela=p_janela) then return null; end if;
  insert into public.lembrete_processamentos(lembrete_id,janela,token,bloqueado_ate)
    values(p_lembrete,p_janela,gen_random_uuid(),now()+interval '2 minutes')
    on conflict(lembrete_id,janela) do update set token=excluded.token,
      bloqueado_ate=excluded.bloqueado_ate,tentativas=lembrete_processamentos.tentativas+1
      where lembrete_processamentos.bloqueado_ate<=now() and lembrete_processamentos.tentativas<5
    returning token into v_token;
  return v_token;
end;
$$;

create or replace function public.finalizar_lembrete(p_lembrete uuid,p_janela text,p_token uuid,p_sucesso boolean)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  perform 1 from public.lembrete_processamentos where lembrete_id=p_lembrete and janela=p_janela and token=p_token for update;
  if not found then return false; end if;
  if p_sucesso then
    perform public.marcar_lembrete_enviado(p_lembrete,p_janela);
    -- Lock mantido até o final da transação; a linha de enviado impede novo claim.
  else
    update public.lembrete_processamentos set bloqueado_ate=now()+interval '5 minutes'
      where lembrete_id=p_lembrete and janela=p_janela;
  end if;
  return true;
end;
$$;
revoke all on function public.reservar_lembrete(uuid,text),public.finalizar_lembrete(uuid,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.reservar_lembrete(uuid,text),public.finalizar_lembrete(uuid,text,uuid,boolean) to service_role;

-- Aplica o contrato a novos endpoints; legados inválidos são ignorados pelo sender.
alter table public.push_subscriptions add constraint push_endpoint_provedor
  check(endpoint ~ '^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/') not valid;

-- Limite por dispositivo/conta; serialização evita exceder a cota com inserts paralelos.
create or replace function public.limitar_inscricoes_push()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('push:'||new.usuario_id::text,0));
  if not exists(select 1 from public.push_subscriptions where endpoint=new.endpoint)
    and (select count(*) from public.push_subscriptions where usuario_id=new.usuario_id)>=10 then
    raise exception 'Limite de dez dispositivos atingido para esta conta.';
  end if;
  new.criado_em:=now();
  return new;
end;
$$;
create trigger limitar_inscricoes_push before insert on public.push_subscriptions
  for each row execute function public.limitar_inscricoes_push();

-- Não recria cron/secrets. Em projetos que já têm o job, aumenta a frequência.
do $$
declare v_job bigint;
begin
  if exists(select 1 from pg_extension where extname='pg_cron') then
    select jobid into v_job from cron.job where jobname='bora-lembretes';
    if v_job is not null then perform cron.alter_job(v_job,schedule:='*/5 * * * *'); end if;
  end if;
end;
$$;

commit;
