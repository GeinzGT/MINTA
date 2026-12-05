-- Run after supabase-schema.sql in Supabase SQL Editor.
-- These tables support period spending limits and the user's saved QRIS image.
create table if not exists public.spending_limits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mode text not null check (mode in ('weekly','monthly')),
  week_start smallint check (week_start between 0 and 6),
  month_start smallint check (month_start between 1 and 31),
  amount numeric(18,2) not null default 0 check (amount >= 0),
  rollover boolean not null default false,
  updated_at timestamptz not null default now(),
  unique(user_id)
);

create table if not exists public.user_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  asset_type text not null check (asset_type in ('patungan_qris')),
  storage_path text not null,
  updated_at timestamptz not null default now(),
  unique(user_id, asset_type)
);

alter table public.spending_limits enable row level security;
alter table public.user_assets enable row level security;

drop policy if exists "spending limits own rows" on public.spending_limits;
create policy "spending limits own rows" on public.spending_limits
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "user assets own rows" on public.user_assets;
create policy "user assets own rows" on public.user_assets
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Create a private Storage bucket named `minta-private` in Supabase Dashboard.
-- Suggested object path: <auth.uid()>/patungan/qris.png
-- Add Storage policies so authenticated users can only read/write objects in their own UID folder.
