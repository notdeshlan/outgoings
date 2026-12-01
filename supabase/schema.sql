-- Outgoings: run once in Supabase > SQL Editor > New query.
-- Every table is locked to the signed-in user by row level security,
-- so the public anon key in config.js can't read anyone else's rows.

create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  title       text not null check (char_length(title) between 1 and 120),
  amount      numeric(12, 2) not null check (amount > 0),
  date        date not null,
  category    text not null default 'Other',
  note        text not null default '',
  source      text not null default '' check (source in ('', 'statement', 'subscription')),
  created_at  timestamptz not null default now()
);
create index if not exists expenses_user_date on public.expenses (user_id, date desc);

create table if not exists public.subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  name         text not null check (char_length(name) between 1 and 120),
  amount       numeric(12, 2) not null check (amount > 0),
  cycle        text not null default 'monthly' check (cycle in ('weekly', 'monthly', 'quarterly', 'yearly')),
  next_due     date not null,
  billing_day  smallint not null check (billing_day between 1 and 31),
  category     text not null default 'Other',
  note         text not null default '',
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
create index if not exists subscriptions_user on public.subscriptions (user_id);

create table if not exists public.settings (
  user_id   uuid primary key default auth.uid() references auth.users on delete cascade,
  currency  text not null default 'ZAR' check (currency ~ '^[A-Z]{3}$')
);

alter table public.expenses      enable row level security;
alter table public.subscriptions enable row level security;
alter table public.settings      enable row level security;

drop policy if exists "own expenses" on public.expenses;
create policy "own expenses" on public.expenses
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own subscriptions" on public.subscriptions;
create policy "own subscriptions" on public.subscriptions
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own settings" on public.settings;
create policy "own settings" on public.settings
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
