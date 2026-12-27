-- TCI Mannschafts-App: Datenbank für Supabase (kostenloser Plan reicht).
-- Wurde am 16.12.2026 als Migration eingespielt (Supabase-Projekt syrvjqcovapokaslhubo).

create extension if not exists pg_cron;
-- pg_net wird unten im Schema "extensions" angelegt

-- ---------- Nutzer & Rechte ----------
-- Rollen: admin (du), captain, player. Zusätzlich einzelne Rechte, die der Admin vergeben kann.
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  email text,
  name text not null default '',
  role text not null default 'player' check (role in ('admin','captain','player')),
  teams text[] not null default '{}',          -- z. B. {h30,h40}
  can_announce boolean not null default false,   -- Ankündigungen im Chat
  can_lineup boolean not null default false,     -- Aufstellung für Spieltag festlegen
  can_roster boolean not null default false,     -- Kader-Haken setzen
  can_polls boolean not null default false,      -- Umfragen erstellen
  approved boolean not null default false,       -- Admin schaltet neue Nutzer frei
  created_at timestamptz not null default now()
);

-- Neuer Login -> Profil anlegen. Die allererste Person wird automatisch Admin.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role, approved, can_announce, can_lineup, can_roster, can_polls)
  select new.id, new.email, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)),
         case when not exists (select 1 from public.profiles) then 'admin' else 'player' end,
         not exists (select 1 from public.profiles),
         not exists (select 1 from public.profiles), not exists (select 1 from public.profiles),
         not exists (select 1 from public.profiles), not exists (select 1 from public.profiles);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.me() returns public.profiles
language sql stable security definer set search_path = public as
$$ select * from public.profiles where id = auth.uid() $$;

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select role = 'admin' from public.profiles where id = auth.uid()), false) $$;
create or replace function public.is_member() returns boolean language sql stable security definer set search_path = public as
$$ select coalesce((select approved from public.profiles where id = auth.uid()), false) $$;
create or replace function public.has_right(r text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select approved and (role = 'admin' or case r
      when 'announce' then can_announce or role = 'captain'
      when 'lineup' then can_lineup or role = 'captain'
      when 'roster' then can_roster or role = 'captain'
      when 'polls' then can_polls or role = 'captain' else false end)
    from public.profiles where id = auth.uid()), false) $$;

-- ---------- Kader (aus nuLiga-Meldeliste) ----------
create table public.roster (
  id bigint generated always as identity primary key,
  team text not null,                 -- h30 / h40
  season text not null,               -- z. B. "Sommer 2027"
  nuliga_id text not null,
  name text not null,                 -- "Nachname, Vorname"
  birth_year int,
  lk text,
  rank int,
  is_captain_nuliga boolean not null default false,
  in_squad boolean not null default false,   -- Haken: gehört zum aktuellen Kader
  profile_id uuid references public.profiles on delete set null,
  updated_at timestamptz not null default now(),
  unique (team, season, nuliga_id)
);

-- ---------- Aufstellung je Spieltag ----------
create table public.lineups (
  id bigint generated always as identity primary key,
  team text not null,
  match_date date not null,
  opponent text not null default '',
  home boolean not null default true,
  players bigint[] not null default '{}',     -- roster.id in Reihenfolge
  note text not null default '',
  published boolean not null default false,
  updated_by uuid references public.profiles,
  updated_at timestamptz not null default now(),
  unique (team, match_date)
);

-- ---------- Umfragen (z. B. Training Freitag) ----------
create table public.polls (
  id bigint generated always as identity primary key,
  team text not null,
  question text not null,
  event_at timestamptz,
  options text[] not null default '{Ja,Nein,Vielleicht}',
  created_by uuid references public.profiles,
  auto boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.poll_votes (
  poll_id bigint references public.polls on delete cascade,
  profile_id uuid references public.profiles on delete cascade,
  answer text not null,
  updated_at timestamptz not null default now(),
  primary key (poll_id, profile_id)
);

-- ---------- Chat ----------
create table public.messages (
  id bigint generated always as identity primary key,
  team text not null,                 -- h30 / h40 / alle
  profile_id uuid references public.profiles on delete set null,
  body text not null check (length(body) between 1 and 2000),
  announcement boolean not null default false,
  created_at timestamptz not null default now()
);

-- ---------- Push-Abos ----------
create table public.push_subscriptions (
  endpoint text primary key,
  profile_id uuid references public.profiles on delete cascade,
  subscription jsonb not null,
  created_at timestamptz not null default now()
);

-- ---------- Zugriffsregeln (Row Level Security) ----------
alter table public.profiles enable row level security;
alter table public.roster enable row level security;
alter table public.lineups enable row level security;
alter table public.polls enable row level security;
alter table public.poll_votes enable row level security;
alter table public.messages enable row level security;
alter table public.push_subscriptions enable row level security;

create policy "Mitglieder sehen Profile" on public.profiles for select using (public.is_member() or id = auth.uid());
create policy "Eigenes Profil ändern" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());
-- Nur der Admin darf Rollen, Teams, Freischaltung und Rechte ändern
create or replace function public.protect_rights() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null and (
     new.role is distinct from old.role or new.approved is distinct from old.approved or new.teams is distinct from old.teams
     or new.can_announce is distinct from old.can_announce or new.can_lineup is distinct from old.can_lineup
     or new.can_roster is distinct from old.can_roster or new.can_polls is distinct from old.can_polls) then
    raise exception 'Nur der Admin darf Rechte ändern';
  end if;
  return new;
end $$;
create trigger profiles_protect before update on public.profiles for each row execute function public.protect_rights();
create policy "Admin verwaltet Profile" on public.profiles for all using (public.is_admin()) with check (public.is_admin());

create policy "Kader lesen" on public.roster for select using (public.is_member());
create policy "Kader-Haken setzen" on public.roster for update using (public.has_right('roster')) with check (public.has_right('roster'));

create policy "Aufstellung lesen" on public.lineups for select using (public.is_member() and (published or public.has_right('lineup')));
create policy "Aufstellung bearbeiten" on public.lineups for all using (public.has_right('lineup')) with check (public.has_right('lineup'));

create policy "Umfragen lesen" on public.polls for select using (public.is_member());
create policy "Umfragen erstellen" on public.polls for insert with check (public.has_right('polls'));
create policy "Umfragen löschen" on public.polls for delete using (public.is_admin() or (public.is_member() and created_by = auth.uid() and public.in_team(team)));
create policy "Stimmen lesen" on public.poll_votes for select using (public.is_member());
create policy "Selbst abstimmen" on public.poll_votes for all using (profile_id = auth.uid() and public.is_member())
  with check (profile_id = auth.uid() and public.is_member());

-- Chat erst ab Beitritt (profiles.created_at) sichtbar; Admin sieht alles.
create or replace function public.chat_visible(t text, ts timestamptz)
returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select approved and (role = 'admin' or ((t = 'alle' or t = any(teams)) and ts >= created_at))
    from public.profiles where id = auth.uid()), false) $$;
revoke execute on function public.chat_visible(text, timestamptz) from public, anon;
grant execute on function public.chat_visible(text, timestamptz) to authenticated;
create policy "Chat lesen" on public.messages for select to authenticated using (public.chat_visible(team, created_at));
create policy "Chat schreiben" on public.messages for insert with check (
  profile_id = auth.uid() and public.is_member() and (not announcement or public.has_right('announce')));
create policy "Eigene Nachricht löschen" on public.messages for delete using (profile_id = auth.uid() or public.is_admin());

create policy "Eigenes Push-Abo" on public.push_subscriptions for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- Live-Updates für Chat und Umfragen
alter publication supabase_realtime add table public.messages, public.poll_votes, public.polls;

-- Emoji-Reaktionen (siehe migrations/20261219_message_reactions.sql)
create table public.message_reactions (
  message_id bigint not null references public.messages on delete cascade,
  profile_id uuid not null references public.profiles on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🙏', '🎾')),
  created_at timestamptz not null default now(),
  primary key (message_id, profile_id)
);
alter table public.message_reactions enable row level security;
create policy "Reaktionen lesen" on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id));
create policy "Selbst reagieren" on public.message_reactions for insert to authenticated
  with check (profile_id = auth.uid() and public.is_member() and exists (select 1 from public.messages m where m.id = message_id));
create policy "Eigene Reaktion ändern" on public.message_reactions for update to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid() and public.is_member() and exists (select 1 from public.messages m where m.id = message_id));
create policy "Eigene Reaktion entfernen" on public.message_reactions for delete to authenticated
  using (profile_id = auth.uid());
revoke all on public.message_reactions from anon;
alter publication supabase_realtime add table public.message_reactions;

-- ---------- Push bei neuen Ankündigungen, Umfragen und Aufstellungen ----------
-- Ruft die Edge Function "send-push" auf. Abgesichert über ein Zufalls-Geheimnis,
-- das nur in der Datenbank (Vault) liegt und hier automatisch erzeugt wird.
create table public.settings (key text primary key, value text not null);
alter table public.settings enable row level security;  -- nur Server-Zugriff
insert into public.settings values ('push_function_url', 'https://syrvjqcovapokaslhubo.supabase.co/functions/v1/send-push')
  on conflict (key) do update set value = excluded.value;
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_secret', 'Absicherung DB -> send-push')
  where not exists (select 1 from vault.secrets where name = 'push_secret');

-- Die Edge Function prüft damit, ob ein Aufruf wirklich aus der Datenbank kommt.
create or replace function public.check_push_secret(s text) returns boolean
language sql security definer set search_path = public as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'push_secret' and decrypted_secret = s);
$$;
revoke all on function public.check_push_secret(text) from public, anon, authenticated;
grant execute on function public.check_push_secret(text) to service_role;

create or replace function public.notify(p_team text, p_title text, p_body text, p_url text default './', p_exclude uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare fn_url text := (select value from settings where key = 'push_function_url');
        fn_key text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret');
begin
  if fn_url is null or fn_key is null then return; end if;
  perform net.http_post(url := fn_url,
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret',fn_key),
    body := jsonb_build_object('team',p_team,'title',p_title,'body',p_body,'url',p_url,'exclude',p_exclude));
end $$;
revoke all on function public.notify(text,text,text,text,uuid) from public, anon, authenticated;

-- Jede Chat-Nachricht schickt eine Benachrichtigung (nicht an den Absender)
create or replace function public.on_message() returns trigger language plpgsql security definer set search_path = public as $$
declare who text := coalesce((select name from profiles where id = new.profile_id), 'TCI');
        chan text := case new.team when 'h30' then 'Herren 30' when 'h40' then 'Herren 40' else 'Alle' end;
begin
  if new.announcement then
    perform notify(new.team, 'Ankündigung von ' || who, left(new.body, 140), './#chat', new.profile_id);
  else
    perform notify(new.team, who || ' · ' || chan, left(new.body, 140), './#chat', new.profile_id);
  end if;
  return new;
end $$;
create trigger messages_push after insert on public.messages for each row execute function public.on_message();

create or replace function public.on_poll() returns trigger language plpgsql security definer set search_path = public as $$
begin perform notify(new.team, 'Neue Umfrage', new.question, './#chat', new.created_by); return new; end $$;
create trigger polls_push after insert on public.polls for each row execute function public.on_poll();

create or replace function public.on_lineup() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.published and (tg_op = 'INSERT' or not old.published) then
    perform notify(new.team, 'Aufstellung steht', 'Spieltag '||to_char(new.match_date,'DD.MM.')||' gegen '||new.opponent, './#team');
  end if;
  return new;
end $$;
create trigger lineups_push after insert or update on public.lineups for each row execute function public.on_lineup();

-- ---------- Jeden Donnerstag: Trainings-Umfrage für Freitag ----------
create or replace function public.weekly_training_poll() returns void language plpgsql security definer set search_path = public as $$
begin
  -- Eine gemeinsame Umfrage für Herren 30 und Herren 40
  insert into polls (team, question, event_at, auto)
  values ('alle', 'Training morgen (Freitag) – bist du dabei?',
          (date_trunc('day', now() at time zone 'Europe/Berlin') + interval '1 day 18 hours') at time zone 'Europe/Berlin', true);
end $$;
-- Donnerstag 10:00 Uhr deutscher Zeit (pg_cron rechnet in UTC: 9 Uhr Winter / 8 Uhr Sommer -> wir nehmen 9 UTC)
select cron.schedule('training-poll', '0 9 * * 4', $$select public.weekly_training_poll()$$);

-- Interne Funktionen nicht über die öffentliche API aufrufbar machen
revoke all on function public.weekly_training_poll() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.on_lineup() from public, anon, authenticated;
revoke all on function public.on_message() from public, anon, authenticated;
revoke all on function public.on_poll() from public, anon, authenticated;
revoke all on function public.protect_rights() from public, anon, authenticated;
revoke all on function public.has_right(text) from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_member() from public, anon;
revoke all on function public.me() from public, anon;
grant execute on function public.has_right(text), public.is_admin(), public.is_member(), public.me() to authenticated;
-- pg_net gehört in das Schema "extensions"
drop extension if exists pg_net;
create extension pg_net schema extensions;
-- Push-Schlüssel (VAPID) automatisch im Vault statt von Hand
create or replace function public.store_vapid_keys(pub text, priv text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from vault.secrets where name = 'vapid_private_key') then return; end if;
  perform vault.create_secret(priv, 'vapid_private_key', 'Web-Push privater Schlüssel');
  insert into settings values ('vapid_public_key', pub) on conflict (key) do update set value = excluded.value;
end $$;
create or replace function public.get_vapid_keys() returns json
language sql security definer set search_path = public as $$
  select json_build_object(
    'public_key', (select value from settings where key = 'vapid_public_key'),
    'private_key', (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private_key'));
$$;
revoke all on function public.store_vapid_keys(text, text) from public, anon, authenticated;
revoke all on function public.get_vapid_keys() from public, anon, authenticated;
grant execute on function public.store_vapid_keys(text, text), public.get_vapid_keys() to service_role;

-- Öffentlicher Push-Schlüssel für die App (nur angemeldete Nutzer)
create or replace function public.vapid_public_key() returns text
language sql stable security definer set search_path = public as $$
  select value from settings where key = 'vapid_public_key';
$$;
revoke all on function public.vapid_public_key() from public, anon;
grant execute on function public.vapid_public_key() to authenticated;

-- Kader täglich um 7:30 Uhr (6:30 UTC) von nuLiga holen
create or replace function public.sync_roster() returns void
language plpgsql security definer set search_path = public as $$
declare k text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret');
begin
  perform net.http_post(url := 'https://syrvjqcovapokaslhubo.supabase.co/functions/v1/sync-roster',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret',k),
    body := '{}'::jsonb, timeout_milliseconds := 30000);
end $$;
revoke all on function public.sync_roster() from public, anon, authenticated;
select cron.schedule('sync-roster', '30 6 * * *', $$select public.sync_roster()$$);

-- ---------- Spielberichte (Einzel/Doppel mit Spielern), nur für Mitglieder ----------
create table public.match_reports (
  meeting_id text primary key,
  team text not null,
  home text not null,
  guest text not null,
  date text,
  result text,
  source_url text,
  report jsonb not null,
  fetched_at timestamptz not null default now()
);
alter table public.match_reports enable row level security;
create policy "Spielberichte lesen" on public.match_reports for select using (public.is_member());

create or replace function public.sync_reports() returns void
language plpgsql security definer set search_path = public as $$
declare k text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret');
begin
  perform net.http_post(url := 'https://syrvjqcovapokaslhubo.supabase.co/functions/v1/sync-reports',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret',k),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function public.sync_reports() from public, anon, authenticated;
-- 3x täglich kurz nach dem Tabellen-Abruf (8/12/18 Uhr)
select cron.schedule('sync-reports', '20 7,11,17 * * *', $$select public.sync_reports()$$);

-- ---------- Neue Anmeldung -> Push an alle Admins (17.12.2026) ----------
create or replace function public.on_new_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not new.approved then
    perform notify('admins', 'Neue Anmeldung', coalesce(new.name, 'Jemand') || ' möchte in die App. Tippe hier zum Freischalten.', './#admin', new.id);
  end if;
  return new;
end $$;
revoke all on function public.on_new_profile() from public, anon, authenticated;
drop trigger if exists profiles_new_push on public.profiles;
create trigger profiles_new_push after insert on public.profiles for each row execute function public.on_new_profile();

-- ---------- 21.12.2026: Feiertage, Pause-Schalter, Push bei geänderter Aufstellung ----------
-- (ersetzt weekly_training_poll und on_lineup von oben)
-- Trainings-Umfrage: Feiertage auslassen und per Schalter pausieren (nur Admin).
-- Außerdem: Push auch dann, wenn eine schon veröffentlichte Aufstellung geändert wird.

-- Gesetzliche Feiertage in Baden-Württemberg, dazu Heiligabend und Silvester
create or replace function public.is_holiday(d date) returns boolean
language plpgsql immutable set search_path = public as $$
declare y int := extract(year from d); a int; b int; c int; h int; l int; m int; easter date;
begin
  if to_char(d, 'MMDD') in ('0101','0106','0501','1003','1101','1224','1225','1226','1231') then return true; end if;
  a := y % 19; b := y / 100; c := y % 100;
  h := (19 * a + b - b / 4 - (b - (b + 8) / 25 + 1) / 3 + 15) % 30;
  l := (32 + 2 * (b % 4) + 2 * (c / 4) - h - c % 4) % 7;
  m := (a + 11 * h + 22 * l) / 451;
  easter := make_date(y, (h + l - 7 * m + 114) / 31, (h + l - 7 * m + 114) % 31 + 1);
  return d in (easter - 2, easter + 1, easter + 39, easter + 50, easter + 60);
end $$;
revoke all on function public.is_holiday(date) from public, anon, authenticated;

insert into public.settings values ('training_poll', 'on') on conflict (key) do nothing;

create or replace function public.weekly_training_poll() returns void
language plpgsql security definer set search_path = public as $$
declare training date := (now() at time zone 'Europe/Berlin')::date + 1;
begin
  if coalesce((select value from settings where key = 'training_poll'), 'on') = 'off' or is_holiday(training) then return; end if;
  -- Eine gemeinsame Umfrage für Herren 30 und Herren 40
  insert into polls (team, question, event_at, auto)
  values ('alle', 'Training morgen (Freitag) – bist du dabei?', (training + time '18:00') at time zone 'Europe/Berlin', true);
end $$;
revoke all on function public.weekly_training_poll() from public, anon, authenticated;

-- Stand für die Rechte-Seite: an/aus und der nächste Trainings-Freitag mit Umfrage
create or replace function public.training_poll_status() returns json
language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'UTC')::date; skipped date[] := '{}';
begin
  if not is_admin() then raise exception 'Nur für Admins'; end if;
  d := d + ((4 - extract(dow from d)::int + 7) % 7);              -- nächster Donnerstag
  if (d + time '09:00') at time zone 'UTC' <= now() then d := d + 7; end if;
  while is_holiday(d + 1) loop skipped := skipped || (d + 1); d := d + 7; end loop;
  return json_build_object('active', coalesce((select value from settings where key = 'training_poll'), 'on') <> 'off',
    'next_training', d + 1, 'skipped', skipped);
end $$;
create or replace function public.set_training_poll(active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Nur für Admins'; end if;
  insert into settings values ('training_poll', case when active then 'on' else 'off' end)
    on conflict (key) do update set value = excluded.value;
end $$;
revoke all on function public.training_poll_status() from public, anon;
revoke all on function public.set_training_poll(boolean) from public, anon;
grant execute on function public.training_poll_status(), public.set_training_poll(boolean) to authenticated;

create or replace function public.on_lineup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.published and (tg_op = 'INSERT' or not old.published) then
    perform notify(new.team, 'Aufstellung steht', 'Spieltag '||to_char(new.match_date,'DD.MM.')||' gegen '||new.opponent, './#team');
  elsif new.published and (new.players is distinct from old.players or new.note is distinct from old.note) then
    perform notify(new.team, 'Aufstellung geändert', 'Spieltag '||to_char(new.match_date,'DD.MM.')||' gegen '||new.opponent, './#team');
  end if;
  return new;
end $$;
revoke all on function public.on_lineup() from public, anon, authenticated;

-- ---------- 27.12.2026: Härtung (siehe migrations/20261227_haertung.sql, ersetzt Teile von oben) ----------
-- Härtung 27.12.2026: Jede Person darf nur die Spalten schreiben, die die App auch wirklich setzt.
-- Bisher galt: Zeile erlaubt = alle Spalten erlaubt.

-- 1) Profile: Beitrittsdatum war selbst änderbar. Damit ließ sich der Chat von vor dem Beitritt lesen.
revoke insert, update on public.profiles from anon, authenticated;
grant update (name, role, teams, approved, can_announce, can_lineup, can_roster, can_polls) on public.profiles to authenticated;
alter table public.profiles add constraint profiles_name_len check (length(name) <= 80);

-- Name aus der Registrierung: leer oder überlang abfangen
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare first boolean := not exists (select 1 from public.profiles);
begin
  insert into public.profiles (id, name, role, approved, can_announce, can_lineup, can_roster, can_polls)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email,'@',1), ''), 60),
          case when first then 'admin' else 'player' end, first, first, first, first, first);
  insert into public.profile_emails (id, email) values (new.id, new.email)
    on conflict (id) do update set email = excluded.email;
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- 2) Chat: Uhrzeit setzt immer der Server (sonst ließen sich Nachrichten vor- oder zurückdatieren)
revoke insert, update on public.messages from anon, authenticated;
grant insert (team, profile_id, body, announcement) on public.messages to authenticated;

-- 3) Umfragen: nur im eigenen Namen, nicht als "automatisch"; Antworten nur aus den vorgegebenen
revoke insert, update on public.polls from anon, authenticated;
grant insert (team, question, event_at, created_by) on public.polls to authenticated;
alter table public.polls add constraint polls_question_len check (length(question) between 1 and 300);
alter policy "Umfragen erstellen" on public.polls
  with check (created_by = (select auth.uid()) and public.has_right('polls') and public.in_team(team));
alter policy "Selbst abstimmen" on public.poll_votes
  with check (profile_id = (select auth.uid())
    and exists (select 1 from public.polls p where p.id = poll_id and answer = any (p.options) and public.in_team(p.team)));

-- 4) Kader: nur Haken und Zuordnung, nicht Namen oder LK. Kader und Aufstellung nur für die eigene Mannschaft.
revoke insert, update, delete on public.roster from anon, authenticated;
grant update (in_squad, profile_id) on public.roster to authenticated;
alter policy "Kader-Haken setzen" on public.roster
  using (public.has_right('roster') and public.in_team(team)) with check (public.has_right('roster') and public.in_team(team));
alter policy "Aufstellung bearbeiten" on public.lineups
  using (public.has_right('lineup') and public.in_team(team)) with check (public.has_right('lineup') and public.in_team(team));
alter policy "Aufstellung lesen" on public.lineups
  using (public.is_member() and (published or (public.has_right('lineup') and public.in_team(team))));

-- 5) Push-Abos: nur verschlüsselte Adressen, und Adresse muss zum Abo passen
alter table public.push_subscriptions add constraint push_endpoint_ok
  check (endpoint like 'https://%' and length(endpoint) <= 2000 and subscription->>'endpoint' = endpoint);

-- 6) Tempo: auth.uid() einmal je Abfrage statt einmal je Zeile, Indizes für Verlauf und Versand
alter policy "Mitglieder sehen Profile" on public.profiles using (public.is_member() or id = (select auth.uid()));
alter policy "Eigenes Profil ändern" on public.profiles using (id = (select auth.uid())) with check (id = (select auth.uid()));
alter policy "Eigene Nachricht löschen" on public.messages using (profile_id = (select auth.uid()) or public.is_admin());
alter policy "Eigenes Push-Abo" on public.push_subscriptions using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));
create index if not exists messages_team_time on public.messages (team, created_at desc);
create index if not exists polls_team_time on public.polls (team, created_at desc);
create index if not exists push_subscriptions_profile on public.push_subscriptions (profile_id);

-- 7) Spielberichte: alle 2 Stunden nachsehen. Die Tabelle kommt oft verspätet, der Bericht fehlte dann bis zum nächsten Termin.
--    Ohne neues Ergebnis wird nuLiga dabei nicht angefragt.
select cron.schedule('sync-reports', '20 5-21/2 * * *', $$select public.sync_reports()$$);
