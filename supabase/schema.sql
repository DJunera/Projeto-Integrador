-- Clube da Sobrevivência: banco de dados da loja.
-- Cole tudo no SQL Editor do Supabase e clique em Run. Pode ser executado de novo sem apagar pedidos.
--
-- Regras de acesso:
--   visitante  -> lê produtos e cria pedido pela função criar_pedido (o preço vem do banco)
--   admin      -> lê pedidos, muda status/nota, muda preço/disponibilidade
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
  variacoes   text[] not null default '{}'
);

create table if not exists public.pedidos (
  id            uuid primary key,
  numero        bigint generated always as identity unique,
  criado_em     timestamptz not null default now(),
  cliente       text not null check (char_length(cliente) between 2 and 80),
  telefone      text not null check (telefone ~ '^[0-9]{10,13}$'),
  local         text not null check (char_length(local) between 2 and 160),
  pagamento     text not null check (pagamento in ('Pix', 'Cartão', 'Dinheiro')),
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

-- Quem é administrador
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.administradores where user_id = (select auth.uid()));
$$;

-- Única porta de entrada para pedidos. Nunca confia em preço enviado pelo navegador.
create or replace function public.criar_pedido(
  p_id uuid, p_cliente text, p_telefone text, p_local text, p_pagamento text,
  p_observacao text, p_maior_idade boolean, p_itens jsonb
) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_numero bigint;
  v_total  numeric(10,2) := 0;
  v_item   jsonb;
  v_prod   public.produtos;
  v_qtd    integer;
  v_var    text;
begin
  if p_itens is null or jsonb_typeof(p_itens) <> 'array'
     or jsonb_array_length(p_itens) not between 1 and 30 then
    raise exception 'O carrinho está vazio ou grande demais.';
  end if;

  -- Reenvio do mesmo pedido (clique duplo, internet instável): devolve o que já existe.
  select numero, total into v_numero, v_total from public.pedidos where id = p_id;
  if found then
    return jsonb_build_object('numero', v_numero, 'total', v_total);
  end if;

  if (select count(*) from public.pedidos
      where telefone = p_telefone and criado_em > now() - interval '1 hour') >= 5 then
    raise exception 'Muitos pedidos seguidos com este telefone. Fale conosco pelo WhatsApp.';
  end if;

  insert into public.pedidos (id, cliente, telefone, local, pagamento, observacao)
  values (p_id, trim(p_cliente), p_telefone, trim(p_local), p_pagamento, coalesce(trim(p_observacao), ''))
  returning numero into v_numero;

  v_total := 0;
  for v_item in select value from jsonb_array_elements(p_itens) loop
    select * into v_prod from public.produtos where id = v_item ->> 'produto_id';
    if not found or not v_prod.disponivel then
      raise exception 'Um dos produtos está esgotado.';
    end if;
    if v_prod.restrito and p_maior_idade is not true then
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
    values (p_id, v_prod.id, v_prod.nome, v_var, v_prod.preco, v_qtd);
    v_total := v_total + v_prod.preco * v_qtd;
  end loop;

  update public.pedidos set total = v_total where id = p_id;
  return jsonb_build_object('numero', v_numero, 'total', v_total);
end;
$$;

-- Permissões
alter table public.administradores enable row level security;
alter table public.produtos        enable row level security;
alter table public.pedidos         enable row level security;
alter table public.pedido_itens    enable row level security;

revoke all on public.administradores, public.produtos, public.pedidos, public.pedido_itens
  from anon, authenticated;
grant select on public.produtos to anon, authenticated;
grant update (preco, disponivel) on public.produtos to authenticated;
grant select on public.pedidos, public.pedido_itens to authenticated;
grant update (status, nota_interna) on public.pedidos to authenticated;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
revoke all on function public.criar_pedido(uuid, text, text, text, text, text, boolean, jsonb) from public;
grant execute on function public.criar_pedido(uuid, text, text, text, text, text, boolean, jsonb)
  to anon, authenticated;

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
insert into public.produtos (id, nome, preco, restrito, variacoes) values
  ('canivete-tatico',   'Canivete Tático',                 69.99, true,  '{}'),
  ('faca-xingu',        'Faca Xingu',                      65.90, true,  '{}'),
  ('mochila-tatica',    'Mochila Tática',                 210.00, false, '{}'),
  ('pulseira-paracord', 'Pulseira Paracord',               35.00, false, '{}'),
  ('oculos-tatico',     'Óculos Tático',                   55.90, false, '{}'),
  ('bone-tatico',       'Boné Tático',                     45.00, false, '{Camuflado,Caqui,Preto}'),
  ('kit-aph',           'Kit de APH Tático e Torniquete', 199.90, false, '{}'),
  ('push-dagger',       'Push Dagger',                     35.00, true,  '{}')
on conflict (id) do nothing;

-- ÚLTIMO PASSO, separado: depois de criar seu usuário em Authentication > Users,
-- rode a linha abaixo trocando o e-mail:
--
--   insert into public.administradores select id from auth.users where email = 'SEU-EMAIL';
