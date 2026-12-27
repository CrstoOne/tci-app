-- Lücken aus dem Audit 27.12.2026

-- N8: Admin-Rechte gelten erst nach der Freischaltung
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select coalesce((select role = 'admin' and approved from public.profiles where id = auth.uid()), false) $$;

-- N10: Namen ändert nur der Admin (Entscheidung Christian). Sonst könnte sich jemand wie ein anderer nennen.
create or replace function public.protect_rights() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and auth.uid() is not null and (
     new.name is distinct from old.name
     or new.role is distinct from old.role or new.approved is distinct from old.approved or new.teams is distinct from old.teams
     or new.can_announce is distinct from old.can_announce or new.can_lineup is distinct from old.can_lineup
     or new.can_roster is distinct from old.can_roster or new.can_polls is distinct from old.can_polls) then
    raise exception 'Nur der Admin darf Namen und Rechte ändern';
  end if;
  return new;
end $$;

-- N9: Aufstellung begrenzen; wer wann gespeichert hat, setzt der Server
alter table public.lineups add constraint lineups_limits
  check (length(note) <= 1000 and length(opponent) <= 200 and cardinality(players) <= 30);
create or replace function public.stamp_lineup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then new.updated_by := auth.uid(); new.updated_at := now(); end if;
  return new;
end $$;
revoke all on function public.stamp_lineup() from public, anon, authenticated;
create trigger lineups_stamp before insert or update on public.lineups for each row execute function public.stamp_lineup();

-- N9: Push nur an die Dienste von Apple, Google, Mozilla und Microsoft
alter table public.push_subscriptions drop constraint push_endpoint_ok;
alter table public.push_subscriptions add constraint push_endpoint_ok
  check (endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|android\.googleapis\.com|jmt17\.google\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'
    and length(endpoint) <= 2000 and subscription->>'endpoint' = endpoint);

-- N7: Der Hinweis "vorläufiges Passwort" verschwindet erst, wenn das Passwort wirklich geändert wurde.
-- admin-reset-password setzt den Hinweis erst nach dem neuen Passwort, die Reihenfolge passt also.
create or replace function public.on_password_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set must_change_pw = false where id = new.id and must_change_pw;
  return new;
end $$;
revoke all on function public.on_password_change() from public, anon, authenticated;
create trigger on_auth_password_changed after update of encrypted_password on auth.users
  for each row when (old.encrypted_password is distinct from new.encrypted_password)
  execute function public.on_password_change();
-- Ältere App-Versionen rufen die Funktion noch auf, sie tut nichts mehr
create or replace function public.password_changed() returns void
language plpgsql security definer set search_path = public as $$ begin end $$;

-- Aufräumen: interne Funktion nicht über die API aufrufbar
revoke all on function public.profiles_strip_email() from public, anon, authenticated;
