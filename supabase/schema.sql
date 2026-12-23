-- Clube da Sobrevivência: banco de dados da loja.
-- Cole tudo no SQL Editor do Supabase e clique em Run. Pode ser executado de novo sem apagar pedidos.
--
-- Regras de acesso:
--   visitante  -> lê produtos e fretes, cria pedido (criar_pedido) e acompanha o próprio
--                 pedido (consultar_pedido) usando o código secreto do link
--   admin      -> lê pedidos, muda status/rastreio/nota, preços, estoque, fretes e a chave Pix
--   conta comum-> igual a visitante

create table if not exists public.administradores (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table if not exists public.produtos (
  id          text primary key,
  nome        text not null,
  preco       numeric(10,2) not null check (preco > 0),
  disponivel  boolean not null default true,
  restrito    boolean not null default false,       -- exige 18 anos
  volumoso    boolean not null default false,       -- usa o frete de pacote grande
  variacoes   text[] not null default '{}'
);

-- Preço por região e tamanho. Preço vazio = opção não oferecida.
create table if not exists public.fretes (
  regiao         text not null check (regiao in ('DF', 'Centro-Oeste', 'Sudeste', 'Sul', 'Nordeste', 'Norte')),
  servico        text not null check (servico in ('PAC', 'SEDEX')),
  preco_pequeno  numeric(10,2) check (preco_pequeno >= 0),
  preco_grande   numeric(10,2) check (preco_grande >= 0),
  prazo          integer not null check (prazo between 1 and 60),  -- dias úteis
  primary key (regiao, servico)
);

-- Uma linha só. O cliente recebe a chave Pix apenas junto com o pedido dele.
create table if not exists public.configuracoes (
  id          boolean primary key default true check (id),
  pix_chave   text not null default '' check (char_length(pix_chave) <= 77),
  pix_nome    text not null default '' check (char_length(pix_nome) <= 25),
  pix_cidade  text not null default '' check (char_length(pix_cidade) <= 15)
);
insert into public.configuracoes default values on conflict do nothing;

create table if not exists public.pedidos (
  id            uuid primary key,
  numero        bigint generated always as identity unique,
  criado_em     timestamptz not null default now(),
  cliente       text not null check (char_length(cliente) between 2 and 80),
  telefone      text not null check (telefone ~ '^[0-9]{10,13}$'),
  cep           text not null check (cep ~ '^[0-9]{8}$'),
  rua           text not null check (char_length(rua) between 2 and 120),
  numero_casa   text not null check (char_length(numero_casa) between 1 and 20),
  complemento   text not null default '' check (char_length(complemento) <= 80),
  bairro        text not null check (char_length(bairro) between 2 and 80),
  cidade        text not null check (char_length(cidade) between 2 and 80),
  uf            text not null check (uf ~ '^[A-Z]{2}$'),
  frete_servico text not null,
  frete_prazo   integer not null,
  frete_valor   numeric(10,2) not null,
  rastreio      text not null default '' check (rastreio ~ '^[A-Za-z0-9-]{0,40}$'),
  observacao    text not null default '' check (char_length(observacao) <= 500),
  nota_interna  text not null default '' check (char_length(nota_interna) <= 1000),
  status        text not null default 'novo'
                check (status in ('novo', 'confirmado', 'enviado', 'entregue', 'cancelado')),
  total         numeric(10,2) not null default 0
);
create index if not exists pedidos_telefone_idx on public.pedidos (telefone, criado_em);

create table if not exists public.pedido_itens (
  id              bigint generated always as identity primary key,
  pedido_id       uuid not null references public.pedidos (id) on delete cascade,
  produto_id      text not null references public.produtos (id),
  nome            text not null,
  variacao        text not null default '',
  preco_unitario  numeric(10,2) not null,
  quantidade      integer not null check (quantidade between 1 and 20)
);
create index if not exists pedido_itens_pedido_idx on public.pedido_itens (pedido_id);

-- Pagamento automático pelo Mercado Pago e produtos sem preço ("Em breve").
alter table public.produtos alter column preco drop not null;
alter table public.pedidos add column if not exists email text not null default ''
  check (char_length(email) <= 120 and (email = '' or email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'));
alter table public.pedidos add column if not exists pago_em timestamptz;   -- preenchido só pela função "pix"
alter table public.pedidos add column if not exists mp_id bigint;          -- pagamento no Mercado Pago
alter table public.pedidos add column if not exists mp_status text not null default '';

-- Limite de acessos. Guarda só um resumo (hash com sal) do IP, por no máximo 1 dia de uso.
create schema if not exists private;
revoke all on schema private from public;
create table if not exists private.sal (id boolean primary key default true check (id), valor uuid not null default gen_random_uuid());
insert into private.sal default values on conflict do nothing;
create table if not exists private.acessos (chave text not null, em timestamptz not null default now());
create index if not exists acessos_chave_idx on private.acessos (chave, em);
create index if not exists acessos_em_idx on private.acessos (em);

create or replace function public.permitir_acesso(p_chave text, p_max integer, p_segundos integer) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_chave text;
begin
  select encode(sha256(convert_to(valor::text || p_chave, 'UTF8')), 'hex') into v_chave from private.sal;
  perform pg_advisory_xact_lock(hashtextextended(v_chave, 0)); -- requisições simultâneas contam uma a uma
  delete from private.acessos where em < now() - interval '1 day';
  if (select count(*) from private.acessos
      where chave = v_chave and em > now() - make_interval(secs => p_segundos)) >= p_max then
    return false;
  end if;
  insert into private.acessos (chave) values (v_chave);
  return true;
end;
$$;
revoke all on function public.permitir_acesso(text, integer, integer) from public, anon, authenticated;
grant execute on function public.permitir_acesso(text, integer, integer) to service_role;

create or replace function public.ip_do_visitante() returns text
language sql stable set search_path = ''
as $$
  select coalesce(h ->> 'cf-connecting-ip', trim(split_part(h ->> 'x-forwarded-for', ',', 1)), '')
  from (select nullif(current_setting('request.headers', true), '')::json as h) x;
$$;
revoke all on function public.ip_do_visitante() from public, anon, authenticated;

-- Quando o cliente declarou ter 18 anos (só em pedidos com itens restritos)
alter table public.pedidos add column if not exists maior_idade_em timestamptz;

-- Quem é administrador. Com o segundo fator ativado, a senha sozinha não basta (aal2 = senha + código).
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.administradores where user_id = (select auth.uid()))
    and (coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
         or not exists (select 1 from auth.mfa_factors
                        where user_id = (select auth.uid()) and status = 'verified'));
$$;

-- Região pelo CEP (não pelo estado digitado, que o cliente poderia trocar para pagar menos).
create or replace function public.regiao_do_cep(p_cep text) returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_cep !~ '^[0-9]{8}$' then null
    when n between 1000 and 39999 then 'Sudeste'
    when n between 40000 and 65999 then 'Nordeste'
    when n between 66000 and 69999 or n between 76800 and 77999 then 'Norte'
    when n between 70000 and 72799 or n between 73000 and 73699 then 'DF'
    when n between 72800 and 76799 or n between 78000 and 79999 then 'Centro-Oeste'
    when n between 80000 and 99999 then 'Sul'
  end
  from (select case when p_cep ~ '^[0-9]{8}$' then left(p_cep, 5)::integer end as n) x;
$$;

-- Estoque por produto e cor (variacao vazia = produto sem cores). quantidade vazia = sem controle, vende sempre.
-- O pedido reserva as unidades na hora em que é feito; cancelar o pedido devolve.
create table if not exists public.estoques (
  produto_id  text not null references public.produtos (id) on delete cascade,
  variacao    text not null default '',
  quantidade  integer check (quantidade between 0 and 99999),
  primary key (produto_id, variacao)
);
-- Marca o que saiu do estoque, para devolver só o que foi mesmo retirado.
alter table public.pedido_itens add column if not exists baixado boolean not null default false;

create or replace function private.baixar_estoque(p_pedido uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_falta record;
begin
  -- Trava sempre na mesma ordem: dois clientes não levam a última unidade nem travam um ao outro.
  perform 1 from public.estoques e
    where exists (select 1 from public.pedido_itens i
                  where i.pedido_id = p_pedido and i.produto_id = e.produto_id and i.variacao = e.variacao)
    order by e.produto_id, e.variacao for update;

  select i.nome, i.variacao, e.quantidade into v_falta
    from (select produto_id, variacao, min(nome) as nome, sum(quantidade) as pedida from public.pedido_itens
          where pedido_id = p_pedido and not baixado group by produto_id, variacao) i
    join public.estoques e on e.produto_id = i.produto_id and e.variacao = i.variacao
    where e.quantidade < i.pedida order by i.nome limit 1;
  if found then
    v_falta.nome := v_falta.nome || case when v_falta.variacao <> '' then ' (' || v_falta.variacao || ')' else '' end;
    if v_falta.quantidade = 0 then
      raise exception 'Produto esgotado: %.', v_falta.nome;
    end if;
    raise exception 'Estoque insuficiente de %. Unidades disponíveis: %.', v_falta.nome, v_falta.quantidade;
  end if;

  update public.estoques e set quantidade = e.quantidade - i.pedida
    from (select produto_id, variacao, sum(quantidade) as pedida from public.pedido_itens
          where pedido_id = p_pedido and not baixado group by produto_id, variacao) i
    where e.produto_id = i.produto_id and e.variacao = i.variacao and e.quantidade is not null;
  update public.pedido_itens i set baixado = true from public.estoques e
    where i.pedido_id = p_pedido and not i.baixado
      and e.produto_id = i.produto_id and e.variacao = i.variacao and e.quantidade is not null;
end;
$$;

create or replace function private.devolver_estoque(p_pedido uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform 1 from public.estoques e
    where exists (select 1 from public.pedido_itens i
                  where i.pedido_id = p_pedido and i.produto_id = e.produto_id and i.variacao = e.variacao)
    order by e.produto_id, e.variacao for update;
  update public.estoques e set quantidade = least(e.quantidade + i.devolvida, 99999)
    from (select produto_id, variacao, sum(quantidade) as devolvida from public.pedido_itens
          where pedido_id = p_pedido and baixado group by produto_id, variacao) i
    where e.produto_id = i.produto_id and e.variacao = i.variacao and e.quantidade is not null;
  update public.pedido_itens set baixado = false where pedido_id = p_pedido and baixado;
end;
$$;

create or replace function private.ao_mudar_status() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.status = 'cancelado' then
    perform private.devolver_estoque(new.id);
  elsif old.status = 'cancelado' then
    perform private.baixar_estoque(new.id); -- reabrir exige que ainda haja estoque
  end if;
  return null;
end;
$$;
revoke all on function private.baixar_estoque(uuid), private.devolver_estoque(uuid), private.ao_mudar_status()
  from public, anon, authenticated;

drop trigger if exists estoque_do_pedido on public.pedidos;
create trigger estoque_do_pedido after update of status on public.pedidos
  for each row when (old.status is distinct from new.status) execute function private.ao_mudar_status();

-- O que a loja mostra. Só produtos com controle, e no máximo 20 (o limite por pedido): o total real fica no painel.
create or replace function public.consultar_estoque() returns table (produto_id text, variacao text, quantidade integer)
language sql stable security definer set search_path = ''
as $$
  select e.produto_id, e.variacao, least(e.quantidade, 20) from public.estoques e where e.quantidade is not null;
$$;

-- Única porta de entrada para pedidos. Preço e frete vêm sempre do banco, nunca do navegador.
create or replace function public.criar_pedido(p_pedido jsonb, p_itens jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_id     uuid;
  v_tel    text := coalesce(p_pedido ->> 'telefone', '');
  v_numero bigint;
  v_total  numeric(10,2) := 0;
  v_item   jsonb;
  v_prod   public.produtos;
  v_qtd    integer;
  v_var    text;
  v_unid   integer := 0;
  v_grande boolean := false;
  v_restrito boolean := false;
  v_ip     text := public.ip_do_visitante();
  v_frete  public.fretes;
  v_valor  numeric(10,2);
begin
  v_id := (p_pedido ->> 'id')::uuid;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array'
     or jsonb_array_length(p_itens) not between 1 and 30 then
    raise exception 'O carrinho está vazio ou grande demais.';
  end if;

  -- Reenvio do mesmo pedido (clique duplo, internet instável): devolve o que já existe.
  select numero, total into v_numero, v_total from public.pedidos where id = v_id;
  if found then
    return jsonb_build_object('numero', v_numero, 'total', v_total);
  end if;
  v_total := 0;

  if (select count(*) from public.pedidos
      where telefone = v_tel and criado_em > now() - interval '1 hour') >= 5 then
    raise exception 'Muitos pedidos seguidos com este telefone. Peça ajuda pelo WhatsApp.';
  end if;

  -- Limite por conexão e geral. Pedidos recusados não contam (a transação é desfeita).
  if (v_ip <> '' and not public.permitir_acesso('pedido:' || v_ip, 10, 3600))
     or not public.permitir_acesso('pedido:todos', 100, 3600) then
    raise exception 'Muitos pedidos em pouco tempo. Tente mais tarde ou peça ajuda pelo WhatsApp.';
  end if;

  select * into v_frete from public.fretes
   where regiao = public.regiao_do_cep(p_pedido ->> 'cep') and servico = p_pedido ->> 'frete_servico';
  if not found then
    raise exception 'Escolha uma opção de frete válida para o seu CEP.';
  end if;

  insert into public.pedidos (id, cliente, telefone, cep, rua, numero_casa, complemento, bairro, cidade, uf,
                              email, observacao, frete_servico, frete_prazo, frete_valor)
  values (v_id, trim(p_pedido ->> 'cliente'), v_tel, p_pedido ->> 'cep', trim(p_pedido ->> 'rua'),
          trim(p_pedido ->> 'numero_casa'), coalesce(trim(p_pedido ->> 'complemento'), ''),
          trim(p_pedido ->> 'bairro'), trim(p_pedido ->> 'cidade'), upper(trim(p_pedido ->> 'uf')),
          lower(coalesce(trim(p_pedido ->> 'email'), '')),
          coalesce(trim(p_pedido ->> 'observacao'), ''), v_frete.servico, v_frete.prazo, 0)
  returning numero into v_numero;

  for v_item in select value from jsonb_array_elements(p_itens) loop
    select * into v_prod from public.produtos where id = v_item ->> 'produto_id';
    if not found or not v_prod.disponivel or v_prod.preco is null then
      raise exception 'Um dos produtos está esgotado.';
    end if;
    if v_prod.restrito and (p_pedido ->> 'maior_idade')::boolean is not true then
      raise exception 'Este pedido exige ser maior de 18 anos.';
    end if;

    v_qtd := (v_item ->> 'quantidade')::integer;
    if v_qtd is null or v_qtd not between 1 and 20 then
      raise exception 'Quantidade inválida.';
    end if;

    v_var := coalesce(v_item ->> 'variacao', '');
    if (cardinality(v_prod.variacoes) = 0 and v_var <> '')
       or (cardinality(v_prod.variacoes) > 0 and not (v_var = any (v_prod.variacoes))) then
      raise exception 'Opção de produto inválida.';
    end if;

    insert into public.pedido_itens (pedido_id, produto_id, nome, variacao, preco_unitario, quantidade)
    values (v_id, v_prod.id, v_prod.nome, v_var, v_prod.preco, v_qtd);
    v_total := v_total + v_prod.preco * v_qtd;
    v_unid := v_unid + v_qtd;
    v_grande := v_grande or v_prod.volumoso;
    v_restrito := v_restrito or v_prod.restrito;
  end loop;

  perform private.baixar_estoque(v_id);

  -- Mesma regra de JS/api.js: pacote grande com item volumoso ou mais de 4 unidades.
  v_valor := case when v_grande or v_unid > 4 then v_frete.preco_grande else v_frete.preco_pequeno end;
  if v_valor is null then
    raise exception 'Escolha uma opção de frete válida para o seu CEP.';
  end if;
  v_total := v_total + v_valor;

  -- O cliente nunca paga um valor diferente do que viu na tela.
  if v_total is distinct from (p_pedido ->> 'total_esperado')::numeric then
    raise exception 'Os preços foram atualizados. Recarregue a página e confira o novo total.';
  end if;

  update public.pedidos set total = v_total, frete_valor = v_valor,
    maior_idade_em = case when v_restrito then now() end where id = v_id;
  return jsonb_build_object('numero', v_numero, 'total', v_total);
exception
  -- Troca erros técnicos do banco por uma mensagem que não revela a estrutura interna.
  when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range
    or invalid_parameter_value or untranslatable_character then
    raise exception 'Confira os dados do pedido e tente de novo.';
end;
$$;

-- Acompanhamento: só quem tem o código do link vê o pedido, e sem telefone nem endereço completo.
create or replace function public.consultar_pedido(p_id uuid) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'numero', p.numero, 'criado_em', p.criado_em, 'status', p.status, 'total', p.total,
    'frete_servico', p.frete_servico, 'frete_prazo', p.frete_prazo, 'frete_valor', p.frete_valor,
    'rastreio', p.rastreio, 'cidade', p.cidade, 'uf', p.uf,
    'itens', (select jsonb_agg(jsonb_build_object('nome', i.nome, 'variacao', i.variacao,
                'preco_unitario', i.preco_unitario, 'quantidade', i.quantidade) order by i.id)
              from public.pedido_itens i where i.pedido_id = p.id),
    'pix', case when p.status = 'novo' and c.pix_chave <> '' then
             jsonb_build_object('chave', c.pix_chave, 'nome', c.pix_nome, 'cidade', c.pix_cidade) end)
  from public.pedidos p cross join public.configuracoes c
  where p.id = p_id;
$$;

-- Permissões
alter table public.administradores enable row level security;
alter table public.produtos        enable row level security;
alter table public.pedidos         enable row level security;
alter table public.fretes          enable row level security;
alter table public.configuracoes   enable row level security;
alter table public.pedido_itens    enable row level security;
alter table public.estoques        enable row level security;

revoke all on public.administradores, public.produtos, public.pedidos, public.pedido_itens,
  public.fretes, public.configuracoes, public.estoques
  from anon, authenticated;
grant select on public.produtos, public.fretes to anon, authenticated;
grant update (preco, disponivel) on public.produtos to authenticated;
grant select, update (quantidade) on public.estoques to authenticated;
grant update (preco_pequeno, preco_grande, prazo) on public.fretes to authenticated;
grant select on public.pedidos, public.pedido_itens, public.configuracoes to authenticated;
grant update (status, nota_interna, rastreio) on public.pedidos to authenticated;
grant update (pix_chave, pix_nome, pix_cidade) on public.configuracoes to authenticated;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.criar_pedido(jsonb, jsonb) from public;
grant execute on function public.criar_pedido(jsonb, jsonb) to anon, authenticated;
revoke all on function public.consultar_pedido(uuid) from public;
grant execute on function public.consultar_pedido(uuid) to anon, authenticated;

revoke all on function public.consultar_estoque() from public;
grant execute on function public.consultar_estoque() to anon, authenticated;

drop policy if exists "admin le estoques" on public.estoques;
create policy "admin le estoques" on public.estoques
  for select to authenticated using ((select public.is_admin()));
drop policy if exists "admin edita estoques" on public.estoques;
create policy "admin edita estoques" on public.estoques
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "todos leem fretes" on public.fretes;
create policy "todos leem fretes" on public.fretes
  for select to anon, authenticated using (true);
drop policy if exists "admin edita fretes" on public.fretes;
create policy "admin edita fretes" on public.fretes
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "admin le configuracoes" on public.configuracoes;
create policy "admin le configuracoes" on public.configuracoes
  for select to authenticated using ((select public.is_admin()));
drop policy if exists "admin edita configuracoes" on public.configuracoes;
create policy "admin edita configuracoes" on public.configuracoes
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "todos leem produtos" on public.produtos;
create policy "todos leem produtos" on public.produtos
  for select to anon, authenticated using (true);
drop policy if exists "admin edita produtos" on public.produtos;
create policy "admin edita produtos" on public.produtos
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "admin le pedidos" on public.pedidos;
create policy "admin le pedidos" on public.pedidos
  for select to authenticated using ((select public.is_admin()));
drop policy if exists "admin edita pedidos" on public.pedidos;
create policy "admin edita pedidos" on public.pedidos
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
drop policy if exists "admin le itens" on public.pedido_itens;
create policy "admin le itens" on public.pedido_itens
  for select to authenticated using ((select public.is_admin()));

-- Produtos iniciais (não sobrescreve preços já alterados na dashboard)
insert into public.produtos (id, nome, preco, restrito, volumoso, variacoes) values
  ('canivete-tatico',   'Canivete Tático',                 69.99, true,  false, '{}'),
  ('faca-xingu',        'Faca Xingu',                      65.90, true,  false, '{}'),
  ('mochila-tatica',    'Mochila Tática',                 210.00, false, true,  '{}'),
  ('pulseira-paracord', 'Pulseira Paracord',               35.00, false, false, '{}'),
  ('oculos-tatico',     'Óculos Tático',                   55.90, false, false, '{}'),
  ('bone-tatico',       'Boné Tático',                     45.00, false, false, '{Camuflado,Caqui,Preto}'),
  ('kit-aph',           'Kit de APH Tático e Torniquete', 199.90, false, false, '{}'),
  ('push-dagger',       'Push Dagger',                     35.00, true,  false, '{}')
on conflict (id) do nothing;

-- Sem preço: aparecem como "Em breve" até o preço ser preenchido na dashboard.
insert into public.produtos (id, nome, preco, restrito, volumoso, variacoes) values
  ('kit-torniquete', 'Kit Torniquete', null, false, false, '{}'),
  ('torniquete-desmodus', 'Torniquete T-APH Desmodus', null, false, false, '{}'),
  ('spray-defesa', 'Spray de Defesa CP25', null, true, false, '{}'),
  ('bastao-retratil', 'Bastão Retrátil', null, true, false, '{}'),
  ('isca-lamazon', 'Isca Lamazon', null, false, false, '{}'),
  ('isca-soft-bait', 'Isca Soft Bait', null, false, false, '{}'),
  ('isca-frog', 'Isca Frog', null, false, false, '{}'),
  ('estojo-tartaruga', 'Estojo Tartaruga', null, false, false, '{}'),
  ('snap-pesca', 'Snap de Pesca nº 2', null, false, false, '{}'),
  ('facao-tatico', 'Facão Tático', null, true, false, '{}'),
  ('cobertor-termico', 'Cobertor Térmico', null, false, false, '{}'),
  ('boinha-pesca', 'Boinha de Pesca nº 3', null, false, false, '{}')
on conflict (id) do nothing;

-- Uma linha de estoque por produto e cor, começando sem controle (não muda quantidades já preenchidas).
insert into public.estoques (produto_id, variacao)
  select p.id, v.variacao from public.produtos p
  cross join lateral unnest(case when cardinality(p.variacoes) = 0 then array[''] else p.variacoes end) as v(variacao)
on conflict do nothing;

-- Fretes iniciais: simulador dos Correios em 21/12/2026, à vista, saindo de Brasília.
-- Pequeno = 1 kg, 20x15x10 cm. Grande = 2 kg, 45x30x20 cm. Uma capital de referência por região.
-- ESTIMADOS (não cotados): pacote grande PAC de Centro-Oeste e Nordeste. null = não cotado, opção desligada.
insert into public.fretes (regiao, servico, preco_pequeno, preco_grande, prazo) values
  ('DF', 'PAC', 25.80, 29.70, 5),
  ('DF', 'SEDEX', 27.60, null, 1),
  ('Centro-Oeste', 'PAC', 29.80, 34.10, 5),
  ('Centro-Oeste', 'SEDEX', 34.00, null, 1),
  ('Sudeste', 'PAC', 34.10, 37.60, 5),
  ('Sudeste', 'SEDEX', 65.00, null, 1),
  ('Sul', 'PAC', 38.00, 41.80, 6),
  ('Sul', 'SEDEX', 83.60, null, 2),
  ('Nordeste', 'PAC', 45.50, 49.80, 6),
  ('Nordeste', 'SEDEX', null, null, 3),
  ('Norte', 'PAC', 45.50, 49.80, 17),
  ('Norte', 'SEDEX', 97.30, null, 2)
on conflict (regiao, servico) do nothing;

-- ÚLTIMO PASSO, separado: depois de criar seu usuário em Authentication > Users,
-- rode a linha abaixo trocando o e-mail:
--
--   insert into public.administradores select id from auth.users where email = 'SEU-EMAIL';
