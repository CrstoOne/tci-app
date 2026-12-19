-- Emoji-Reaktionen auf Chat-Nachrichten (lang drücken wie bei WhatsApp)
-- Eine Reaktion pro Person und Nachricht; erneut tippen auf dasselbe Emoji nimmt sie zurück.
create table if not exists public.message_reactions (
  message_id bigint not null references public.messages on delete cascade,
  profile_id uuid not null references public.profiles on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '😮', '😢', '🙏', '🎾')),
  created_at timestamptz not null default now(),
  primary key (message_id, profile_id)
);
alter table public.message_reactions enable row level security;

-- Sichtbar ist eine Reaktion nur, wenn man auch die Nachricht sehen darf (Unterabfrage greift über die Chat-Regeln).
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
