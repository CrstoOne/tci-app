-- Nach "Passwort zurücksetzen" durch den Admin muss der Spieler ein eigenes Passwort festlegen.
alter table public.profiles add column if not exists must_change_pw boolean not null default false;
create or replace function public.password_changed() returns void
language sql security definer set search_path = public as $$
  update public.profiles set must_change_pw = false where id = auth.uid() $$;
revoke execute on function public.password_changed() from public, anon;
grant execute on function public.password_changed() to authenticated;
