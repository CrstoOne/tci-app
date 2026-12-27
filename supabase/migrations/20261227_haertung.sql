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
