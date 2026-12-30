-- Pedidos de resumo dos e-mails de podcasts. Pode ser aplicado de novo sobre a tabela existente.
--   episodio: botão "Resumo detalhado"; os dados do episódio estão no estado público
--   avulso:   página "Pedir outro episódio"; `dados` diz qual é o episódio
--   mensal:   sugestões do mês; `dados` diz o mês
-- Só a função pedir-resumo (service_role) lê e escreve: o anon não tem acesso nenhum.

create table if not exists public.pedidos_resumo (
  bilhete uuid primary key default gen_random_uuid(),
  hash text not null check (hash ~ '^[0-9a-f]{64}$'),
  programa text not null,
  titulo text not null,
  status text not null default 'reservado' check (status in ('reservado', 'enviado', 'falhou')),
  criado_em timestamptz not null default now(),
  concluido_em timestamptz
);

alter table public.pedidos_resumo add column if not exists tipo text not null default 'episodio'
  check (tipo in ('episodio', 'avulso', 'mensal'));
alter table public.pedidos_resumo add column if not exists dados jsonb;

create index if not exists pedidos_resumo_hash on public.pedidos_resumo (hash, criado_em desc);
create index if not exists pedidos_resumo_dia on public.pedidos_resumo (criado_em);

alter table public.pedidos_resumo enable row level security;
revoke all on public.pedidos_resumo from public, anon, authenticated;
grant select, insert, update on public.pedidos_resumo to service_role;

-- Decide e reserva numa transação só, para dois cliques juntos não virarem dois pedidos.
-- situacao: aceito | andamento | ja_enviado | limite
drop function if exists public.reservar_pedido(text, text, text, boolean);
create or replace function public.reservar_pedido(
  p_hash text, p_programa text, p_titulo text, p_denovo boolean, p_tipo text default 'episodio', p_dados jsonb default null)
returns table (situacao text, bilhete uuid, quando timestamptz)
language plpgsql
set search_path = ''
as $$
#variable_conflict use_column
declare
  ultimo public.pedidos_resumo;
  novo uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('pedidos_resumo'));

  select * into ultimo from public.pedidos_resumo p
   where p.hash = p_hash and p.status <> 'falhou'
   order by p.criado_em desc limit 1;

  -- Reserva sem conclusão há mais de 20 minutos é rodada que morreu: pode pedir de novo.
  if ultimo.status = 'reservado' and ultimo.criado_em > now() - interval '20 minutes' then
    return query select 'andamento'::text, null::uuid, ultimo.criado_em;
    return;
  end if;
  if ultimo.status = 'enviado' and not p_denovo then
    return query select 'ja_enviado'::text, null::uuid, ultimo.concluido_em;
    return;
  end if;

  -- O mensal não gasta o limite do dia, mas desiste depois de 3 tentativas no mesmo mês.
  if p_tipo = 'mensal' and (select count(*) >= 3 from public.pedidos_resumo p where p.hash = p_hash) then
    return query select 'limite'::text, null::uuid, null::timestamptz;
    return;
  end if;

  -- 10 por dia; os que falharam têm folga própria, para uma pane não gastar o limite do dia.
  if p_tipo <> 'mensal' and (select count(*) filter (where p.status <> 'falhou') >= 10 or count(*) >= 30 from public.pedidos_resumo p
       where p.tipo <> 'mensal' and (p.criado_em at time zone 'America/Sao_Paulo')::date = (now() at time zone 'America/Sao_Paulo')::date) then
    return query select 'limite'::text, null::uuid, null::timestamptz;
    return;
  end if;

  insert into public.pedidos_resumo as p (hash, programa, titulo, tipo, dados)
  values (p_hash, left(p_programa, 200), left(p_titulo, 500), p_tipo, p_dados) returning p.bilhete into novo;
  return query select 'aceito'::text, novo, now();
end;
$$;

revoke execute on function public.reservar_pedido(text, text, text, boolean, text, jsonb) from public, anon, authenticated;
grant execute on function public.reservar_pedido(text, text, text, boolean, text, jsonb) to service_role;
