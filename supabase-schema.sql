-- MINTA initial database setup for a new/empty Supabase project.
-- Run once in Supabase SQL Editor. This creates the four cloud data tables,
-- owner-scoped RLS policies, grants, and the atomic Guest import RPC.

create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  type text not null check (type in ('cash','bank','ewallet','other')),
  balance numeric(18,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wallets_id_user_id_unique unique (id, user_id)
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  wallet_id uuid,
  type text not null check (type in ('income','expense')),
  amount numeric(18,2) not null check (amount > 0),
  category text not null,
  note text,
  transaction_date date not null,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transactions_wallet_owner_fk
    foreign key (wallet_id, user_id) references public.wallets(id, user_id)
);

create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null,
  month date not null,
  amount numeric(18,2) not null check (amount > 0),
  updated_at timestamptz not null default now(),
  constraint budgets_user_category_month_unique unique (user_id, category, month)
);

create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  target_amount numeric(18,2) not null check (target_amount > 0),
  saved_amount numeric(18,2) not null default 0 check (saved_amount >= 0),
  deadline date,
  updated_at timestamptz not null default now()
);

create index if not exists wallets_user_id_idx on public.wallets(user_id);
create index if not exists transactions_user_date_idx on public.transactions(user_id, transaction_date desc);
create index if not exists transactions_wallet_id_idx on public.transactions(wallet_id);
create index if not exists budgets_user_month_idx on public.budgets(user_id, month);
create index if not exists goals_user_id_idx on public.goals(user_id);

alter table public.wallets enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.goals enable row level security;

drop policy if exists "wallets own rows" on public.wallets;
create policy "wallets own rows" on public.wallets
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "transactions own rows" on public.transactions;
create policy "transactions own rows" on public.transactions
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "budgets own rows" on public.budgets;
create policy "budgets own rows" on public.budgets
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "goals own rows" on public.goals;
create policy "goals own rows" on public.goals
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.wallets, public.transactions, public.budgets, public.goals to authenticated;

create or replace function public.minta_import_guest_data(
  p_wallets jsonb default '[]'::jsonb,
  p_transactions jsonb default '[]'::jsonb,
  p_budgets jsonb default '[]'::jsonb,
  p_goals jsonb default '[]'::jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_count bigint;
begin
  if v_user is null then
    raise exception 'Authentication required';
  end if;
  if jsonb_typeof(coalesce(p_wallets, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_transactions, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_budgets, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_goals, '[]'::jsonb)) <> 'array' then
    raise exception 'Invalid import payload';
  end if;

  -- Serialize imports for this account so two simultaneous requests cannot
  -- both observe an empty account and import two different Guest workspaces.
  perform pg_advisory_xact_lock(hashtextextended(v_user::text, 0));

  select
    (select count(*) from public.wallets where user_id = v_user) +
    (select count(*) from public.transactions where user_id = v_user) +
    (select count(*) from public.budgets where user_id = v_user) +
    (select count(*) from public.goals where user_id = v_user)
  into v_count;

  if v_count > 0 then
    return jsonb_build_object('existing_account', true, 'migrated', false);
  end if;

  insert into public.wallets (id, user_id, name, type, balance, created_at, updated_at)
  select x.id, v_user, x.name, x.type, coalesce(x.balance, 0), coalesce(x.created_at, now()), coalesce(x.updated_at, now())
  from jsonb_to_recordset(coalesce(p_wallets, '[]'::jsonb))
    as x(id uuid, name text, type text, balance numeric, created_at timestamptz, updated_at timestamptz);

  insert into public.transactions (id, user_id, wallet_id, type, amount, category, note, transaction_date, deleted_at, created_at, updated_at)
  select x.id, v_user, x.wallet_id, x.type, x.amount, x.category, x.note, x.transaction_date, x.deleted_at,
         coalesce(x.created_at, now()), coalesce(x.updated_at, now())
  from jsonb_to_recordset(coalesce(p_transactions, '[]'::jsonb))
    as x(id uuid, wallet_id uuid, type text, amount numeric, category text, note text,
         transaction_date date, deleted_at timestamptz, created_at timestamptz, updated_at timestamptz);

  insert into public.budgets (id, user_id, category, month, amount, updated_at)
  select x.id, v_user, x.category, x.month, x.amount, coalesce(x.updated_at, now())
  from jsonb_to_recordset(coalesce(p_budgets, '[]'::jsonb))
    as x(id uuid, category text, month date, amount numeric, updated_at timestamptz);

  insert into public.goals (id, user_id, name, target_amount, saved_amount, deadline, updated_at)
  select x.id, v_user, x.name, x.target_amount, coalesce(x.saved_amount, 0), x.deadline, coalesce(x.updated_at, now())
  from jsonb_to_recordset(coalesce(p_goals, '[]'::jsonb))
    as x(id uuid, name text, target_amount numeric, saved_amount numeric, deadline date, updated_at timestamptz);

  return jsonb_build_object(
    'existing_account', false,
    'migrated', true,
    'counts', jsonb_build_object(
      'wallets', jsonb_array_length(coalesce(p_wallets, '[]'::jsonb)),
      'transactions', jsonb_array_length(coalesce(p_transactions, '[]'::jsonb)),
      'budgets', jsonb_array_length(coalesce(p_budgets, '[]'::jsonb)),
      'goals', jsonb_array_length(coalesce(p_goals, '[]'::jsonb))
    )
  );
end;
$$;

grant execute on function public.minta_import_guest_data(jsonb, jsonb, jsonb, jsonb) to authenticated;
