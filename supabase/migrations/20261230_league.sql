-- Tabelle und Spielplan aus nuLiga: Abruf durch die Edge Function sync-league statt durch GitHub (dort 403).
-- Eine Zeile mit denselben öffentlichen Daten wie bisher app/data.json, ohne Spielernamen.
create table public.league (
  id int primary key default 1 check (id = 1),
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.league enable row level security;
create policy "Tabelle und Spielplan lesen" on public.league for select using (true);
revoke all on public.league from public, anon, authenticated;
grant select on public.league to anon, authenticated;
grant all on public.league to service_role;

create function public.sync_league() returns void
language plpgsql security definer set search_path = public as $$
declare k text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret');
begin
  perform net.http_post(url := 'https://syrvjqcovapokaslhubo.supabase.co/functions/v1/sync-league',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret',k),
    body := '{}'::jsonb, timeout_milliseconds := 90000);
end $$;
revoke all on function public.sync_league() from public, anon, authenticated;
grant execute on function public.sync_league() to service_role;

-- UTC: 5:10, 11:10 und 17:10 Uhr im Winter, eine Stunde später im Sommer
select cron.schedule('sync-league', '10 4,10,16 * * *', $$select public.sync_league()$$);
