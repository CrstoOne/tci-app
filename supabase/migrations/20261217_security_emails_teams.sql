-- Sicherheits-Maßnahmen 17.12.2026
-- 1) E-Mail-Adressen sehen nur der Admin und der Nutzer selbst (eigene Tabelle profile_emails).
-- 2) Chat und Umfragen sind nach Mannschaft getrennt (Herren 30 / Herren 40 / Alle).

-- 1) E-Mails auslagern -------------------------------------------------------
create table if not exists public.profile_emails (
  id uuid primary key references public.profiles(id) on delete cascade,
  email text
);
alter table public.profile_emails enable row level security;
revoke all on public.profile_emails from anon;
drop policy if exists "E-Mail: selbst oder Admin" on public.profile_emails;
create policy "E-Mail: selbst oder Admin" on public.profile_emails
  for select to authenticated using (id = (select auth.uid()) or public.is_admin());

insert into public.profile_emails (id, email)
  select id, email from public.profiles where email is not null
  on conflict (id) do update set email = excluded.email;

-- Spalte profiles.email bleibt aus Kompatibilität bestehen, ist aber immer leer.
create or replace function public.profiles_strip_email() returns trigger
language plpgsql set search_path = public as $$
begin
  new.email := null;
  return new;
end $$;
drop trigger if exists profiles_strip_email on public.profiles;
create trigger profiles_strip_email before insert or update on public.profiles
  for each row execute function public.profiles_strip_email();
update public.profiles set email = null where email is not null;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare first boolean := not exists (select 1 from public.profiles);
begin
  insert into public.profiles (id, name, role, approved, can_announce, can_lineup, can_roster, can_polls)
  values (new.id, coalesce(new.raw_user_meta_data->>'name', split_part(new.email,'@',1)),
          case when first then 'admin' else 'player' end, first, first, first, first, first);
  insert into public.profile_emails (id, email) values (new.id, new.email)
    on conflict (id) do update set email = excluded.email;
  return new;
end $$;

-- 2) Mannschafts-Trennung ----------------------------------------------------
-- Darf der aktuelle Nutzer den Kanal t sehen? "alle" = jedes Mitglied, sonst nur
-- Mitglieder dieser Mannschaft. Der Admin sieht alles.
create or replace function public.in_team(t text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select approved and (role = 'admin' or t = 'alle' or t = any(teams))
    from public.profiles where id = auth.uid()), false) $$;
revoke execute on function public.in_team(text) from public, anon;
grant execute on function public.in_team(text) to authenticated;

drop policy if exists "Chat lesen" on public.messages;
create policy "Chat lesen" on public.messages for select using (public.in_team(team));
drop policy if exists "Chat schreiben" on public.messages;
create policy "Chat schreiben" on public.messages for insert with check (
  profile_id = (select auth.uid()) and public.in_team(team)
  and ((not announcement) or public.has_right('announce')));

drop policy if exists "Umfragen lesen" on public.polls;
create policy "Umfragen lesen" on public.polls for select using (public.in_team(team));
drop policy if exists "Umfragen erstellen" on public.polls;
create policy "Umfragen erstellen" on public.polls for insert with check (public.has_right('polls') and public.in_team(team));
drop policy if exists "Umfragen löschen" on public.polls;
create policy "Umfragen löschen" on public.polls for delete using (public.has_right('polls') and public.in_team(team));

drop policy if exists "Stimmen lesen" on public.poll_votes;
create policy "Stimmen lesen" on public.poll_votes for select using (
  exists (select 1 from public.polls p where p.id = poll_id and public.in_team(p.team)));
drop policy if exists "Selbst abstimmen" on public.poll_votes;
create policy "Selbst abstimmen" on public.poll_votes for all
  using (profile_id = (select auth.uid()) and public.is_member())
  with check (profile_id = (select auth.uid())
    and exists (select 1 from public.polls p where p.id = poll_id and public.in_team(p.team)));
