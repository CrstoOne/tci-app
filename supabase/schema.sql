-- TCI Mannschafts-App: vollständige Datenbank für Supabase, Stand 27.12.2026.
-- Einspielen in ein leeres Projekt (SQL-Editor), danach die Edge Functions aus supabase/functions ausliefern.
-- Enthält alle Änderungen aus supabase/migrations. Ausgeführt werden muss davon nichts mehr.
-- Enthält keine Nutzerdaten und keine Schlüssel. Für ein anderes Projekt die Adresse
-- "syrvjqcovapokaslhubo" ersetzen (settings unten, sync_roster, sync_reports, sync_league).
-- Bei Änderungen an der Datenbank: Migration ablegen und diese Datei mitziehen.

create extension if not exists pg_cron;
create extension if not exists pg_net schema extensions;
set check_function_bodies = false;

-- ---------- Tabellen, Funktionen, Zugriffsregeln ----------
CREATE FUNCTION public.chat_visible(t text, ts timestamp with time zone) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce((select approved and (role = 'admin' or ((t = 'alle' or t = any(teams)) and ts >= created_at))
    from public.profiles where id = auth.uid()), false) $$;

CREATE FUNCTION public.check_push_secret(s text) RETURNS boolean
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (select 1 from vault.decrypted_secrets where name = 'push_secret' and decrypted_secret = s);
$$;

CREATE FUNCTION public.get_vapid_keys() RETURNS json
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select json_build_object(
    'public_key', (select value from settings where key = 'vapid_public_key'),
    'private_key', (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private_key'));
$$;

CREATE FUNCTION public.handle_new_user() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare first boolean := not exists (select 1 from public.profiles);
begin
  insert into public.profiles (id, name, role, approved, can_announce, can_lineup, can_roster, can_polls)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email,'@',1), ''), 60),
          case when first then 'admin' else 'player' end, first, first, first, first, first);
  insert into public.profile_emails (id, email) values (new.id, new.email)
    on conflict (id) do update set email = excluded.email;
  return new;
end $$;

CREATE FUNCTION public.has_right(r text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce((select approved and (role = 'admin' or case r
      when 'announce' then can_announce or role = 'captain'
      when 'lineup' then can_lineup or role = 'captain'
      when 'roster' then can_roster or role = 'captain'
      when 'polls' then can_polls or role = 'captain' else false end)
    from public.profiles where id = auth.uid()), false) $$;

CREATE FUNCTION public.in_team(t text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select coalesce((select approved and (role = 'admin' or t = 'alle' or t = any(teams))
    from public.profiles where id = auth.uid()), false) $$;

CREATE FUNCTION public.is_admin() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$ select coalesce((select role = 'admin' and approved from public.profiles where id = auth.uid()), false) $$;

CREATE FUNCTION public.is_holiday(d date) RETURNS boolean
    LANGUAGE plpgsql IMMUTABLE
    SET search_path TO 'public'
    AS $$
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

CREATE FUNCTION public.is_member() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$ select coalesce((select approved from public.profiles where id = auth.uid()), false) $$;

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    email text,
    name text DEFAULT ''::text NOT NULL,
    role text DEFAULT 'player'::text NOT NULL,
    teams text[] DEFAULT '{}'::text[] NOT NULL,
    can_announce boolean DEFAULT false NOT NULL,
    can_lineup boolean DEFAULT false NOT NULL,
    can_roster boolean DEFAULT false NOT NULL,
    can_polls boolean DEFAULT false NOT NULL,
    approved boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    must_change_pw boolean DEFAULT false NOT NULL,
    CONSTRAINT profiles_name_len CHECK ((length(name) <= 80)),
    CONSTRAINT profiles_role_check CHECK ((role = ANY (ARRAY['admin'::text, 'captain'::text, 'player'::text])))
);

CREATE FUNCTION public.me() RETURNS public.profiles
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$ select * from public.profiles where id = auth.uid() $$;

CREATE FUNCTION public.notify(p_team text, p_title text, p_body text, p_url text DEFAULT './'::text, p_exclude uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare fn_url text := (select value from settings where key = 'push_function_url');
        fn_key text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret');
begin
  if fn_url is null or fn_key is null then return; end if;
  perform net.http_post(url := fn_url,
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret',fn_key),
    body := jsonb_build_object('team',p_team,'title',p_title,'body',p_body,'url',p_url,'exclude',p_exclude));
end $$;

CREATE FUNCTION public.on_lineup() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if new.published and (tg_op = 'INSERT' or not old.published) then
    perform notify(new.team, 'Aufstellung steht', 'Spieltag '||to_char(new.match_date,'DD.MM.')||' gegen '||new.opponent, './#team');
  elsif new.published and (new.players is distinct from old.players or new.note is distinct from old.note) then
    perform notify(new.team, 'Aufstellung geändert', 'Spieltag '||to_char(new.match_date,'DD.MM.')||' gegen '||new.opponent, './#team');
  end if;
  return new;
end $$;

CREATE FUNCTION public.on_message() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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

CREATE FUNCTION public.on_new_profile() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not new.approved then
    perform notify('admins', 'Neue Anmeldung', coalesce(new.name, 'Jemand') || ' möchte in die App. Tippe hier zum Freischalten.', './#admin', new.id);
  end if;
  return new;
end $$;

CREATE FUNCTION public.on_password_change() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  update public.profiles set must_change_pw = false where id = new.id and must_change_pw;
  return new;
end $$;

CREATE FUNCTION public.on_poll() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin perform notify(new.team, 'Neue Umfrage', new.question, './#chat', new.created_by); return new; end $$;

CREATE FUNCTION public.password_changed() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$ begin end $$;

CREATE FUNCTION public.profiles_strip_email() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  new.email := null;
  return new;
end $$;

CREATE FUNCTION public.protect_rights() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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

CREATE FUNCTION public.set_training_poll(active boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if not is_admin() then raise exception 'Nur für Admins'; end if;
  insert into settings values ('training_poll', case when active then 'on' else 'off' end)
    on conflict (key) do update set value = excluded.value;
end $$;

CREATE FUNCTION public.stamp_lineup() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if auth.uid() is not null then new.updated_by := auth.uid(); new.updated_at := now(); end if;
  return new;
end $$;

CREATE FUNCTION public.store_vapid_keys(pub text, priv text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if exists (select 1 from vault.secrets where name = 'vapid_private_key') then return; end if;
  perform vault.create_secret(priv, 'vapid_private_key', 'Web-Push privater Schlüssel');
  insert into settings values ('vapid_public_key', pub) on conflict (key) do update set value = excluded.value;
end $$;

CREATE FUNCTION public.sync_reports() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare k text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret');
begin
  perform net.http_post(url := 'https://syrvjqcovapokaslhubo.supabase.co/functions/v1/sync-reports',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret',k),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end $$;

CREATE FUNCTION public.sync_roster() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare k text := (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret');
begin
  perform net.http_post(url := 'https://syrvjqcovapokaslhubo.supabase.co/functions/v1/sync-roster',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret',k),
    body := '{}'::jsonb, timeout_milliseconds := 30000);
end $$;

CREATE FUNCTION public.training_poll_status() RETURNS json
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare d date := (now() at time zone 'UTC')::date; skipped date[] := '{}';
begin
  if not is_admin() then raise exception 'Nur für Admins'; end if;
  d := d + ((4 - extract(dow from d)::int + 7) % 7);              -- nächster Donnerstag
  if (d + time '09:00') at time zone 'UTC' <= now() then d := d + 7; end if;
  while is_holiday(d + 1) loop skipped := skipped || (d + 1); d := d + 7; end loop;
  return json_build_object('active', coalesce((select value from settings where key = 'training_poll'), 'on') <> 'off',
    'next_training', d + 1, 'skipped', skipped);
end $$;

CREATE FUNCTION public.vapid_public_key() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select value from settings where key = 'vapid_public_key';
$$;

CREATE FUNCTION public.weekly_training_poll() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare training date := (now() at time zone 'Europe/Berlin')::date + 1;
begin
  if coalesce((select value from settings where key = 'training_poll'), 'on') = 'off' or is_holiday(training) then return; end if;
  -- Eine gemeinsame Umfrage für Herren 30 und Herren 40
  insert into polls (team, question, event_at, auto)
  values ('alle', 'Training morgen (Freitag) – bist du dabei?', (training + time '18:00') at time zone 'Europe/Berlin', true);
end $$;

CREATE TABLE public.lineups (
    id bigint NOT NULL,
    team text NOT NULL,
    match_date date NOT NULL,
    opponent text DEFAULT ''::text NOT NULL,
    home boolean DEFAULT true NOT NULL,
    players bigint[] DEFAULT '{}'::bigint[] NOT NULL,
    note text DEFAULT ''::text NOT NULL,
    published boolean DEFAULT false NOT NULL,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT lineups_limits CHECK (((length(note) <= 1000) AND (length(opponent) <= 200) AND (cardinality(players) <= 30)))
);

ALTER TABLE public.lineups ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.lineups_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.match_reports (
    meeting_id text NOT NULL,
    team text NOT NULL,
    home text NOT NULL,
    guest text NOT NULL,
    date text,
    result text,
    source_url text,
    report jsonb NOT NULL,
    fetched_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.message_reactions (
    message_id bigint NOT NULL,
    profile_id uuid NOT NULL,
    emoji text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT message_reactions_emoji_check CHECK ((emoji = ANY (ARRAY['👍'::text, '❤️'::text, '😂'::text, '😮'::text, '😢'::text, '🙏'::text, '🎾'::text])))
);

CREATE TABLE public.messages (
    id bigint NOT NULL,
    team text NOT NULL,
    profile_id uuid,
    body text NOT NULL,
    announcement boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT messages_body_check CHECK (((length(body) >= 1) AND (length(body) <= 2000)))
);

ALTER TABLE public.messages ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.messages_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.poll_votes (
    poll_id bigint NOT NULL,
    profile_id uuid NOT NULL,
    answer text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.polls (
    id bigint NOT NULL,
    team text NOT NULL,
    question text NOT NULL,
    event_at timestamp with time zone,
    options text[] DEFAULT '{Ja,Nein,Vielleicht}'::text[] NOT NULL,
    created_by uuid,
    auto boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT polls_question_len CHECK (((length(question) >= 1) AND (length(question) <= 300)))
);

ALTER TABLE public.polls ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.polls_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.profile_emails (
    id uuid NOT NULL,
    email text
);

CREATE TABLE public.push_subscriptions (
    endpoint text NOT NULL,
    profile_id uuid,
    subscription jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT push_endpoint_ok CHECK (((endpoint ~ '^https://([a-z0-9-]+\.)*(push\.apple\.com|fcm\.googleapis\.com|android\.googleapis\.com|jmt17\.google\.com|push\.services\.mozilla\.com|notify\.windows\.com)/'::text) AND (length(endpoint) <= 2000) AND ((subscription ->> 'endpoint'::text) = endpoint)))
);

CREATE TABLE public.roster (
    id bigint NOT NULL,
    team text NOT NULL,
    season text NOT NULL,
    nuliga_id text NOT NULL,
    name text NOT NULL,
    birth_year integer,
    lk text,
    rank integer,
    is_captain_nuliga boolean DEFAULT false NOT NULL,
    in_squad boolean DEFAULT false NOT NULL,
    profile_id uuid,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE public.roster ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.roster_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE public.settings (
    key text NOT NULL,
    value text NOT NULL
);

ALTER TABLE ONLY public.lineups
    ADD CONSTRAINT lineups_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.lineups
    ADD CONSTRAINT lineups_team_match_date_key UNIQUE (team, match_date);

ALTER TABLE ONLY public.match_reports
    ADD CONSTRAINT match_reports_pkey PRIMARY KEY (meeting_id);

ALTER TABLE ONLY public.message_reactions
    ADD CONSTRAINT message_reactions_pkey PRIMARY KEY (message_id, profile_id);

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.poll_votes
    ADD CONSTRAINT poll_votes_pkey PRIMARY KEY (poll_id, profile_id);

ALTER TABLE ONLY public.polls
    ADD CONSTRAINT polls_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.profile_emails
    ADD CONSTRAINT profile_emails_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (endpoint);

ALTER TABLE ONLY public.roster
    ADD CONSTRAINT roster_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.roster
    ADD CONSTRAINT roster_team_season_nuliga_id_key UNIQUE (team, season, nuliga_id);

ALTER TABLE ONLY public.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (key);

CREATE INDEX messages_team_time ON public.messages USING btree (team, created_at DESC);

CREATE INDEX polls_team_time ON public.polls USING btree (team, created_at DESC);

CREATE INDEX push_subscriptions_profile ON public.push_subscriptions USING btree (profile_id);

CREATE TRIGGER lineups_push AFTER INSERT OR UPDATE ON public.lineups FOR EACH ROW EXECUTE FUNCTION public.on_lineup();

CREATE TRIGGER lineups_stamp BEFORE INSERT OR UPDATE ON public.lineups FOR EACH ROW EXECUTE FUNCTION public.stamp_lineup();

CREATE TRIGGER messages_push AFTER INSERT ON public.messages FOR EACH ROW EXECUTE FUNCTION public.on_message();

CREATE TRIGGER polls_push AFTER INSERT ON public.polls FOR EACH ROW EXECUTE FUNCTION public.on_poll();

CREATE TRIGGER profiles_new_push AFTER INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.on_new_profile();

CREATE TRIGGER profiles_protect BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.protect_rights();

CREATE TRIGGER profiles_strip_email BEFORE INSERT OR UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.profiles_strip_email();

ALTER TABLE ONLY public.lineups
    ADD CONSTRAINT lineups_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.profiles(id);

ALTER TABLE ONLY public.message_reactions
    ADD CONSTRAINT message_reactions_message_id_fkey FOREIGN KEY (message_id) REFERENCES public.messages(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.message_reactions
    ADD CONSTRAINT message_reactions_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.messages
    ADD CONSTRAINT messages_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

ALTER TABLE ONLY public.poll_votes
    ADD CONSTRAINT poll_votes_poll_id_fkey FOREIGN KEY (poll_id) REFERENCES public.polls(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.poll_votes
    ADD CONSTRAINT poll_votes_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.polls
    ADD CONSTRAINT polls_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.profiles(id);

ALTER TABLE ONLY public.profile_emails
    ADD CONSTRAINT profile_emails_id_fkey FOREIGN KEY (id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE ONLY public.roster
    ADD CONSTRAINT roster_profile_id_fkey FOREIGN KEY (profile_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

CREATE POLICY "Admin verwaltet Profile" ON public.profiles USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "Aufstellung bearbeiten" ON public.lineups USING ((public.has_right('lineup'::text) AND public.in_team(team))) WITH CHECK ((public.has_right('lineup'::text) AND public.in_team(team)));

CREATE POLICY "Aufstellung lesen" ON public.lineups FOR SELECT USING ((public.is_member() AND (published OR (public.has_right('lineup'::text) AND public.in_team(team)))));

CREATE POLICY "Chat lesen" ON public.messages FOR SELECT TO authenticated USING (public.chat_visible(team, created_at));

CREATE POLICY "Chat schreiben" ON public.messages FOR INSERT WITH CHECK (((profile_id = ( SELECT auth.uid() AS uid)) AND public.in_team(team) AND ((NOT announcement) OR public.has_right('announce'::text))));

CREATE POLICY "E-Mail: selbst oder Admin" ON public.profile_emails FOR SELECT TO authenticated USING (((id = ( SELECT auth.uid() AS uid)) OR public.is_admin()));

CREATE POLICY "Eigene Nachricht löschen" ON public.messages FOR DELETE USING (((profile_id = ( SELECT auth.uid() AS uid)) OR public.is_admin()));

CREATE POLICY "Eigene Reaktion entfernen" ON public.message_reactions FOR DELETE TO authenticated USING ((profile_id = auth.uid()));

CREATE POLICY "Eigene Reaktion ändern" ON public.message_reactions FOR UPDATE TO authenticated USING ((profile_id = auth.uid())) WITH CHECK (((profile_id = auth.uid()) AND public.is_member() AND (EXISTS ( SELECT 1
   FROM public.messages m
  WHERE (m.id = message_reactions.message_id)))));

CREATE POLICY "Eigenes Profil ändern" ON public.profiles FOR UPDATE USING ((id = ( SELECT auth.uid() AS uid))) WITH CHECK ((id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Eigenes Push-Abo" ON public.push_subscriptions USING ((profile_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((profile_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Kader lesen" ON public.roster FOR SELECT USING (public.is_member());

CREATE POLICY "Kader-Haken setzen" ON public.roster FOR UPDATE USING ((public.has_right('roster'::text) AND public.in_team(team))) WITH CHECK ((public.has_right('roster'::text) AND public.in_team(team)));

CREATE POLICY "Mitglieder sehen Profile" ON public.profiles FOR SELECT USING ((public.is_member() OR (id = ( SELECT auth.uid() AS uid))));

CREATE POLICY "Reaktionen lesen" ON public.message_reactions FOR SELECT TO authenticated USING ((EXISTS ( SELECT 1
   FROM public.messages m
  WHERE (m.id = message_reactions.message_id))));

CREATE POLICY "Selbst abstimmen" ON public.poll_votes USING (((profile_id = ( SELECT auth.uid() AS uid)) AND public.is_member())) WITH CHECK (((profile_id = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM public.polls p
  WHERE ((p.id = poll_votes.poll_id) AND (poll_votes.answer = ANY (p.options)) AND public.in_team(p.team))))));

CREATE POLICY "Selbst reagieren" ON public.message_reactions FOR INSERT TO authenticated WITH CHECK (((profile_id = auth.uid()) AND public.is_member() AND (EXISTS ( SELECT 1
   FROM public.messages m
  WHERE (m.id = message_reactions.message_id)))));

CREATE POLICY "Spielberichte lesen" ON public.match_reports FOR SELECT USING (public.is_member());

CREATE POLICY "Stimmen lesen" ON public.poll_votes FOR SELECT USING ((EXISTS ( SELECT 1
   FROM public.polls p
  WHERE ((p.id = poll_votes.poll_id) AND public.in_team(p.team)))));

CREATE POLICY "Umfragen erstellen" ON public.polls FOR INSERT WITH CHECK (((created_by = ( SELECT auth.uid() AS uid)) AND public.has_right('polls'::text) AND public.in_team(team)));

CREATE POLICY "Umfragen lesen" ON public.polls FOR SELECT USING (public.in_team(team));

CREATE POLICY "Umfragen löschen" ON public.polls FOR DELETE USING ((public.is_admin() OR (public.is_member() AND (created_by = auth.uid()) AND public.in_team(team))));

ALTER TABLE public.lineups ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.match_reports ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.message_reactions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.poll_votes ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.polls ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profile_emails ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.roster ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;

-- ---------- Rechte: erst alles wegnehmen, dann einzeln vergeben ----------
revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

REVOKE ALL ON FUNCTION public.chat_visible(t text, ts timestamp with time zone) FROM PUBLIC;
GRANT ALL ON FUNCTION public.chat_visible(t text, ts timestamp with time zone) TO authenticated;
GRANT ALL ON FUNCTION public.chat_visible(t text, ts timestamp with time zone) TO service_role;

REVOKE ALL ON FUNCTION public.check_push_secret(s text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.check_push_secret(s text) TO service_role;

REVOKE ALL ON FUNCTION public.get_vapid_keys() FROM PUBLIC;
GRANT ALL ON FUNCTION public.get_vapid_keys() TO service_role;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;
GRANT ALL ON FUNCTION public.handle_new_user() TO service_role;

REVOKE ALL ON FUNCTION public.has_right(r text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.has_right(r text) TO authenticated;
GRANT ALL ON FUNCTION public.has_right(r text) TO service_role;

REVOKE ALL ON FUNCTION public.in_team(t text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.in_team(t text) TO authenticated;
GRANT ALL ON FUNCTION public.in_team(t text) TO service_role;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_admin() TO authenticated;
GRANT ALL ON FUNCTION public.is_admin() TO service_role;

REVOKE ALL ON FUNCTION public.is_holiday(d date) FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_holiday(d date) TO service_role;

REVOKE ALL ON FUNCTION public.is_member() FROM PUBLIC;
GRANT ALL ON FUNCTION public.is_member() TO authenticated;
GRANT ALL ON FUNCTION public.is_member() TO service_role;

GRANT SELECT,REFERENCES,DELETE,TRIGGER,TRUNCATE ON TABLE public.profiles TO anon;
GRANT SELECT,REFERENCES,DELETE,TRIGGER,TRUNCATE ON TABLE public.profiles TO authenticated;
GRANT ALL ON TABLE public.profiles TO service_role;

GRANT UPDATE(name) ON TABLE public.profiles TO authenticated;

GRANT UPDATE(role) ON TABLE public.profiles TO authenticated;

GRANT UPDATE(teams) ON TABLE public.profiles TO authenticated;

GRANT UPDATE(can_announce) ON TABLE public.profiles TO authenticated;

GRANT UPDATE(can_lineup) ON TABLE public.profiles TO authenticated;

GRANT UPDATE(can_roster) ON TABLE public.profiles TO authenticated;

GRANT UPDATE(can_polls) ON TABLE public.profiles TO authenticated;

GRANT UPDATE(approved) ON TABLE public.profiles TO authenticated;

REVOKE ALL ON FUNCTION public.me() FROM PUBLIC;
GRANT ALL ON FUNCTION public.me() TO authenticated;
GRANT ALL ON FUNCTION public.me() TO service_role;

REVOKE ALL ON FUNCTION public.notify(p_team text, p_title text, p_body text, p_url text, p_exclude uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.notify(p_team text, p_title text, p_body text, p_url text, p_exclude uuid) TO service_role;

REVOKE ALL ON FUNCTION public.on_lineup() FROM PUBLIC;
GRANT ALL ON FUNCTION public.on_lineup() TO service_role;

REVOKE ALL ON FUNCTION public.on_message() FROM PUBLIC;
GRANT ALL ON FUNCTION public.on_message() TO service_role;

REVOKE ALL ON FUNCTION public.on_new_profile() FROM PUBLIC;
GRANT ALL ON FUNCTION public.on_new_profile() TO service_role;

REVOKE ALL ON FUNCTION public.on_password_change() FROM PUBLIC;
GRANT ALL ON FUNCTION public.on_password_change() TO service_role;

REVOKE ALL ON FUNCTION public.on_poll() FROM PUBLIC;
GRANT ALL ON FUNCTION public.on_poll() TO service_role;

REVOKE ALL ON FUNCTION public.password_changed() FROM PUBLIC;
GRANT ALL ON FUNCTION public.password_changed() TO authenticated;
GRANT ALL ON FUNCTION public.password_changed() TO service_role;

GRANT ALL ON FUNCTION public.profiles_strip_email() TO service_role;

REVOKE ALL ON FUNCTION public.protect_rights() FROM PUBLIC;
GRANT ALL ON FUNCTION public.protect_rights() TO service_role;

REVOKE ALL ON FUNCTION public.set_training_poll(active boolean) FROM PUBLIC;
GRANT ALL ON FUNCTION public.set_training_poll(active boolean) TO authenticated;
GRANT ALL ON FUNCTION public.set_training_poll(active boolean) TO service_role;

REVOKE ALL ON FUNCTION public.stamp_lineup() FROM PUBLIC;
GRANT ALL ON FUNCTION public.stamp_lineup() TO service_role;

REVOKE ALL ON FUNCTION public.store_vapid_keys(pub text, priv text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.store_vapid_keys(pub text, priv text) TO service_role;

REVOKE ALL ON FUNCTION public.sync_reports() FROM PUBLIC;
GRANT ALL ON FUNCTION public.sync_reports() TO service_role;

REVOKE ALL ON FUNCTION public.sync_roster() FROM PUBLIC;
GRANT ALL ON FUNCTION public.sync_roster() TO service_role;

REVOKE ALL ON FUNCTION public.training_poll_status() FROM PUBLIC;
GRANT ALL ON FUNCTION public.training_poll_status() TO authenticated;
GRANT ALL ON FUNCTION public.training_poll_status() TO service_role;

REVOKE ALL ON FUNCTION public.vapid_public_key() FROM PUBLIC;
GRANT ALL ON FUNCTION public.vapid_public_key() TO authenticated;
GRANT ALL ON FUNCTION public.vapid_public_key() TO service_role;

REVOKE ALL ON FUNCTION public.weekly_training_poll() FROM PUBLIC;
GRANT ALL ON FUNCTION public.weekly_training_poll() TO service_role;

GRANT ALL ON TABLE public.lineups TO anon;
GRANT ALL ON TABLE public.lineups TO authenticated;
GRANT ALL ON TABLE public.lineups TO service_role;

GRANT ALL ON SEQUENCE public.lineups_id_seq TO anon;
GRANT ALL ON SEQUENCE public.lineups_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.lineups_id_seq TO service_role;

GRANT ALL ON TABLE public.match_reports TO anon;
GRANT ALL ON TABLE public.match_reports TO authenticated;
GRANT ALL ON TABLE public.match_reports TO service_role;

GRANT ALL ON TABLE public.message_reactions TO authenticated;
GRANT ALL ON TABLE public.message_reactions TO service_role;

GRANT SELECT,REFERENCES,DELETE,TRIGGER,TRUNCATE ON TABLE public.messages TO anon;
GRANT SELECT,REFERENCES,DELETE,TRIGGER,TRUNCATE ON TABLE public.messages TO authenticated;
GRANT ALL ON TABLE public.messages TO service_role;

GRANT INSERT(team) ON TABLE public.messages TO authenticated;

GRANT INSERT(profile_id) ON TABLE public.messages TO authenticated;

GRANT INSERT(body) ON TABLE public.messages TO authenticated;

GRANT INSERT(announcement) ON TABLE public.messages TO authenticated;

GRANT ALL ON SEQUENCE public.messages_id_seq TO anon;
GRANT ALL ON SEQUENCE public.messages_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.messages_id_seq TO service_role;

GRANT ALL ON TABLE public.poll_votes TO anon;
GRANT ALL ON TABLE public.poll_votes TO authenticated;
GRANT ALL ON TABLE public.poll_votes TO service_role;

GRANT SELECT,REFERENCES,DELETE,TRIGGER,TRUNCATE ON TABLE public.polls TO anon;
GRANT SELECT,REFERENCES,DELETE,TRIGGER,TRUNCATE ON TABLE public.polls TO authenticated;
GRANT ALL ON TABLE public.polls TO service_role;

GRANT INSERT(team) ON TABLE public.polls TO authenticated;

GRANT INSERT(question) ON TABLE public.polls TO authenticated;

GRANT INSERT(event_at) ON TABLE public.polls TO authenticated;

GRANT INSERT(created_by) ON TABLE public.polls TO authenticated;

GRANT ALL ON SEQUENCE public.polls_id_seq TO anon;
GRANT ALL ON SEQUENCE public.polls_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.polls_id_seq TO service_role;

GRANT ALL ON TABLE public.profile_emails TO authenticated;
GRANT ALL ON TABLE public.profile_emails TO service_role;

GRANT ALL ON TABLE public.push_subscriptions TO anon;
GRANT ALL ON TABLE public.push_subscriptions TO authenticated;
GRANT ALL ON TABLE public.push_subscriptions TO service_role;

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE ON TABLE public.roster TO anon;
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE ON TABLE public.roster TO authenticated;
GRANT ALL ON TABLE public.roster TO service_role;

GRANT UPDATE(in_squad) ON TABLE public.roster TO authenticated;

GRANT UPDATE(profile_id) ON TABLE public.roster TO authenticated;

GRANT ALL ON SEQUENCE public.roster_id_seq TO anon;
GRANT ALL ON SEQUENCE public.roster_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.roster_id_seq TO service_role;

GRANT ALL ON TABLE public.settings TO anon;
GRANT ALL ON TABLE public.settings TO authenticated;
GRANT ALL ON TABLE public.settings TO service_role;

-- ---------- Login: Profil anlegen, Hinweis "vorläufiges Passwort" ----------
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();
create trigger on_auth_password_changed after update of encrypted_password on auth.users
  for each row when (old.encrypted_password is distinct from new.encrypted_password)
  execute function public.on_password_change();

-- ---------- Live-Updates ----------
alter publication supabase_realtime add table public.messages, public.message_reactions, public.polls, public.poll_votes;

-- ---------- Einstellungen und Push-Geheimnis (wird hier zufällig erzeugt) ----------
insert into public.settings values
  ('push_function_url', 'https://syrvjqcovapokaslhubo.supabase.co/functions/v1/send-push'),
  ('training_poll', 'on')
  on conflict (key) do nothing;
select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'push_secret', 'Absicherung DB -> send-push')
  where not exists (select 1 from vault.secrets where name = 'push_secret');

-- ---------- Regelmäßige Aufgaben (Uhrzeiten in UTC) ----------
select cron.schedule('training-poll', '0 9 * * 4', $$select public.weekly_training_poll()$$);
select cron.schedule('sync-roster', '30 6 * * *', $$select public.sync_roster()$$);
select cron.schedule('sync-reports', '20 5-21/2 * * *', $$select public.sync_reports()$$);

-- ---------- Tabelle und Spielplan aus nuLiga ----------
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
