-- Umfragen löschen: nur der Admin oder wer die Umfrage selbst erstellt hat
drop policy if exists "Umfragen löschen" on public.polls;
create policy "Umfragen löschen" on public.polls for delete using (public.is_admin() or (public.is_member() and created_by = auth.uid() and public.in_team(team)));
