-- MINTA incremental auth/offline migration. Run this for an existing project
-- after confirming public.wallets, transactions, budgets, and goals already exist.
alter table public.transactions add column if not exists deleted_at timestamptz;

-- Guest-to-Google import: existence check and inserts run atomically.
-- Run this SQL in Supabase SQL Editor before testing account upgrade.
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
  if v_user is null then raise exception 'Authentication required'; end if;

  select
    (select count(*) from public.wallets where user_id = v_user) +
    (select count(*) from public.transactions where user_id = v_user) +
    (select count(*) from public.budgets where user_id = v_user) +
    (select count(*) from public.goals where user_id = v_user)
  into v_count;

  if v_count > 0 then return jsonb_build_object('existing_account', true); end if;

  insert into public.wallets (id, user_id, name, type, balance, created_at, updated_at)
  select x.id, v_user, x.name, x.type, coalesce(x.balance, 0), coalesce(x.created_at, now()), coalesce(x.updated_at, now())
  from jsonb_to_recordset(coalesce(p_wallets, '[]'::jsonb)) as x(id uuid, name text, type text, balance numeric, created_at timestamptz, updated_at timestamptz);

  insert into public.transactions (id, user_id, wallet_id, type, amount, category, note, transaction_date, deleted_at, created_at, updated_at)
  select x.id, v_user, x.wallet_id, x.type, x.amount, x.category, x.note, x.transaction_date, x.deleted_at, coalesce(x.created_at, now()), coalesce(x.updated_at, now())
  from jsonb_to_recordset(coalesce(p_transactions, '[]'::jsonb)) as x(id uuid, wallet_id uuid, type text, amount numeric, category text, note text, transaction_date date, deleted_at timestamptz, created_at timestamptz, updated_at timestamptz);

  insert into public.budgets (id, user_id, category, month, amount, updated_at)
  select x.id, v_user, x.category, x.month, x.amount, coalesce(x.updated_at, now())
  from jsonb_to_recordset(coalesce(p_budgets, '[]'::jsonb)) as x(id uuid, category text, month date, amount numeric, updated_at timestamptz);

  insert into public.goals (id, user_id, name, target_amount, saved_amount, deadline, updated_at)
  select x.id, v_user, x.name, x.target_amount, coalesce(x.saved_amount, 0), x.deadline, coalesce(x.updated_at, now())
  from jsonb_to_recordset(coalesce(p_goals, '[]'::jsonb)) as x(id uuid, name text, target_amount numeric, saved_amount numeric, deadline date, updated_at timestamptz);

  return jsonb_build_object('existing_account', false, 'migrated', true);
end;
$$;

grant execute on function public.minta_import_guest_data(jsonb, jsonb, jsonb, jsonb) to authenticated;
