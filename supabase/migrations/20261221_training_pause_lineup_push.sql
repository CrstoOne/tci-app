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
