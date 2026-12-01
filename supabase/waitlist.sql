-- Outgoings waitlist: run once in Supabase > SQL Editor > New query.
-- Visitors to the landing page can add themselves (insert only).
-- Nobody can read, change or delete rows through the public key;
-- you read them in Table Editor > waitlist, or export as CSV from there.

create table if not exists public.waitlist (
  id           uuid primary key default gen_random_uuid(),
  email        text not null check (char_length(email) between 5 and 254 and email ~* '^[^\s@]+@[^\s@]+\.[a-z]{2,}$'),
  bank         text not null default '' check (char_length(bank) <= 40),
  debit_orders text not null default '' check (debit_orders in ('', '0-2', '3-5', '6-10', '10+', 'not-sure')),
  would_pay    text not null default '' check (would_pay in ('', 'R29', 'R39', 'R49', 'free-only')),
  pain         text not null default '' check (char_length(pain) <= 500),
  source       text not null default '' check (char_length(source) <= 60),
  consent      boolean not null check (consent),
  created_at   timestamptz not null default now()
);
-- One row per address, whatever the capitalisation
create unique index if not exists waitlist_email_unique on public.waitlist (lower(email));

alter table public.waitlist enable row level security;

revoke all on public.waitlist from anon, authenticated;
grant insert (email, bank, debit_orders, would_pay, pain, source, consent) on public.waitlist to anon;

drop policy if exists "anyone can join" on public.waitlist;
create policy "anyone can join" on public.waitlist
  for insert to anon with check (consent);

-- Quick read-out for phase 0 (run in the SQL Editor, not exposed to the public key):
-- select count(*) as signups,
--        count(*) filter (where would_pay in ('R29','R39','R49')) as would_pay,
--        count(*) filter (where would_pay = 'R39') as at_r39
-- from public.waitlist;
-- select source, count(*) from public.waitlist group by 1 order by 2 desc;
