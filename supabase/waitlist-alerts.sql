-- Outgoings: email yourself whenever someone joins the waitlist.
-- Runs entirely inside Supabase (a database trigger calls Resend's email API through pg_net),
-- so there's no Edge Function to deploy and no server to run.
--
-- Before running this file:
--   1. Create a free account at https://resend.com, signing up with the email address you want alerts sent to.
--      Until you verify a domain, Resend only delivers to that address, which is all we need here.
--   2. In Resend, go to API Keys > Create API key (permission: Sending access) and copy it.
--   3. In Supabase SQL Editor, run these two lines yourself with your own values.
--      Keep them out of this file: the key is a secret and this file lives in a public repo.
--        select vault.create_secret('re_your_key_here', 'resend_api_key');
--        select vault.create_secret('you@example.com', 'waitlist_alert_to');
-- Then run everything below once.

create extension if not exists pg_net with schema extensions;

create or replace function public.waitlist_alert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  api_key   text;
  send_to   text;
  total     int;
  last_hour int;
begin
  select decrypted_secret into api_key from vault.decrypted_secrets where name = 'resend_api_key' limit 1;
  select decrypted_secret into send_to from vault.decrypted_secrets where name = 'waitlist_alert_to' limit 1;
  if api_key is null or send_to is null then
    return new;
  end if;

  select count(*) into total from public.waitlist;
  select count(*) into last_hour from public.waitlist where created_at > now() - interval '1 hour';
  -- A burst of sign-ups (or a bot that gets past the form) shouldn't flood your inbox or use up
  -- Resend's free allowance (100 emails a day). Past 20 in an hour, rows are still saved, just not emailed.
  if last_hour > 20 then
    return new;
  end if;

  -- pg_net sends the request in the background, so the sign-up never waits on Resend
  perform net.http_post(
    url     := 'https://api.resend.com/emails',
    headers := jsonb_build_object('Authorization', 'Bearer ' || api_key, 'Content-Type', 'application/json'),
    body    := jsonb_build_object(
      'from',    'Outgoings waitlist <onboarding@resend.dev>',
      'to',      jsonb_build_array(send_to),
      'subject', 'Waitlist sign-up #' || total || ': ' || coalesce(nullif(new.would_pay, ''), 'no price picked'),
      'text',    concat_ws(E'\n',
                   'Email: '         || new.email,
                   'Bank: '          || coalesce(nullif(new.bank, ''), '-'),
                   'Debit orders: '  || coalesce(nullif(new.debit_orders, ''), '-'),
                   'Would pay: '     || coalesce(nullif(new.would_pay, ''), '-'),
                   'Came from: '     || coalesce(nullif(new.source, ''), 'direct'),
                   'Annoyed by: '    || coalesce(nullif(new.pain, ''), '-'),
                   '',
                   'Total sign-ups so far: ' || total,
                   'See them all in Supabase > Table Editor > waitlist.')
    )
  );
  return new;
exception when others then
  -- An alert problem (wrong key, Resend down, pg_net off) must never stop someone joining
  return new;
end;
$$;

revoke all on function public.waitlist_alert() from public, anon, authenticated;

drop trigger if exists waitlist_alert on public.waitlist;
create trigger waitlist_alert
  after insert on public.waitlist
  for each row execute function public.waitlist_alert();

-- Test it: add a row from the SQL Editor, check your inbox, then remove the row.
--   insert into public.waitlist (email, would_pay, source, consent) values ('alert-test@example.com', 'R39', 'test', true);
--   delete from public.waitlist where email = 'alert-test@example.com';
--
-- No email? See what Resend answered (status_code 200 means it was accepted):
--   select status_code, content, created from net._http_response order by created desc limit 5;
--
-- Change the key or address later:
--   select vault.update_secret((select id from vault.secrets where name = 'resend_api_key'), 're_new_key');
--   select vault.update_secret((select id from vault.secrets where name = 'waitlist_alert_to'), 'new@example.com');
--
-- Turn alerts off:
--   drop trigger if exists waitlist_alert on public.waitlist;
