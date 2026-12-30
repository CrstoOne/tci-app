// TCI Mannschafts-App: eine App für alle, die Ansicht richtet sich nach Rolle und Rechten.
{
const CFG = window.TCI_CONFIG || {};
const LIVE = !!(CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY);
const CLUB = /Iffezheim/i;
const TEAMS = { h30: 'Herren 30', h40: 'Herren 40' };
const RIGHTS = [
  ['can_announce', 'Ankündigungen senden'],
  ['can_polls', 'Umfragen erstellen'],
  ['can_lineup', 'Aufstellung festlegen'],
  ['can_roster', 'Kader-Haken setzen'],
];

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const userErr = (m) => Object.assign(new Error(m), { user: true }); // Meldung ist schon verständlich formuliert
const hasRight = (p, r) => !!p && p.approved && (p.role === 'admin' || p.role === 'captain' || p['can_' + r]);

// ------------------------------------------------------------------
// Datenzugriff: DEMO (lokal, Beispieldaten) oder LIVE (Supabase)
// ------------------------------------------------------------------
function demoApi() {
  const first = ['Max', 'Jonas', 'Lukas', 'Tobias', 'Daniel', 'Florian', 'Sebastian', 'Michael', 'Stefan', 'Andreas', 'Thomas', 'Markus', 'Patrick', 'Simon'];
  const last = ['Muster', 'Beispiel', 'Probst', 'Lehmann', 'Kern', 'Vogel', 'Brandt', 'Seitz', 'Roth', 'Kuhn', 'Hahn', 'Graf', 'Wolf', 'Ernst'];
  const mkRoster = (team, n, off) => Array.from({ length: n }, (_, i) => ({
    id: (team === 'h30' ? 100 : 200) + i, team, season: 'Sommer 2027', nuliga_id: String(19000000 + off + i),
    name: `${last[(i + off) % 14]}, ${first[(i * 3 + off) % 14]}`, birth_year: (team === 'h30' ? 1988 : 1978) + (i % 8),
    lk: (8 + i * 0.6).toFixed(1).replace('.', ','), rank: i + 1, is_captain_nuliga: i === 2, in_squad: i < 8, profile_id: null,
  }));
  const seed = {
    v: 6,
    profiles: [
      { id: 'u1', name: 'Christian', email: 'du@example.com', role: 'admin', teams: ['h30', 'h40'], approved: true, can_announce: true, can_polls: true, can_lineup: true, can_roster: true },
      { id: 'u2', name: 'Captain Herren 30', email: 'captain30@example.com', role: 'captain', teams: ['h30'], approved: true },
      { id: 'u3', name: 'Spieler Max', email: 'max@example.com', role: 'player', teams: ['h30'], approved: true },
      { id: 'u4', name: 'Spieler Jonas', email: 'jonas@example.com', role: 'player', teams: ['h30', 'h40'], approved: true, can_polls: true },
      { id: 'u5', name: 'Neu: Lukas', email: 'lukas@example.com', role: 'player', teams: [], approved: false },
    ],
    roster: [...mkRoster('h30', 14, 0), ...mkRoster('h40', 10, 5)],
    polls: [
      { id: 1, team: 'alle', question: 'Training morgen (Freitag) – bist du dabei?', event_at: nextFriday(), options: ['Ja', 'Nein', 'Vielleicht'], auto: true, created_at: new Date().toISOString() },
    ],
    votes: [
      { poll_id: 1, profile_id: 'u2', answer: 'Ja' }, { poll_id: 1, profile_id: 'u3', answer: 'Vielleicht' },
      { poll_id: 1, profile_id: 'u4', answer: 'Ja' },
    ],
    messages: [
      { id: 1, team: 'h30', profile_id: 'u2', body: 'Saisonvorbereitung startet im März, Hallentermine folgen.', announcement: true, created_at: ago(26) },
      { id: 2, team: 'h30', profile_id: 'u3', body: 'Bin dabei! Hat jemand noch Bälle übrig?', announcement: false, created_at: ago(20) },
      { id: 3, team: 'h30', profile_id: 'u4', body: 'Bringe zwei Dosen mit.', announcement: false, created_at: ago(19) },
      { id: 4, team: 'h40', profile_id: 'u1', body: 'Willkommen Herren 40! Hier kommen alle Infos zur ersten Saison.', announcement: true, created_at: ago(30) },
    ],
    reactions: [{ message_id: 3, profile_id: 'u3', emoji: '🙏' }, { message_id: 3, profile_id: 'u2', emoji: '👍' }, { message_id: 1, profile_id: 'u4', emoji: '🎾' }],
    lineups: [{ team: 'h30', match_date: '2027-05-09', opponent: 'TC Beispielstadt 1', home: true, players: [101, 100, 103, 102], note: 'Treffpunkt 8:45 Uhr an der Anlage.', published: true }],
  };
  let db = store.get('tci-demo', null);
  if (!db || db.v !== seed.v) db = seed;
  const save = () => store.set('tci-demo', db);
  let me = store.get('tci-demo-user', 'u1');
  const listeners = [];
  const fire = () => listeners.forEach((f) => f());
  const prof = (id) => db.profiles.find((p) => p.id === id);
  return {
    demo: true,
    async session() { return prof(me) || null; },
    switchUser(id) { me = id; store.set('tci-demo-user', id); },
    async signOut() {},
    async profiles() { return db.profiles; },
    async updateProfile(id, patch) { Object.assign(prof(id), patch); save(); },
    async deleteUser(id) { db.profiles = db.profiles.filter((p) => p.id !== id); db.votes = db.votes.filter((v) => v.profile_id !== id); db.roster.forEach((r) => { if (r.profile_id === id) r.profile_id = null; }); save(); },
    async pendingCount() { return db.profiles.filter((p) => !p.approved).length; },
    async roster(team) { return db.roster.filter((r) => r.team === team).sort((a, b) => a.rank - b.rank); },
    async setSquad(id, v) { db.roster.find((r) => r.id === id).in_squad = v; save(); },
    async linkPlayer(rosterId, profileId) { db.roster.find((r) => r.id === rosterId).profile_id = profileId || null; save(); },
    async polls(team) {
      return db.polls.filter((p) => p.team === team).sort((a, b) => b.id - a.id)
        .map((p) => ({ ...p, by: p.auto ? 'Automatisch' : prof(p.created_by)?.name || '?', votes: db.votes.filter((v) => v.poll_id === p.id).map((v) => ({ ...v, name: prof(v.profile_id)?.name || '?' })) }));
    },
    async vote(pollId, answer) {
      db.votes = db.votes.filter((v) => !(v.poll_id === pollId && v.profile_id === me));
      db.votes.push({ poll_id: pollId, profile_id: me, answer }); save(); fire();
    },
    async createPoll(team, question, event_at) {
      db.polls.push({ id: Date.now(), team, question, event_at, options: ['Ja', 'Nein', 'Vielleicht'], auto: false, created_by: me, created_at: new Date().toISOString() });
      save(); fire();
    },
    async deletePoll(id) { db.polls = db.polls.filter((p) => p.id !== id); save(); fire(); },
    async messages(team) {
      return db.messages.filter((m) => m.team === team)
        .map((m) => ({ ...m, name: prof(m.profile_id)?.name || 'Gelöscht', reactions: (db.reactions || []).filter((r) => r.message_id === m.id).map((r) => ({ ...r, name: prof(r.profile_id)?.name || '?' })) }));
    },
    async react(message_id, emoji) {
      db.reactions = (db.reactions || []).filter((r) => !(r.message_id === message_id && r.profile_id === me));
      if (emoji) db.reactions.push({ message_id, profile_id: me, emoji });
      save(); fire();
    },
    async announcements(teams) {
      return db.messages.filter((m) => m.announcement && teams.includes(m.team)).sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 2)
        .map((m) => ({ ...m, name: prof(m.profile_id)?.name || 'Gelöscht' }));
    },
    async send(team, body, announcement) {
      db.messages.push({ id: Date.now(), team, profile_id: me, body, announcement, created_at: new Date().toISOString() }); save(); fire();
    },
    async deleteMessage(id) { db.messages = db.messages.filter((m) => m.id !== id); db.reactions = (db.reactions || []).filter((r) => r.message_id !== id); save(); fire(); },
    async lineups(team) { return db.lineups.filter((l) => l.team === team); },
    async report(id, m) { return demoReport(m); },
    async reports(team) {
      return (S.data?.teams?.[team]?.groups || []).flatMap((g) => g.matches || []).filter((m) => m.report && nums(m.result))
        .map((m) => ({ meeting_id: meetingId(m.report), report: demoReport(m) }));
    },
    async saveLineup(l) {
      db.lineups = db.lineups.filter((x) => !(x.team === l.team && x.match_date === l.match_date));
      db.lineups.push({ ...l, updated_by: me }); save(); fire();
    },
    async unread(teams, since) {
      const neu = (x, by) => teams.includes(x.team) && new Date(x.created_at) > new Date(since) && by !== me;
      return db.messages.filter((m) => neu(m, m.profile_id)).length + db.polls.filter((p) => neu(p, p.created_by)).length;
    },
    async trainingPoll() { return { active: db.training !== false, next_training: nextFriday().slice(0, 10), skipped: [] }; },
    async setTrainingPoll(v) { db.training = v; save(); },
    onChange(f) { listeners.push(f); },
    async enablePush() { return 'demo'; },
    resetDemo() { localStorage.removeItem('tci-demo'); localStorage.removeItem('tci-demo-user'); location.reload(); },
  };
  function ago(h) { return new Date(Date.now() - h * 3600e3).toISOString(); }
}

// Nächstes Freitagstraining (18 Uhr). Freitags vor 18 Uhr ist es heute.
function trainingDate() {
  const d = new Date(); const add = (5 - d.getDay() + 7) % 7;
  d.setDate(d.getDate() + (add === 0 && d.getHours() >= 18 ? 7 : add)); d.setHours(18, 0, 0, 0); return d;
}
function trainingQuestion() { return 'Wer ist beim Training dabei?'; } // Datum steht darunter (Termin)
function trainingLocal() {
  const d = trainingDate(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T18:00`;
}
function nextFriday() {
  const d = new Date(); d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7)); d.setHours(18, 0, 0, 0); return d.toISOString();
}

function liveApi() {
  const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  let meId = null, leaving = false;
  // Sitzung vom Server beendet (z. B. Passwort zurückgesetzt): zur Anmeldung, statt mit altem Stand weiterzulaufen
  sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT' && meId && !leaving) { leaving = true; store.set('tci-ended', 1); location.reload(); } });
  const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
  let names = {};
  async function loadNames() { names = Object.fromEntries((ok(await sb.from('profiles').select('id,name')) || []).map((p) => [p.id, p.name])); }
  // Neue Mitglieder kennt die Namensliste noch nicht -> einmal nachladen statt "Gelöscht" anzuzeigen
  let namesAt = 0;
  async function ensureNames(ids) {
    if (ids.some((id) => id && !(id in names)) && Date.now() - namesAt > 5000) { namesAt = Date.now(); await loadNames(); }
  }
  const listeners = [];
  let channel = null; // Live-Verbindung erst öffnen, wenn jemand angemeldet ist (vorher gibt es nichts zu hören)
  function listen() {
    channel ||= sb.channel('tci').on('postgres_changes', { event: '*', schema: 'public' }, () => listeners.forEach((f) => f())).subscribe();
  }
  const saveSub = (sub) => sb.from('push_subscriptions').upsert({ endpoint: sub.endpoint, profile_id: meId, subscription: sub.toJSON() });
  // Beim Abmelden bekommt dieses Handy keine Nachrichten der abgemeldeten Person mehr
  async function dropPush() {
    const reg = await navigator.serviceWorker?.getRegistration(), sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    await Promise.allSettled([sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint), sub.unsubscribe()]);
  }
  return {
    demo: false,
    async league() { return ok(await sb.from('league').select('data').eq('id', 1).maybeSingle())?.data; },
    async session() {
      const { data, error } = await sb.auth.getSession();
      if (!data.session && error && isNetErr(error)) throw error; // kein Netz ist nicht dasselbe wie abgemeldet
      if (AUTH_HASH) history.replaceState(null, '', location.pathname + location.search); // Zugangsdaten nicht in der Adresse lassen
      if (!data.session) return null;
      meId = data.session.user.id;
      const p = ok(await sb.from('profiles').select('*').eq('id', meId).maybeSingle());
      await loadNames();
      return p;
    },
    async signIn(email, name) {
      ok(await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href.split('#')[0], data: { name } } }));
    },
    async verify(email, code) {
      let r = await sb.auth.verifyOtp({ email, token: code, type: 'email' });
      if (r.error) r = await sb.auth.verifyOtp({ email, token: code, type: 'signup' });
      ok(r);
    },
    async signOut() {
      leaving = true;
      const wait = (p) => Promise.race([Promise.resolve(p).catch(() => {}), new Promise((r) => setTimeout(r, 4000))]); // ohne Netz nicht hängen bleiben
      await wait(dropPush());
      await wait(sb.auth.signOut({ scope: 'local' })); // nur dieses Gerät, andere bleiben angemeldet
      // Ohne Netz behält die Bibliothek die Anmeldung. Dann hier löschen, sonst wäre man nach dem Neuladen wieder drin.
      try { localStorage.removeItem(sb.auth.storageKey); } catch {}
      clearOffline(); setAppBadge(0); location.reload();
    },
    async login(email, password) {
      const r = await sb.auth.signInWithPassword({ email, password });
      if (r.error && /invalid/i.test(r.error.message)) throw userErr('E-Mail oder Passwort falsch');
      ok(r);
    },
    async register(email, password, name) {
      const r = await sb.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: appUrl() } });
      if (r.error && /registered|exists/i.test(r.error.message)) throw userErr('Diese E-Mail ist schon registriert. Bitte „Anmelden“ nutzen.');
      ok(r);
      // Schon vergebene E-Mail: Supabase meldet keinen Fehler, verschickt aber auch keine Mail
      if (r.data.user && !r.data.session && r.data.user.identities?.length === 0) throw userErr('Diese E-Mail ist schon registriert. Bitte „Anmelden“ nutzen.');
      return { confirm: !r.data.session }; // true: Bestätigungs-Mail ist unterwegs
    },
    async resendSignup(email) { ok(await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: appUrl() } })); },
    async changePassword(password) {
      ok(await sb.auth.updateUser({ password })); // den Hinweis "vorläufiges Passwort" entfernt die Datenbank
    },
    async deleteUser(userId) {
      const { data, error } = await sb.functions.invoke('admin-delete-user', { body: { user_id: userId } });
      if (error || data?.error) throw new Error(data?.error || error.message);
    },
    async resetPassword(userId) {
      const { data, error } = await sb.functions.invoke('admin-reset-password', { body: { user_id: userId } });
      if (error) throw new Error(error.message); return data.password;
    },
    async profiles() {
      const ps = ok(await sb.from('profiles').select('*').order('name'));
      // E-Mails liegen geschützt in profile_emails (nur Admin und man selbst dürfen sie lesen)
      const { data: em } = await sb.from('profile_emails').select('id,email');
      const byId = Object.fromEntries((em || []).map((e) => [e.id, e.email]));
      return ps.map((p) => ({ ...p, email: byId[p.id] || p.email }));
    },
    async pendingCount() {
      const { count, error } = await sb.from('profiles').select('id', { count: 'exact', head: true }).eq('approved', false);
      if (error) throw new Error(error.message); return count || 0;
    },
    async updateProfile(id, patch) { ok(await sb.from('profiles').update(patch).eq('id', id)); },
    async roster(team) {
      const rows = ok(await sb.from('roster').select('*').eq('team', team).order('season', { ascending: false }).order('rank'));
      const season = rows[0]?.season; return rows.filter((r) => r.season === season);
    },
    async setSquad(id, v) { ok(await sb.from('roster').update({ in_squad: v }).eq('id', id)); },
    async linkPlayer(rosterId, profileId) { ok(await sb.from('roster').update({ profile_id: profileId || null }).eq('id', rosterId)); },
    async polls(team) {
      const polls = ok(await sb.from('polls').select('*, poll_votes(*)').eq('team', team).order('created_at', { ascending: false }).limit(10));
      await ensureNames(polls.flatMap((p) => [p.created_by, ...(p.poll_votes || []).map((v) => v.profile_id)]));
      return polls.map((p) => ({ ...p, by: p.auto ? 'Automatisch' : names[p.created_by] || '?', votes: (p.poll_votes || []).map((v) => ({ ...v, name: names[v.profile_id] || '?' })) }));
    },
    async vote(poll_id, answer) { ok(await sb.from('poll_votes').upsert({ poll_id, profile_id: meId, answer, updated_at: new Date().toISOString() })); },
    async createPoll(team, question, event_at) { ok(await sb.from('polls').insert({ team, question, event_at, created_by: meId })); },
    async deletePoll(id) { ok(await sb.from('polls').delete().eq('id', id)); },
    async messages(team) {
      const rows = ok(await sb.from('messages').select('*, message_reactions(profile_id, emoji)').eq('team', team).order('created_at', { ascending: false }).limit(200));
      await ensureNames(rows.flatMap((m) => [m.profile_id, ...(m.message_reactions || []).map((r) => r.profile_id)]));
      return rows.reverse().map((m) => ({ ...m, name: names[m.profile_id] || 'Gelöscht', reactions: (m.message_reactions || []).map((r) => ({ ...r, name: names[r.profile_id] || '?' })) }));
    },
    // Startseite braucht nur die 2 neuesten Ankündigungen, nicht 200 Nachrichten
    async announcements(teams) {
      const rows = ok(await sb.from('messages').select('*').in('team', teams).eq('announcement', true).order('created_at', { ascending: false }).limit(2));
      await ensureNames(rows.map((m) => m.profile_id));
      return rows.map((m) => ({ ...m, name: names[m.profile_id] || 'Gelöscht' }));
    },
    async send(team, body, announcement) { ok(await sb.from('messages').insert({ team, body, announcement, profile_id: meId })); },
    async deleteMessage(id) { ok(await sb.from('messages').delete().eq('id', id)); },
    // Eine Reaktion pro Person: neues Emoji ersetzt das alte, leer = zurücknehmen
    async react(message_id, emoji) {
      if (emoji) ok(await sb.from('message_reactions').upsert({ message_id, profile_id: meId, emoji, created_at: new Date().toISOString() }));
      else ok(await sb.from('message_reactions').delete().eq('message_id', message_id).eq('profile_id', meId));
    },
    async lineups(team) { return ok(await sb.from('lineups').select('*').eq('team', team)); },
    async report(id) { return ok(await sb.from('match_reports').select('*').eq('meeting_id', id).maybeSingle())?.report || null; },
    async reports(team) { return ok(await sb.from('match_reports').select('meeting_id,report').eq('team', team)); },
    async saveLineup(l) { ok(await sb.from('lineups').upsert({ ...l, updated_by: meId, updated_at: new Date().toISOString() }, { onConflict: 'team,match_date' })); },
    // Zahl der Nachrichten und Umfragen von anderen seit dem letzten Blick in den Chat
    async unread(teams, since) {
      const q = (t) => sb.from(t).select('id', { count: 'exact', head: true }).in('team', teams).gt('created_at', since);
      const rs = await Promise.all([q('messages').neq('profile_id', meId), q('polls').or(`created_by.is.null,created_by.neq.${meId}`)]);
      return rs.reduce((n, r) => { if (r.error) throw new Error(r.error.message); return n + (r.count || 0); }, 0);
    },
    async trainingPoll() { return ok(await sb.rpc('training_poll_status')); },
    async setTrainingPoll(active) { ok(await sb.rpc('set_training_poll', { active })); },
    onChange(f) { listeners.push(f); listen(); },
    async enablePush() {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
      if (await Notification.requestPermission() !== 'granted') return 'denied';
      const reg = await navigator.serviceWorker.ready;
      const key = Uint8Array.from(atob(CFG.VAPID_PUBLIC_KEY.replace(/-/g, '+').replace(/_/g, '/') + '=='.slice(0, (4 - CFG.VAPID_PUBLIC_KEY.length % 4) % 4)), (c) => c.charCodeAt(0));
      const subscribe = () => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const sub = await subscribe(), { error } = await saveSub(sub);
      if (error && /row-level security/i.test(error.message)) { // Gerät gehört noch einer anderen Person: neu verbinden
        await sub.unsubscribe(); ok(await saveSub(await subscribe()));
      } else if (error) throw new Error(error.message);
      return 'ok';
    },
  };
}

// ------------------------------------------------------------------
// Ohne Netz: Jede gelesene Antwort wird auf dem Gerät gemerkt. Fehlt die Verbindung (oder dauert es zu lange),
// zeigt die App den letzten Stand. Beim Abmelden wird alles gelöscht.
// ------------------------------------------------------------------
const OFF = 'tci-off:';
const isNetErr = (e) => !!e && (e.slow || /failed to fetch|networkerror|load failed|network request failed|fetch failed/i.test(String(e.message || e)));
function clearOffline() { try { Object.keys(localStorage).filter((k) => k.startsWith(OFF)).forEach((k) => localStorage.removeItem(k)); } catch {} }
function setOffline(on, t) {
  if (on) S.offlineAt = Math.max(S.offline ? S.offlineAt || 0 : 0, t || 0);
  S.offline = on;
  $('#subline').textContent = on ? `Offline${S.offlineAt ? ' · Stand ' + fmtShort(S.offlineAt) : ''}` : 'Herren 30 & Herren 40';
}
function withOffline(api) {
  for (const name of ['session', 'profiles', 'roster', 'polls', 'messages', 'announcements', 'lineups', 'report', 'reports']) {
    const live = api[name];
    api[name] = async (...args) => {
      const key = OFF + name + ':' + JSON.stringify(name === 'report' ? args[0] : args), hit = store.get(key, null);
      if (hit && !navigator.onLine) { setOffline(true, hit.t); return hit.v; }
      let late = false;
      const run = live(...args).then((v) => {
        // Abgemeldet oder andere Person: gemerkte Daten gehören nicht mehr hierher
        if (name === 'session' && (!v || (hit && hit.v.id !== v.id))) clearOffline();
        if (v != null) store.set(key, { t: Date.now(), v });
        setOffline(false);
        if (late) setTimeout(refreshAll, 0); // die Seite zeigt noch den alten Stand
        return v;
      });
      if (!hit) return run;
      run.catch(() => {});
      let timer;
      try {
        return await Promise.race([run, new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('zu langsam'), { slow: true })), 8000); })]);
      } catch (e) {
        if (!isNetErr(e)) throw e;
        late = !!e.slow; setOffline(true, hit.t); return hit.v;
      } finally { clearTimeout(timer); }
    };
  }
  return api;
}

// ------------------------------------------------------------------
// Zustand & Hilfsfunktionen
// ------------------------------------------------------------------
// Rückkehr aus einer Bestätigungs-Mail: Supabase hängt die Anmeldung an die Adresse (#access_token=…&type=signup)
const AUTH_HASH = /access_token=|error_description=/.test(location.hash) ? location.hash : '';
const AUTH_TYPE = (AUTH_HASH.match(/type=(\w+)/) || [])[1] || '';
const AUTH_ERR = /error_description=/.test(AUTH_HASH);
const STANDALONE = matchMedia('(display-mode: standalone)').matches || !!navigator.standalone;
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let installEvt = null; // Android/Chrome: Installations-Dialog für später aufheben
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; document.querySelectorAll('[data-installnow]').forEach((b) => { b.hidden = false; }); });
window.addEventListener('appinstalled', () => { installEvt = null; store.set('tci-hint', 1); });
const appUrl = () => location.origin + location.pathname;

const S = {
  api: null, me: null, data: null,
  team: store.get('tci-team', 'h30'),
  tab: (!AUTH_HASH && (location.hash || '').slice(1)) || store.get('tci-tab', 'home'),
  ligaView: 'table', teamView: 'squad', chatTo: null, gamesFilter: 'tci', squadFilter: 'squad',
  lineupMatch: null, draft: null, chatDraft: '', toast: '', ann: false, votedNow: new Set(), viewCache: {},
};
// Push zur Aufstellung: #aufstellung ist kein eigener Bereich, sondern ein Reiter unter Team
function openHash(t) {
  if (t !== 'aufstellung') return t;
  S.teamView = 'lineup'; history.replaceState(history.state, '', '#team'); return 'team';
}
S.tab = openHash(S.tab);
const TABS = ['home', 'liga', 'chat', 'team', 'admin', 'me'];
const validTab = (t) => (TABS.includes(t) && (t !== 'admin' || S.me?.role === 'admin') ? t : 'home');
// Verständliche Fehlermeldungen statt technischer Texte
function errText(err) {
  const m = String(err?.message || err || '');
  if (err?.user) return m;
  if (!navigator.onLine || isNetErr(err)) return 'Keine Verbindung. Bitte Internet prüfen und nochmal versuchen.';
  if (/password should be at least|at least \d+ characters/i.test(m)) return 'Das Passwort ist zu kurz (mindestens 8 Zeichen).';
  if (/same.*password|different from the old/i.test(m)) return 'Das neue Passwort muss sich vom alten unterscheiden.';
  if (/rate limit|too many/i.test(m)) return 'Zu viele Versuche. Bitte kurz warten.';
  if (/jwt|session.*(expired|missing)|not authenticated/i.test(m)) return 'Sitzung abgelaufen. Bitte neu anmelden.';
  if (/row-level security|permission denied/i.test(m)) return 'Dafür fehlt dir die Berechtigung.';
  return 'Fehler: ' + m;
}

async function loadJSON(name, seedId) {
  const seed = document.getElementById(seedId)?.textContent.trim();
  if (seed) return JSON.parse(seed);
  try { const r = await fetch(name + '?t=' + Date.now(), { cache: 'no-store', signal: AbortSignal.timeout?.(8000) }); if (r.ok) return await r.json(); } catch {}
  try { const c = await caches.match(new URL(name, location.href).href); if (c) return await c.json(); } catch {} // Netz zu langsam: letzter Stand
  return null;
}
// Tabelle und Spielplan: frisch aus der Datenbank, sonst der zuletzt geladene Stand. data.json ist nur die Reserve.
async function loadLeague() {
  const file = loadJSON('data.json', 'seed-data');
  if (S.api.demo) return file;
  const kept = store.get('tci-league', null);
  const live = S.api.league().then((d) => { if (d) store.set('tci-league', d); return d; }).catch(() => null);
  const wait = new Promise((go) => setTimeout(go, kept ? 3000 : 8000)); // schlechter Empfang hält den Start nicht auf
  const all = [await file, await Promise.race([live, wait]) || kept].filter(Boolean);
  return all.sort((a, b) => (a.updated < b.updated ? 1 : -1))[0] || null;
}
function parseDate(s) {
  const m = /(\d{2})\.(\d{2})\.(\d{4})(?:\s+(\d{2}):(\d{2}))?/.exec(s || '');
  return m ? new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0)) : null;
}
const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
function fmt(d, time = true) {
  if (d == null) return ''; // z. B. „Termin offen“
  if (!(d instanceof Date)) d = new Date(d);
  if (isNaN(d)) return '';
  const t = time && (d.getHours() || d.getMinutes()) ? `, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} Uhr` : '';
  return `${WD[d.getDay()]}, ${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}${t}`;
}
function fmtShort(iso) {
  const d = new Date(iso), now = new Date();
  const hm = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? hm : `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} ${hm}`;
}
function outcome(m) {
  if (!/^\d+:\d+$/.test(m.result)) return null;
  const [h, g] = m.result.split(':').map(Number);
  const us = CLUB.test(m.home) ? h : g, them = CLUB.test(m.home) ? g : h;
  return { cls: us > them ? 'win' : us < them ? 'loss' : '' };
}
const group = () => S.data?.teams?.[S.team]?.groups?.[0];
const myTeams = () => (S.me?.role === 'admin' ? Object.keys(TEAMS) : (S.me?.teams || []).filter((t) => TEAMS[t]));
const isoDay = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
let toastT = 0;
function toast(t) { S.toast = t; renderToast(); clearTimeout(toastT); toastT = setTimeout(() => { S.toast = ''; renderToast(); }, Math.max(2600, t.length * 55)); }
function renderToast() { $('#toast').textContent = S.toast; $('#toast').classList.toggle('on', !!S.toast); }

// Offene Spiele des TCI (aus nuLiga) – im Demo-Modus mit Beispiel-Spieltagen
function upcomingMatches() {
  const g = group();
  // Ohne Termin geht noch nichts, und vergangene Spiele ohne Ergebnis (verlegt, nie eingetragen) sind nicht mehr „das nächste“
  const today = isoDay(new Date());
  const open = (g?.matches || []).filter((m) => (CLUB.test(m.home) || CLUB.test(m.guest)) && !outcome(m) && parseDate(m.date) && isoDay(parseDate(m.date)) >= today)
    .sort((a, b) => parseDate(a.date) - parseDate(b.date))
    .map((m) => ({ date: isoDay(parseDate(m.date)), label: m.date, opponent: CLUB.test(m.home) ? m.guest : m.home, home: CLUB.test(m.home) }));
  if (open.length || !S.api.demo) return open;
  return [
    { date: '2027-05-09', label: '09.05.2027 09:30', opponent: 'TC Beispielstadt 1', home: true, sample: true },
    { date: '2027-05-16', label: '16.05.2027 09:30', opponent: 'TC Musterdorf 1', home: false, sample: true },
  ];
}

// ------------------------------------------------------------------
// Darstellung
// ------------------------------------------------------------------
// Admin: Zähler für wartende Anmeldungen am "Rechte"-Tab (und Hinweis auf Start)
let badgeT = 0;
function updateBadge() {
  if (S.me?.role !== 'admin') return;
  clearTimeout(badgeT);
  badgeT = setTimeout(async () => {
    try {
      const n = await S.api.pendingCount();
      const b = document.querySelector('[data-tab="admin"]');
      if (n) b.dataset.badge = n; else delete b.dataset.badge;
      if (n !== S.pending) { S.pending = n; if (S.tab === 'home') render(); }
    } catch {}
  }, 300);
}
// Ungelesene Nachrichten: Zahl am Chat-Reiter und am App-Symbol. "Gelesen bis" merkt sich jedes Gerät selbst.
// Je Kanal ein Zeitpunkt; ältere Versionen haben einen einzigen für alle gespeichert.
const readKey = () => 'tci-read:' + S.me.id;
function readMarks() { const v = store.get(readKey(), null); return typeof v === 'string' ? Object.fromEntries(chatScopes().map((t) => [t, v])) : v || {}; }
function setAppBadge(n) {
  if (!LIVE) return;
  try { (n ? navigator.setAppBadge?.(n) : navigator.clearAppBadge?.())?.catch(() => {}); } catch {}
  // Der Service Worker zählt von hier aus weiter, solange die App geschlossen ist
  try { caches.open('tci-badge').then((c) => c.put('./badge', new Response(String(n)))).catch(() => {}); } catch {}
}
function showUnread(n) {
  const b = document.querySelector('[data-tab="chat"]');
  if (n) { b.dataset.badge = n > 99 ? '99+' : n; b.setAttribute('aria-label', `Chat, ${n} ungelesen`); } else { delete b.dataset.badge; b.removeAttribute('aria-label'); }
  setAppBadge(n);
}
let unreadT = 0;
function updateUnread() {
  clearTimeout(unreadT);
  unreadT = setTimeout(async () => {
    if (S.tab === 'chat' || !S.me?.approved) return;
    const marks = readMarks(), now = new Date().toISOString(), since = {};
    for (const t of chatScopes()) (since[marks[t] ||= now] ||= []).push(t); // Kanäle mit gleichem Stand zusammen abfragen
    store.set(readKey(), marks);
    try { const ns = await Promise.all(Object.entries(since).map(([ts, teams]) => S.api.unread(teams, ts))); if (S.tab !== 'chat') showUnread(ns.reduce((a, n) => a + n, 0)); } catch {}
  }, 300);
}
function markRead() {
  if (S.tab !== 'chat' || document.visibilityState !== 'visible') return;
  clearTimeout(unreadT);
  const marks = readMarks(), sc = chatScope(), latest = S.chatLatest?.[sc];
  // Nur die Kanäle, die gerade zu sehen sind ("alle" zeigt auch die eigenen Mannschaften)
  if (latest) for (const t of sc === 'alle' ? chatScopes() : [sc]) if (!marks[t] || new Date(latest) >= new Date(marks[t])) marks[t] = latest;
  store.set(readKey(), marks);
  showUnread(0);
}
let renderSeq = 0, shownHtml = '';
const viewKey = (tab) => JSON.stringify([tab, S.team, S.ligaView, S.gamesFilter, S.teamView, S.squadFilter, S.lineupMatch, S.me?.id]);
// Start und Team im Hintergrund vorbereiten, damit der erste Wechsel dorthin sofort da ist
function prefetchViews() {
  const home = viewKey('home'), team = viewKey('team');
  const keep = (key, tab) => (h) => { if (viewKey(tab) === key) S.viewCache[key] = h; }; // inzwischen gewechselt: verwerfen
  if (S.tab !== 'home') viewHome().then(keep(home, 'home')).catch(() => {});
  if (S.tab !== 'team' && S.teamView === 'squad') viewTeam().then(keep(team, 'team')).catch(() => {});
}
async function render() {
  const seq = ++renderSeq;
  S.tab = validTab(S.tab);
  const teams = myTeams();
  if (!teams.includes(S.team) && teams.length) S.team = teams[0];
  const changed = S.lastTab !== S.tab || S.lastTeam !== S.team;
  const tsHtml = teams.map((id) => `<button data-team="${id}" class="${id === S.team ? 'on' : ''}">${TEAMS[id]}</button>`).join('');
  if ($('#teamSwitch').innerHTML !== tsHtml) $('#teamSwitch').innerHTML = tsHtml;
  // Die Mannschafts-Auswahl gibt es nur dort, wo sie etwas ändert (nicht im Chat, Profil, Rechte)
  $('#teamSwitch').hidden = teams.length < 2 || ['chat', 'me', 'admin'].includes(S.tab);
  $('#teamSwitch').style.setProperty('--i', Math.max(0, teams.indexOf(S.team)));
  $('#teamSwitch').style.setProperty('--n', teams.length || 1);
  $('#who').innerHTML = S.me ? `<button class="avatar ${S.tab === 'me' ? 'on' : ''}" data-go="me" aria-label="Mein Profil">${esc(initials(S.me.name)[0])}</button>` : '';
  document.querySelector('[data-tab="admin"]').hidden = S.me?.role !== 'admin';
  updateBadge();
  if (S.tab !== 'chat') updateUnread();
  document.querySelectorAll('#tabs button').forEach((b) => { b.classList.toggle('on', b.dataset.tab === S.tab); b.setAttribute('aria-current', b.dataset.tab === S.tab ? 'page' : 'false'); });
  renderDemoBar();
  const v = $('#view');
  const key = viewKey(S.tab);
  const paint = (html, animate) => {
    if (html === shownHtml && !animate) return false; // nichts geändert -> DOM nicht anfassen (kein Flackern, keine verschluckten Tipper)
    const open = [...v.querySelectorAll('details[open][data-pid]')].map((d) => d.dataset.pid); // "Wer kommt?" bleibt offen
    v.innerHTML = html; shownHtml = html;
    open.forEach((id) => v.querySelectorAll(`details[data-pid="${id}"]`).forEach((d) => { d.open = true; }));
    v.classList.toggle('enter', !!animate);
    if (animate) { void v.offsetWidth; countUp(v); }
    return true;
  };
  let cached;
  if (changed) {
    // Sofort umschalten: Layout, und den zuletzt gesehenen Stand des Bereichs (oder einen Platzhalter).
    // Frische Daten werden danach still nachgeladen.
    document.body.classList.toggle('chatmode', S.tab === 'chat');
    S.lastTab = S.tab; S.lastTeam = S.team;
    cached = S.tab !== 'chat' && S.viewCache[key];
    if (cached) paint(cached, true);
    else if (['home', 'team', 'admin'].includes(S.tab)) { v.innerHTML = '<div class="sk"><i></i><i></i></div><div class="sk big"></div><div class="sk"><i></i><i></i><i></i></div>'; shownHtml = ''; }
  }
  const views = { home: viewHome, liga: viewLiga, chat: viewChat, team: viewTeam, admin: viewAdmin, me: viewMe };
  let html;
  try { html = await views[S.tab](); } catch (err) {
    if (seq !== renderSeq) return;
    if ((!changed || cached) && !v.querySelector('.sk')) throw err; // es steht noch etwas Brauchbares da, die Meldung reicht
    v.innerHTML = card('Das hat nicht geklappt', `<p>${esc(errText(err))}</p><button class="btn fill" data-retry>Nochmal versuchen</button>`); shownHtml = ''; return;
  }
  if (seq !== renderSeq) return; // inzwischen wurde neu gezeichnet -> dieses Ergebnis ist veraltet
  if (S.tab !== 'chat') S.viewCache[key] = html;
  const painted = paint(html, changed && !cached); // war schon der Zwischenstand zu sehen, nur noch still austauschen
  document.body.classList.toggle('chatmode', S.tab === 'chat');
  if (S.tab === 'chat') {
    chatShown = painted ? S.chatCache?.[chatScope()] : '';
    markSeen(); markRead(); noPageDrag($('#chatForm')); fitChat(true);
    const i = $('#chatInput'); if (i) { i.value = S.chatDraft; growInput(); }
    if (S.chatStale) { S.chatStale = false; refreshChatList().catch(() => {}); } // zwischengespeicherten Verlauf auffrischen
  }
}

// Chat-Aufbau: Die Chat-Fläche ist fest zwischen Kopf und unterer Leiste (bzw. Tastatur) verankert (CSS).
// Das Skript setzt nur noch EINEN Wert (--chat-b = Abstand unten) statt Höhen zu messen und zu rechnen.
// So scrollt der Verlauf auf dem iPhone nativ und flüssig.
let chatB = -1;
function fitChat(toBottom) {
  if (S.tab !== 'chat') return;
  const l = $('#chatlist');
  const atBottom = l ? l.scrollHeight - l.scrollTop - l.clientHeight < 80 : true;
  const vv = window.visualViewport, dock = $('#dock');
  let b;
  if (document.body.classList.contains('typing') && vv) {
    if (window.scrollY) window.scrollTo(0, 0); // iOS schiebt sonst die ganze Seite hoch
    b = Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop));
  } else b = dock ? Math.max(0, Math.round(innerHeight - dock.offsetTop + 6)) : 0; // offsetTop ignoriert die Ein-/Ausblend-Animation
  if (b !== chatB) { chatB = b; document.documentElement.style.setProperty('--chat-b', b + 'px'); }
  if (l && (toBottom === true || atBottom)) l.scrollTop = l.scrollHeight;
}
window.addEventListener('resize', () => { if (S.tab === 'chat') fitChat(); });
window.visualViewport?.addEventListener('resize', () => { if (S.tab === 'chat') fitChat(); });
window.visualViewport?.addEventListener('scroll', () => { if (S.tab === 'chat' && document.body.classList.contains('typing')) fitChat(); });
// Nur Geräte mit Bildschirmtastatur blenden beim Schreiben die untere Leiste aus
const touchUI = matchMedia('(pointer: coarse)').matches;
// iOS: Im Chat soll nur der Verlauf scrollen, nie die ganze Seite (Gummiband-Effekt).
// Der Verlauf selbst bekommt KEINEN Touch-Listener (früher: 1-Pixel-Trick + blockierendes touchmove,
// das machte den Scroll-Start auf dem iPhone zäh). Das Gummiband verhindert jetzt CSS (overscroll-behavior).
function noPageDrag(el) {
  if (!el || el.dataset.nodrag) return; el.dataset.nodrag = 1;
  el.addEventListener('touchmove', (e) => {
    if (!document.body.classList.contains('chatmode') || document.body.classList.contains('sheet-open')) return;
    const t = e.target.closest?.('#chanMenu, textarea');
    if (!t || t.scrollHeight <= t.clientHeight) e.preventDefault();
  }, { passive: false });
}
noPageDrag(document.querySelector('header')); noPageDrag(document.getElementById('dock'));
// Beim Schreiben: untere Leiste ausblenden, Schreibfeld sitzt direkt über der Tastatur.
let typingT = 0;
document.addEventListener('focusin', (e) => { if (e.target.id === 'chatInput' && touchUI) { clearTimeout(typingT); document.body.classList.add('typing'); fitChat(); setTimeout(fitChat, 300); } });
document.addEventListener('focusout', (e) => { if (e.target.id === 'chatInput') typingT = setTimeout(() => { if (document.activeElement?.id === 'chatInput') return; document.body.classList.remove('typing'); fitChat(); setTimeout(fitChat, 350); }, 150); });

function renderDemoBar() {
  const bar = $('#demobar');
  if (!S.api.demo) { bar.hidden = true; return; }
  bar.hidden = false;
  S.api.profiles().then((ps) => {
    bar.innerHTML = `<span>Demo-Modus · Ansicht als</span>
      <select id="demoUser" aria-label="Ansicht als">${ps.map((p) => `<option value="${p.id}" ${p.id === S.me?.id ? 'selected' : ''}>${esc(p.name)} (${roleName(p.role)})</option>`).join('')}</select>`;
  });
}
const roleName = (r) => ({ admin: 'Admin', captain: 'Captain', player: 'Spieler' }[r] || r);

function initials(n) { const p = String(n || '?').replace(/\(.*?\)/g, '').split(/[ ,]+/).filter(Boolean); return ((p[0]?.[0] || '?') + (p[1]?.[0] || '')).toUpperCase(); }
function avatar(n, cls = '') { return `<span class="av ${cls}" aria-hidden="true">${esc(initials(n))}</span>`; }
// Ring mit Wert in der Mitte; share = gefüllter Anteil von 0 bis 1
function ring(share, label, cls = '') {
  const C = 2 * Math.PI * 23, f = Math.max(0, Math.min(1, share || 0));
  return `<span class="vring ${cls}"><svg viewBox="0 0 54 54" aria-hidden="true"><circle cx="27" cy="27" r="23"/>${f ? `<circle class="fg" cx="27" cy="27" r="23" stroke-dasharray="${(f * C).toFixed(1)} ${C.toFixed(1)}"/>` : ''}</svg><b>${label}</b></span>`;
}
// Leistungsklasse: 25 ist die schwächste (leer), 1 die stärkste (voll)
function lkRing(lk) { const v = parseFloat(String(lk ?? '').replace(',', '.')); return ring((25 - v) / 24, esc(lk || '–')); }
const firstLast = (n) => String(n).split(', ').reverse().join(' ');
// Saison-Karte: Siegesserie, die letzten Spiele als Karten, Verhältnis-Balken
function winStreak(hist) { let n = 0; for (let i = hist.length - 1; i >= 0 && hist[i].cls === 'win'; i--) n++; return n; }
function formCurve(hist) {
  if (!hist.length) return '';
  const n = hist.length, word = { win: 'Sieg', loss: 'Niederlage', d: 'Unentschieden' };
  return `<div class="fc-h"><b>Form</b><span>${n === 1 ? 'letztes Spiel' : `letzte ${n} Spiele`}</span></div>
    <div class="fgames" style="--n:${n}">${hist.map((h, i) => `<${h.m.report ? 'button' : 'div'} class="fg ${h.cls}${i === n - 1 ? ' last' : ''}"${h.m.report ? ` data-report="${esc(h.m.report)}" aria-label="${esc(shortTeam(h.opp).split('-')[0].split(' ').pop())} ${h.us}:${h.them} ${h.home ? 'HEIM' : 'AUSW.'}, ${word[h.cls]} am ${esc(h.m.date.slice(0, 10))}, Spielbericht öffnen"` : ''} title="${word[h.cls]} gegen ${esc(h.opp)}, ${esc(h.m.date.slice(0, 10))}">
      <span class="op">${esc(shortTeam(h.opp).split('-')[0].split(' ').pop())}</span> <b>${h.us}:${h.them}</b> <span class="fha">${h.home ? 'HEIM' : 'AUSW.'}</span></${h.m.report ? 'button' : 'div'}>`).join('')}</div>`;
}
const ratioBar = (parts) => (parts.some(([v]) => v > 0) ? `<span class="rbar">${parts.filter(([v]) => v > 0).map(([v, c]) => `<i class="${c}" style="flex:${v}"></i>`).join('')}</span>` : '');
function greeting() { const h = new Date().getHours(); return h < 11 ? 'Guten Morgen' : h < 18 ? 'Hallo' : 'Guten Abend'; }
function daysUntil(d) { const t = new Date(); t.setHours(0, 0, 0, 0); const x = new Date(d); x.setHours(0, 0, 0, 0); return Math.round((x - t) / 864e5); }
function rankRing(rank, total) {
  const pct = total > 1 ? (total - rank) / (total - 1) : 1, C = 2 * Math.PI * 34;
  return `<svg class="ring" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="34" class="ring-bg"/>
    <circle cx="40" cy="40" r="34" class="ring-fg" style="--dash:${(C * Math.max(pct, .04)).toFixed(1)};--c:${C.toFixed(1)}"/></svg>`;
}

// ---------- Mikrointeraktionen ----------
const buzz = (p = 8) => { try { navigator.vibrate?.(p); } catch {} };
function confetti(el) {
  const r = el.getBoundingClientRect(), cols = ['#f0a23b', '#ffc46b', '#1f9d6b', '#5fb4e6', '#00517e', '#ffffff'];
  for (let i = 0; i < 26; i++) {
    const c = document.createElement('i'); c.className = 'confetti';
    const a = Math.random() * Math.PI - Math.PI, d = 60 + Math.random() * 110;
    c.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;background:${cols[i % cols.length]};--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d + 60}px;--r:${Math.random() * 720 - 360}deg`;
    document.body.appendChild(c); setTimeout(() => c.remove(), 1000);
  }
}
function countUp(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  root.querySelectorAll('[data-count]').forEach((el) => {
    const target = el.textContent, nums = target.match(/\d+/g); if (!nums) return;
    const t0 = performance.now(), dur = 900;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); let i = 0;
      el.textContent = target.replace(/\d+/g, () => Math.round(+nums[i++] * e)); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
function applyTheme(t) {
  if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
}

function card(title, body, extra = '') { return `<section class="card ${extra}">${title ? `<h2>${title}</h2>` : ''}${body}</section>`; }

const POLL_RANK = { Ja: 0, Vielleicht: 1, Nein: 2 };
const pollKey = (o) => o === 'Ja' ? 'yes' : o === 'Nein' ? 'no' : 'maybe';
// Zusage-Ring: Anteile der Antworten als Ring, in der Mitte die Zahl der Zusagen
function pollRing(p, counts, opts) {
  const R = 36, C = 2 * Math.PI * R, total = p.votes.length, gap = 7;
  const segs = opts.filter((o) => counts[o].length);
  let off = 0;
  const arcs = segs.map((o) => { const len = counts[o].length / total * C, d = segs.length > 1 ? Math.max(len - gap, .1) : C;
    const a = `<circle class="pr-${pollKey(o)}" cx="43" cy="43" r="${R}" stroke="url(#pg-${pollKey(o)}-${p.id})" stroke-dasharray="${d.toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}"/>`; off += len; return a; }).join('');
  const grad = (k) => `<linearGradient id="pg-${k}-${p.id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="s1"/><stop offset="1" class="s2"/></linearGradient>`;
  return `<div class="pring" aria-label="${(counts.Ja || []).length} von ${total} Antworten sind Zusagen"><svg viewBox="0 0 86 86" aria-hidden="true"><defs class="pgs">${['yes', 'maybe', 'no'].map(grad).join('')}</defs>
    <circle class="pr-track" cx="43" cy="43" r="${R}"/>${arcs}</svg><div class="pr-k"><b>${(counts.Ja || []).length}</b><span>dabei</span></div></div>`;
}
// Löschen dürfen nur der Admin und wer die Umfrage selbst erstellt hat
const canDelPoll = (p) => S.me.role === 'admin' || (p.created_by && p.created_by === S.me.id);
function pollCard(p) {
  const counts = Object.fromEntries(p.options.map((o) => [o, p.votes.filter((v) => v.answer === o)]));
  const opts = [...p.options].sort((a, b) => (POLL_RANK[a] ?? 9) - (POLL_RANK[b] ?? 9));
  const mine = p.votes.find((v) => v.profile_id === S.me.id)?.answer;
  const canDel = canDelPoll(p), yes = counts.Ja || [];
  return `<div class="poll">
    <div class="pq">${esc(p.question)}</div>
    ${p.event_at ? `<div class="muted small">${fmt(p.event_at)}${p.auto ? ' · jeden Donnerstag' : ''}</div>` : ''}
    <div class="ptop">${pollRing(p, counts, opts)}
      <div class="vote">${opts.map((o) => `<button class="vbtn ${mine === o ? 'on' : ''} v-${pollKey(o)}" data-vote="${p.id}" data-answer="${esc(o)}"><i></i><span>${esc(o)}</span><b>${counts[o].length}</b></button>`).join('')}</div></div>
    <details class="who" data-pid="${p.id}"><summary><span class="avs">${yes.slice(0, 6).map((v) => avatar(v.name, 'sm')).join('')}${yes.length ? '' : '<span class="muted small">Noch keine Zusagen</span>'}</span><span class="wk">Wer kommt?</span></summary>
      ${opts.map((o) => `<div><span class="muted">${esc(o)}:</span> ${counts[o].map((v) => esc(v.name)).join(', ') || '–'}</div>`).join('')}
      ${canDel ? `<button class="link danger" data-delpoll="${p.id}">Umfrage löschen</button>` : ''}
    </details></div>`;
}

async function viewHome() {
  let html = `<div class="greet"><div class="muted small">${fmt(new Date(), false)}</div><h2 class="hello">${greeting()}, ${esc((S.me.name || '').split(' ')[0])}</h2></div>` + installHint() + pushHint();
  if (S.me.role === 'admin' && S.pending) html += `<button class="card newreg" data-tab="admin"><span class="nr-dot">${S.pending}</span><span><b>${S.pending === 1 ? 'Neue Anmeldung' : S.pending + ' neue Anmeldungen'}</b><span class="muted small">Tippe hier, um freizuschalten.</span></span><span class="pt-go">›</span></button>`;
  // Offene Umfrage (noch nicht abgestimmt) ganz oben, hervorgehoben, direkt abstimmbar
  // Alles gleichzeitig laden statt nacheinander -> Startseite erscheint schneller
  const [pT, pA, lineups, anns] = await Promise.all([S.api.polls(S.team), S.api.polls('alle'), S.api.lineups(S.team), S.api.announcements([S.team, 'alle'])]);
  // Gerade eben beantwortete Umfragen bleiben stehen (mit gewählter Antwort), statt sofort zu verschwinden
  const open = [...pT, ...pA].filter((p) => (!p.event_at || new Date(p.event_at) > new Date()) && (S.votedNow.has(p.id) || !(p.votes || []).some((v) => v.profile_id === S.me.id)))
    .sort((a, b) => new Date(a.event_at || a.created_at) - new Date(b.event_at || b.created_at));
  if (open.length) html += `<section class="card hotpoll"><div class="hp-top"><span class="hp-badge ${S.votedNow.has(open[0].id) ? 'done' : ''}"><i></i>${S.votedNow.has(open[0].id) ? 'Abgestimmt' : 'Offene Umfrage'}</span><span class="ctag ${open[0].team === 'alle' ? 'all' : open[0].team}">${open[0].team === 'alle' ? 'Herren 30 + 40' : TEAMS[open[0].team]}</span></div>${pollCard(open[0])}
    ${open.length > 1 ? `<button class="link hp-more" data-tab="chat" data-scope="alle">+ ${open.length - 1} weitere im Chat</button>` : ''}</section>`;
  const next = upcomingMatches()[0];
  if (next) {
    const lu = lineups.find((l) => l.match_date === next.date && l.published);
    const roster = lu ? await S.api.roster(S.team) : [];
    const days = daysUntil(parseDate(next.label));
    const tci = `<div class="crest"><span class="opp"><img class="cl" src="icons/logo-weiss.png" alt=""></span><span>TC Iffezheim</span></div>`;
    const opp = `<div class="crest"><span class="opp">${esc(initials(next.opponent.replace(/^(TC|TSG|TV|SV|TuS)\s+/, '').replace(/\s+\d+$/, '')))}</span><span>${esc(next.opponent)}</span></div>`;
    html += `<section class="board">
      <div class="board-top"><span class="pill">${next.home ? 'Heimspiel' : 'Auswärts'}</span><span class="cd">${days > 1 ? `in <b data-count>${days}</b> Tagen` : days === 1 ? '<b>Morgen</b>' : days === 0 ? '<b>Heute</b>' : ''}</span></div>
      <div class="board-vs">${next.home ? tci + '<div class="vsx">vs</div>' + opp : opp + '<div class="vsx">vs</div>' + tci}</div>
      <div class="board-when">${fmt(parseDate(next.label))}${next.sample ? ' · Beispiel' : ''}</div>
      ${lu ? `<div class="board-set"><div class="bs-h">Gesetzt</div><ol>${lu.players.map((id) => roster.find((r) => r.id === id)).filter(Boolean).sort((a, b) => a.rank - b.rank)
          .map((r) => `<li${r.profile_id === S.me.id ? ' class="me"' : ''}><span class="bs-n">${esc(r.name)}</span><span class="bs-lk">LK ${esc(r.lk)}</span></li>`).join('')}</ol>${lu.note ? `<p class="bs-note">${esc(lu.note)}</p>` : ''}</div>` : ''}
      <div class="board-lu"><span>${lu ? 'Aufstellung steht' : 'Aufstellung folgt'}</span><span class="board-btns">${next.sample ? '' : `<button class="board-btn ghost" data-opp="${esc(next.opponent)}">Gegner-Check</button>`}<button class="board-btn" data-go="team">Details</button></span></div>
    </section>`;
  } else {
    html += `<section class="board empty"><div class="board-top"><span class="pill">Nächstes Spiel</span></div><p>Der Spielplan für Sommer 2027 steht noch nicht fest. Sobald nuLiga die Termine hat, siehst du hier Gegner, Datum und Aufstellung.</p></section>`;
  }
  const g = group(), me = g?.table.find((r) => CLUB.test(r.team));
  if (me) {
    const hist = seasonHistory(g).slice(-5), streak = winStreak(hist);
    const pt = nums(me.points) || [0, 0], mt = nums(me.matches) || [0, 0];
    html += `<section class="card season"><div class="season-hd"><h2>Saison</h2>${streak >= 2 ? `<span class="streak">🔥 ${streak} Siege in Serie</span>` : ''}</div>
      <div class="season-row"><div class="rankwrap">${rankRing(me.rank, g.table.length)}<div class="rk"><b data-count>${me.rank}.</b><span>von ${g.table.length}</span></div></div>
      <div class="season-info"><div class="league">${esc(g.title[1] || '')}</div><div class="muted small">${esc(g.title[0] || '')}${S.data.teams[S.team].status === 'letzte Saison' ? ' · letzte Saison' : ''}</div></div></div>
      ${formCurve(hist)}
      <div class="stats"><button data-stats="points"><b data-count>${esc(me.points)}</b><span>Punkte</span>${ratioBar([[pt[0], 'bw'], [pt[1], 'bl']])}</button><button data-stats="games"><b data-count>${me.won}-${me.draw}-${me.lost}</b><span>Bilanz</span>${ratioBar([[me.won, 'bw'], [me.draw, 'bd'], [me.lost, 'bl']])}<span class="leg"><i class="w">${me.won} S</i><i class="d">${me.draw} U</i><i class="l">${me.lost} N</i></span></button><button data-stats="matches"><b data-count>${esc(me.matches)}</b><span>Matches</span>${ratioBar([[mt[0], 'bw'], [mt[1], 'bl']])}</button></div>
      <button class="link st-more" data-stats="points">Statistik ansehen ›</button></section>`;
  }
  const msgs = anns;
  if (msgs.length) html += card('Ankündigungen', msgs.map((m) => `<div class="notice">${avatar(m.name)}<div><div class="muted small">${esc(m.name)} · ${fmtShort(m.created_at)}</div><p>${esc(m.body)}</p></div></div>`).join(''));
  return html;
}

const pushOn = () => !S.api.demo && 'Notification' in window && Notification.permission === 'granted';
// Hinweis zum Einschalten der Benachrichtigungen, solange man noch nicht gefragt wurde
function pushHint() {
  if (S.api.demo || !('Notification' in window) || Notification.permission !== 'default') return '';
  if (!(matchMedia('(display-mode: standalone)').matches || navigator.standalone) && /iPhone|iPad|iPod/.test(navigator.userAgent)) return '';
  return `<section class="card install"><b>Benachrichtigungen einschalten?</b> Dann siehst du neue Chat-Nachrichten, Umfragen und Aufstellungen sofort auf dem Handy.
    <button class="btn fill sm" data-push style="margin-top:10px">Einschalten</button></section>`;
}
function installHint() {
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone || store.get('tci-hint', 0)) return '';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  return `<section class="card install"><button class="x" data-hint aria-label="Schließen">×</button><b>Als App aufs Handy:</b> ${ios
    ? 'In Safari auf <b>Teilen</b> tippen und <b>„Zum Home-Bildschirm“</b> wählen. Nur so kommen Push-Nachrichten an.'
    : 'Im Browser-Menü <b>„App installieren“</b> wählen.'} <button class="link" data-howto>So geht's ›</button></section>`;
}

function noGroup() {
  return card('', `<div class="empty"><img src="icons/logo.png" alt=""><p><b>${TEAMS[S.team]}: noch keine Gruppe</b></p>
    <p class="muted small">Die Mannschaft ist für Sommer 2027 gemeldet. Sobald der Verband die Gruppen veröffentlicht, erscheinen Tabelle und Spielplan hier automatisch.</p></div>`);
}

function viewLiga() {
  const g = group();
  const seg = `<div class="filter scope"><button class="chip ${S.ligaView === 'table' ? 'on' : ''}" data-liga="table">Tabelle</button><button class="chip ${S.ligaView === 'games' ? 'on' : ''}" data-liga="games">Spiele</button></div>`;
  if (!g) return seg + noGroup();
  const head = `<div class="league">${esc(g.title[1] || '')}</div><div class="muted small">${esc(g.title[0] || '')}${S.data.teams[S.team].status === 'letzte Saison' ? ' · letzte Saison' : ''}</div>`;
  if (S.ligaView === 'table') {
    const rows = g.table.map((r) => `<tr class="${CLUB.test(r.team) ? 'me' : ''} tap" data-opp="${esc(r.team)}"><td class="c">${r.rank}</td><td><button class="rowbtn" data-opp="${esc(r.team)}">${esc(r.team)}</button>${/Auf/i.test(r.marker) ? ' <span class="up">▲</span>' : /Ab/i.test(r.marker) ? ' <span class="down">▼</span>' : ''}</td>
      <td class="c">${r.played}</td><td class="c"><b>${esc(r.points)}</b></td><td class="c">${esc(r.matches)}</td></tr>`).join('');
    return seg + card('', head) + card('', `<table><tr><th class="c">#</th><th>Mannschaft</th><th class="c">Sp</th><th class="c">Pkt</th><th class="c">Matches</th></tr>${rows}</table>`) +
      `<p class="muted small center">Tippe auf eine Mannschaft für den Gegner-Check.</p><a class="btn" href="${esc(g.url)}" target="_blank" rel="noopener">Gruppe auf nuLiga öffnen</a>`;
  }
  const list = S.gamesFilter === 'tci' ? g.matches.filter((m) => CLUB.test(m.home) || CLUB.test(m.guest)) : g.matches;
  return seg + `<div class="filter sub"><button class="chip sm ${S.gamesFilter === 'tci' ? 'on' : ''}" data-filter="tci">Nur TCI</button><button class="chip sm ${S.gamesFilter === 'all' ? 'on' : ''}" data-filter="all">Ganze Gruppe</button></div>` +
    card('', list.map(matchRow).join(''));
}

function matchRow(m) {
  const o = outcome(m), ours = CLUB.test(m.home) || CLUB.test(m.guest);
  const lbl = o && ours ? `<span class="lbl">${o.cls === 'win' ? 'Sieg' : o.cls === 'loss' ? 'Niederlage' : 'Unentschieden'}</span>` : '';
  const c = (n) => (CLUB.test(n) ? 'tci' : '');
  return `<div class="match"><div class="when">${fmt(parseDate(m.date)) || esc(m.date)}</div>
    <div class="teams"><div class="${c(m.home)}"><span class="ha">H</span>${esc(m.home)}</div><div class="${c(m.guest)}"><span class="ha">G</span>${esc(m.guest)}</div></div>
    <div class="score">${o ? `<span class="badge ${ours ? o.cls : ''}">${esc(m.result)}</span>${lbl}` : '<span class="badge open">offen</span>'}
    ${m.report && o ? `<button class="replink" data-report="${esc(m.report)}">Spielbericht</button>` : ''}</div></div>`;
}

// ---------- Spielbericht als Blatt in der App ----------
// Demo: erfundene, aber in sich stimmige Spielberichte (gleiche Spieler über die Saison, passende Ergebnisse)
const DEMO_TCI = ['Muster, Max', 'Beispiel, Ben', 'Probe, Paul', 'Test, Tom', 'Demo, Dirk', 'Platz, Peter', 'Netz, Nico', 'Ball, Bernd'];
const DEMO_LAST = ['Becker', 'Schulz', 'Weber', 'Fischer', 'Wagner', 'Hofmann', 'Koch', 'Richter', 'Klein', 'Schröder', 'Neumann', 'Zimmermann', 'Krüger', 'Hartmann'];
const DEMO_FIRST = ['Jan', 'Tim', 'Felix', 'Moritz', 'David', 'Kai', 'Nils', 'Ole', 'Uwe', 'Rolf', 'Sven', 'Timo'];
const hashStr = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
function demoReport(m) {
  const r = nums(m.result) || [6, 3], total = r[0] + r[1];
  const nE = total <= 6 ? 4 : 6, nD = Math.max(0, total - nE);
  let seed = hashStr(m.report || m.date);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
  const mix = (a) => a.map((x) => [rnd(), x]).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
  const month = parseDate(m.date)?.getMonth() || 5;
  const squad = (team) => {
    const h = hashStr(team);
    return Array.from({ length: 8 }, (_, i) => ({ name: CLUB.test(team) ? DEMO_TCI[i] : `${DEMO_LAST[(h + i * 3) % DEMO_LAST.length]}, ${DEMO_FIRST[(h + i * 5) % DEMO_FIRST.length]}`,
      base: 9 + i * 1.2 + (CLUB.test(team) ? 0 : (h % 7) * 0.5) - (CLUB.test(team) ? (month - 4) * 0.15 : 0) }));
  };
  const pick = (team) => mix(squad(team)).slice(0, nE).sort((a, b) => a.base - b.base);
  const hs = pick(m.home), gs = pick(m.guest);
  const wins = mix([...Array(r[0]).fill(true), ...Array(r[1]).fill(false)]);
  const setsFor = (homeWins) => {
    const s = () => { const l = Math.floor(rnd() * 5); return l === 4 && rnd() < .5 ? [7, 5] : l === 5 ? [7, 6] : [6, l]; };
    const flip = (x) => (homeWins ? x : [x[1], x[0]]);
    const a = flip(s());
    if (rnd() < .65) return [a, flip(s())].map((x) => x.join(':'));
    const tb = [10, Math.floor(rnd() * 9)];
    const two = rnd() < .5 ? [a, flip(s()).reverse()] : [flip(s()).reverse(), a];
    return [...two, flip(tb)].map((x) => x.join(':'));
  };
  const lk = (p) => (p.base + rnd() * .3).toFixed(1).replace('.', ',');
  const games = [];
  for (let i = 0; i < nE + nD; i++) {
    const kind = i < nE ? 'Einzel' : 'Doppel', j = i - nE;
    const pair = (sq) => [sq[j % sq.length], sq[(j + 3) % sq.length]];
    const home = kind === 'Einzel' ? [{ name: hs[i].name, lk: lk(hs[i]) }] : pair(hs).map((p) => ({ name: p.name, lk: null }));
    const guest = kind === 'Einzel' ? [{ name: gs[i].name, lk: lk(gs[i]) }] : pair(gs).map((p) => ({ name: p.name, lk: null }));
    games.push({ kind, no: kind === 'Einzel' ? i + 1 : j + 1, home, guest, sets: setsFor(wins[i]), matches: wins[i] ? '1:0' : '0:1' });
  }
  return { demo: true, games, totals: { Gesamt: { matches: m.result, sets: m.sets, games: m.games } } };
}

// ------------------------------------------------------------------
// Statistik: Saisonverlauf, Bilanzen, Spieler, Gegner, Auszeichnungen
// ------------------------------------------------------------------
function nums(s) { const x = /^\s*(\d+)\s*:\s*(\d+)\s*$/.exec(s || ''); return x ? [+x[1], +x[2]] : null; }
const isOurs = (m) => CLUB.test(m.home) || CLUB.test(m.guest);
const fullName = (n) => String(n || '').replace(/^(.+), (.+)$/, '$2 $1');
const shortTeam = (n) => String(n || '').replace(/^(TC|TSG|TV|SV|TuS|TK)\s+/, '').replace(/\s+1$/, '');
const pct = (w, l) => (w + l ? Math.round(w / (w + l) * 100) : 0);
const lkNum = (s) => parseFloat(String(s || '').replace(',', '.'));
const lkFmt = (v) => v.toFixed(1).replace('.', ',');
const resCls = (a, b) => (a > b ? 'win' : a < b ? 'loss' : 'd');
// Knapp: höchstens ein Match Unterschied (bei 6 Matches auch 4:2/2:4 und 3:3)
const isClose = (a, b) => Math.abs(a - b) <= ((a + b) % 2 ? 1 : 2);
const meetingId = (url) => { try { return new URL(url).searchParams.get('meeting'); } catch { return null; } };

// Tabelle zu einem Stichtag aus den Ergebnissen nachrechnen (Punkte, dann Matches-, Sätze-, Spiele-Differenz)
function standings(g, upto) {
  const rows = Object.fromEntries(g.table.map((r) => [r.team, { team: r.team, p: 0, md: 0, sd: 0, gd: 0 }]));
  for (const m of g.matches) {
    const r = nums(m.result), d = parseDate(m.date);
    if (!r || (upto && d > upto)) continue;
    const s = nums(m.sets) || [0, 0], gm = nums(m.games) || [0, 0];
    [[m.home, 0], [m.guest, 1]].forEach(([team, i]) => {
      const x = rows[team] ||= { team, p: 0, md: 0, sd: 0, gd: 0 }, j = 1 - i;
      x.p += r[i] > r[j] ? 2 : r[i] === r[j] ? 1 : 0; x.md += r[i] - r[j]; x.sd += s[i] - s[j]; x.gd += gm[i] - gm[j];
    });
  }
  return Object.values(rows).sort((a, b) => b.p - a.p || b.md - a.md || b.sd - a.sd || b.gd - a.gd);
}
// Unsere gespielten Begegnungen in Reihenfolge, mit Punktestand und Tabellenplatz danach
function seasonHistory(g) {
  let pts = 0;
  return g.matches.filter((m) => isOurs(m) && nums(m.result) && parseDate(m.date)).sort((a, b) => parseDate(a.date) - parseDate(b.date)).map((m, i) => {
    const r = nums(m.result), home = CLUB.test(m.home), us = home ? r[0] : r[1], them = home ? r[1] : r[0];
    pts += us > them ? 2 : us === them ? 1 : 0;
    const end = parseDate(m.date); end.setHours(23, 59);
    const rank = standings(g, end).findIndex((x) => CLUB.test(x.team)) + 1;
    return { m, day: i + 1, home, us, them, pts, rank, opp: home ? m.guest : m.home, cls: resCls(us, them) };
  });
}

// Spielberichte der Gruppe (alle Begegnungen), einmal pro Mannschaft geladen
async function groupReports() {
  const g = group(), team = S.team; if (!g) return []; // Mannschaft merken: sie kann während des Ladens wechseln
  S.repCache ||= {};
  const c = S.repCache[team];
  if (c && Date.now() - c.t < 10 * 60e3) return c.list;
  let rows = [], loaded = true;
  try { rows = await S.api.reports(team); } catch { loaded = false; }
  const byId = new Map(rows.map((r) => [r.meeting_id, r.report]));
  const list = g.matches.filter((m) => m.report && nums(m.result)).map((m) => ({ m, rep: byId.get(meetingId(m.report)) })).filter((x) => x.rep);
  if (loaded) S.repCache[team] = { t: Date.now(), list };
  return list;
}
// Alle Einzel/Doppel einer Mannschaft aus ihrer Sicht (us = ihre Spieler, sets = ihre Sätze zuerst)
function teamGames(list, isTeam = (n) => CLUB.test(n)) {
  return list.filter(({ m }) => isTeam(m.home) || isTeam(m.guest)).flatMap(({ m, rep }) => {
    const h = isTeam(m.home);
    return (rep.games || []).map((g) => {
      const mm = nums(g.matches), sets = (g.sets || []).map(nums).filter(Boolean).map(([a, b]) => (h ? [a, b] : [b, a]));
      const won = mm ? (h ? mm[0] > mm[1] : mm[1] > mm[0]) : null;
      return { kind: g.kind, no: g.no, us: (h ? g.home : g.guest) || [], them: (h ? g.guest : g.home) || [], sets, won,
        tb: sets.length === 3 && Math.max(...sets[2]) >= 10, m, opp: h ? m.guest : m.home };
    });
  });
}
function playerStats(games) {
  const P = {};
  for (const g of games) for (const p of g.us) {
    const s = P[p.name] ||= { name: p.name, meets: new Set(), e: [0, 0], d: [0, 0], tb: [0, 0], sets: [0, 0], zero: 0, comeback: 0, lk: [], partners: {}, games: [] };
    s.meets.add(g.m.report || g.m.date); s.games.push(g);
    if (g.won == null) continue;
    (g.kind === 'Einzel' ? s.e : s.d)[g.won ? 0 : 1]++;
    if (g.tb) s.tb[g.won ? 0 : 1]++;
    g.sets.forEach(([a, b]) => { s.sets[a > b ? 0 : 1]++; if (a === 6 && b === 0) s.zero++; });
    if (g.won && g.sets.length === 3 && g.sets[0][0] < g.sets[0][1]) s.comeback++;
    if (g.kind === 'Einzel' && p.lk) s.lk.push({ date: parseDate(g.m.date), lk: lkNum(p.lk) });
    if (g.kind === 'Doppel') { const o = g.us.find((x) => x.name !== p.name); if (o) { const q = s.partners[o.name] ||= [0, 0]; q[g.won ? 0 : 1]++; } }
  }
  return Object.values(P).map((s) => { const w = s.e[0] + s.d[0], l = s.e[1] + s.d[1]; return { ...s, n: s.meets.size, w, l, q: pct(w, l) }; })
    .sort((a, b) => b.n - a.n || b.w - a.w || b.q - a.q || a.name.localeCompare(b.name));
}
function pairStats(games) {
  const D = {};
  for (const g of games) if (g.kind === 'Doppel' && g.us.length === 2 && g.won != null) {
    const k = g.us.map((p) => p.name).sort().join(' / '); const x = D[k] ||= { names: g.us.map((p) => p.name).sort(), w: 0, l: 0 }; x[g.won ? 'w' : 'l']++;
  }
  return Object.values(D).sort((a, b) => b.w - a.w || a.l - b.l);
}
function awards(ps, pairs) {
  const best = (arr, val, min = 1) => { const c = arr.filter((x) => val(x) >= min).sort((a, b) => val(b) - val(a)); return c.length ? c[0] : null; };
  const out = [];
  const most = best(ps, (p) => p.n); if (most) out.push(['🏃', 'Meiste Einsätze', most.name, `${most.n} Spieltage`]);
  const tb = best(ps, (p) => p.tb[0] * 10 - p.tb[1]); if (tb && tb.tb[0]) out.push(['🧊', 'Tiebreak-König', tb.name, `${tb.tb[0]} von ${tb.tb[0] + tb.tb[1]} Match-Tiebreaks gewonnen`]);
  const duo = pairs.find((d) => d.w >= 1); if (duo) out.push(['🤝', 'Doppel-Duo der Saison', duo.names.map(fullName).join(' & '), `${duo.w}:${duo.l} zusammen`]);
  const minE = Math.max(2, Math.min(3, ...ps.map((p) => p.e[0] + p.e[1]).filter((n) => n >= 2)));
  const ace = best(ps.filter((p) => p.e[0] + p.e[1] >= minE), (p) => pct(p.e[0], p.e[1]) * 100 + p.e[0]); if (ace && ace.e[0]) out.push(['🎯', 'Einzel-Ass', ace.name, `${ace.e[0]}:${ace.e[1]} im Einzel (${pct(ace.e[0], ace.e[1])} %)`]);
  const cb = best(ps, (p) => p.comeback); if (cb) out.push(['🔥', 'Comeback-Spezialist', cb.name, `${cb.comeback}× nach verlorenem 1. Satz gewonnen`]);
  const z = best(ps, (p) => p.zero); if (z) out.push(['🥯', 'Brillen-Verteiler', z.name, `${z.zero}× einen Satz 6:0 gewonnen`]);
  return out;
}

// ---------- Diagramm: Tabellenplatz nach jedem Spieltag ----------
function rankChart(hist, teams) {
  if (!hist.length) return '';
  const W = 320, H = 170, L = 30, R = 14, T = 14, B = 28;
  const x = (i) => (hist.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (hist.length - 1));
  const y = (r) => T + ((r - 1) * (H - T - B)) / Math.max(1, teams - 1);
  const grid = Array.from({ length: teams }, (_, i) => `<line x1="${L}" x2="${W - R}" y1="${y(i + 1)}" y2="${y(i + 1)}" class="cg${i === 0 ? ' top' : ''}"/><text x="${L - 8}" y="${y(i + 1) + 4}" class="cy">${i + 1}.</text>`).join('');
  const path = hist.map((h, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(h.rank).toFixed(1)}`).join(' ');
  const area = `${path} L${x(hist.length - 1).toFixed(1)},${H - B} L${x(0).toFixed(1)},${H - B} Z`;
  const dots = hist.map((h, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(h.rank).toFixed(1)}" r="6" class="cd ${h.cls}"/><text x="${x(i).toFixed(1)}" y="${H - 8}" class="cx">${h.day}</text>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Tabellenplatz nach jedem Spieltag">${grid}<path d="${area}" class="ca"/><path d="${path}" class="cl"/>${dots}</svg>
    <div class="chart-legend"><span><i class="f-win"></i>Sieg</span><span><i class="f-d"></i>Unentschieden</span><span><i class="f-loss"></i>Niederlage</span><span class="muted">unten: Spieltag</span></div>`;
}
function lkChart(pts) {
  if (pts.length < 2) return '';
  const W = 300, H = 90, P = 12, vals = pts.map((p) => p.lk), lo = Math.min(...vals), hi = Math.max(...vals), span = Math.max(.4, hi - lo);
  const x = (i) => P + (i * (W - 2 * P)) / (pts.length - 1), y = (v) => P + ((v - lo) / span) * (H - 2 * P); // kleinere LK = besser = oben
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.lk).toFixed(1)}`).join(' ');
  return `<svg class="chart lk" viewBox="0 0 ${W} ${H}" role="img" aria-label="LK-Verlauf"><path d="${path}" class="cl"/>${pts.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.lk).toFixed(1)}" r="4" class="cd lkd"/>`).join('')}</svg>`;
}
const bar = (w, l, labels = ['gewonnen', 'verloren']) => `<div class="wlbar"><i style="--w:${w + l ? (w / (w + l) * 100).toFixed(1) : 50}%"></i></div><div class="wlnums"><span><b>${w}</b> ${labels[0]}</span><span><b>${l}</b> ${labels[1]}</span></div>`;
const tile = (big, small, cls = '') => `<div class="st-tile ${cls}"><b>${big}</b><span>${small}</span></div>`;
const formDots = (cls) => `<div class="form">${cls.map((c) => `<i class="f-${c === 'draw' ? 'd' : c}" title="${c === 'win' ? 'Sieg' : c === 'loss' ? 'Niederlage' : 'Unentschieden'}">${c === 'win' ? 'S' : c === 'loss' ? 'N' : 'U'}</i>`).join('')}</div>`;

// ---------- Blatt „Saison-Statistik“ (Punkte · Spiele · Matches) ----------
async function openStats(tab) {
  const g = group(); if (!g) return;
  S.statTab = tab || S.statTab || 'points';
  const chips = [['points', 'Punkte'], ['games', 'Siege & Niederlagen'], ['matches', 'Matches']]
    .map(([k, n]) => `<button class="chip sm ${S.statTab === k ? 'on' : ''}" data-stats="${k}">${n}</button>`).join('');
  const html = `<h3 class="sheet-title">Saison-Statistik</h3><div class="muted small st-sub">${esc(g.title[1] || '')} · ${esc(g.title[0] || '')}</div>
    <div class="filter sub st-chips">${chips}</div><div id="statBody">${S.statTab === 'matches' ? '<div class="sk"><i></i><i></i></div><div class="sk"><i></i><i></i><i></i></div>' : ''}</div>`;
  const open = $('#statSheet');
  if (open) open.innerHTML = html; else showSheet(`<div id="statSheet">${html}</div>`);
  const body = $('#statBody'); if (!body) return;
  const tabNow = S.statTab;
  const out = tabNow === 'points' ? statsPoints(g) : tabNow === 'games' ? statsGames(g) : await statsMatches(g);
  if (S.statTab === tabNow && $('#statBody')) $('#statBody').innerHTML = out;
}
function statsPoints(g) {
  const hist = seasonHistory(g), me = g.table.find((r) => CLUB.test(r.team));
  if (!me || !hist.length) return '<p class="muted">Noch keine Spiele gespielt. Nach dem ersten Spieltag siehst du hier den Verlauf.</p>';
  const p = (r) => nums(r.points)?.[0] ?? 0, n = g.table.length, mine = p(me);
  const first = g.table[0], last = g.table[n - 1];
  const up = me.rank === 1 ? tile('Platz 1', 'Tabellenführer', 'good') : tile(`${p(first) - mine}`, `Punkte hinter Platz 1 (${esc(shortTeam(first.team))})`);
  const down = me.rank === n ? tile('Letzter', 'Tabellenende', 'bad') : tile(`+${mine - p(last)}`, `Punkte vor dem letzten Platz (${esc(shortTeam(last.team))})`);
  const best = Math.min(...hist.map((h) => h.rank)), worst = Math.max(...hist.map((h) => h.rank));
  const rest = (n - 1) * 2 - hist.length * 2; // noch mögliche Punkte (jeder spielt einmal gegen jeden)
  return `<div class="st-grid">${up}${down}${tile((mine / hist.length).toFixed(1).replace('.', ','), 'Punkte pro Spiel')}${tile(`${best}. / ${worst}.`, 'Bester / schlechtester Platz')}</div>
    <h4 class="st-h">Tabellenplatz nach jedem Spieltag</h4>${rankChart(hist, n)}
    <h4 class="st-h">Punkte-Verlauf</h4>
    <div class="st-list">${hist.map((h) => `<button class="st-row" data-report="${esc(h.m.report || '')}"><span class="st-day">${h.day}</span>
      <span class="st-opp"><b>${esc(shortTeam(h.opp))}</b><span class="muted small">${h.home ? 'Heim' : 'Auswärts'} · ${esc((h.m.date || '').slice(0, 6))}</span></span>
      <span class="badge sm ${h.cls === 'd' ? '' : h.cls}">${h.us}:${h.them}</span><span class="st-pts"><b>${h.pts}</b> Pkt · ${h.rank}.</span></button>`).join('')}</div>
    ${rest > 0 ? `<p class="muted small">Noch ${rest} Punkte zu vergeben.</p>` : ''}`;
}
function statsGames(g) {
  const hist = seasonHistory(g);
  if (!hist.length) return '<p class="muted">Noch keine Spiele gespielt.</p>';
  const rec = (hs) => ['win', 'd', 'loss'].map((c) => hs.filter((h) => h.cls === c).length);
  const [hw, hd, hl] = rec(hist.filter((h) => h.home)), [aw, ad, al] = rec(hist.filter((h) => !h.home));
  const diff = (h) => h.us - h.them;
  const bestW = hist.filter((h) => h.cls === 'win').sort((a, b) => diff(b) - diff(a))[0];
  const worstL = hist.filter((h) => h.cls === 'loss').sort((a, b) => diff(a) - diff(b))[0];
  const close = hist.filter((h) => isClose(h.us, h.them));
  const cw = close.filter((h) => h.cls === 'win').length, cl = close.filter((h) => h.cls === 'loss').length;
  let streak = 0, sc = null, longest = 0; for (const h of hist) { if (h.cls === 'win') { streak++; longest = Math.max(longest, streak); } else streak = 0; } sc = longest;
  const row = (h) => `<button class="st-row ${isClose(h.us, h.them) ? 'close' : ''}" data-report="${esc(h.m.report || '')}"><span class="st-day">${h.day}</span>
    <span class="st-opp"><b>${esc(shortTeam(h.opp))}</b><span class="muted small">${h.home ? 'Heim' : 'Auswärts'} · ${esc((h.m.date || '').slice(0, 6))}${isClose(h.us, h.them) ? ' · <em class="knapp">knapp</em>' : ''}${h === bestW ? ' · höchster Sieg' : h === worstL ? ' · höchste Niederlage' : ''}</span></span>
    <span class="badge sm ${h.cls === 'd' ? '' : h.cls}">${h.us}:${h.them}</span></button>`;
  return `<div class="st-grid">
      <div class="st-tile"><b>${hw}-${hd}-${hl}</b><span>Heim (S-U-N)</span></div>
      <div class="st-tile"><b>${aw}-${ad}-${al}</b><span>Auswärts (S-U-N)</span></div>
      ${tile(`${cw}:${cl}`, 'Knappe Spiele gewonnen : verloren')}${tile(sc, sc === 1 ? 'Sieg am Stück (bestes)' : 'Siege am Stück (beste Serie)')}</div>
    <h4 class="st-h">Form</h4>${formDots(hist.map((h) => (h.cls === 'd' ? 'draw' : h.cls)))}
    <h4 class="st-h">Alle Spiele</h4><div class="st-list">${hist.map(row).join('')}</div>
    <p class="muted small">Knapp heißt: höchstens ein Match Unterschied. Tippen öffnet den Spielbericht.</p>`;
}
async function statsMatches(g) {
  const hist = seasonHistory(g);
  if (!hist.length) return '<p class="muted">Noch keine Spiele gespielt.</p>';
  const games = teamGames(await groupReports());
  const sum = hist.reduce((a, h) => { const s = nums(h.m.sets), gm = nums(h.m.games); const i = h.home ? 0 : 1;
    if (s) { a.s[0] += s[i]; a.s[1] += s[1 - i]; } if (gm) { a.g[0] += gm[i]; a.g[1] += gm[1 - i]; } a.m[0] += h.us; a.m[1] += h.them; return a; }, { m: [0, 0], s: [0, 0], g: [0, 0] });
  let html = `<div class="st-grid three">${tile(`${sum.m[0]}:${sum.m[1]}`, 'Matches')}${tile(`${sum.s[0]}:${sum.s[1]}`, 'Sätze')}${tile(`${sum.g[0]}:${sum.g[1]}`, 'Spiele')}</div>`;
  if (!games.length) return html + `<p class="muted small">Die Einzel- und Doppel-Details kommen aus den Spielberichten. Sie werden 3x täglich von nuLiga geholt.</p>`;
  const wl = (arr) => [arr.filter((x) => x.won === true).length, arr.filter((x) => x.won === false).length];
  const E = games.filter((x) => x.kind === 'Einzel'), D = games.filter((x) => x.kind === 'Doppel');
  const tbs = games.filter((x) => x.tb), [tw, tl] = wl(tbs);
  const straight = games.filter((x) => x.won && x.sets.length === 2).length, three = games.filter((x) => x.won && x.sets.length === 3).length;
  const firstLost = games.filter((x) => x.sets.length >= 2 && x.sets[0][0] < x.sets[0][1]), [fw] = wl(firstLost);
  const pos = [...new Set(E.map((x) => x.no))].sort((a, b) => a - b).map((no) => { const [w, l] = wl(E.filter((x) => x.no === no)); return `<div class="pos"><span>${no}</span><div class="wlbar sm"><i style="--w:${w + l ? (w / (w + l) * 100) : 50}%"></i></div><b>${w}:${l}</b></div>`; }).join('');
  html += `<h4 class="st-h">Einzel</h4>${bar(...wl(E))}<h4 class="st-h">Doppel</h4>${bar(...wl(D))}
    <h4 class="st-h">Match-Tiebreak</h4>${tbs.length ? `<p class="st-p">In <b>${tbs.length}</b> von ${games.length} Matches ging es in den Match-Tiebreak.</p>${bar(tw, tl)}` : '<p class="muted small">Kein Match-Tiebreak in dieser Saison.</p>'}
    <div class="st-grid">${tile(straight, 'Siege in 2 Sätzen')}${tile(three, 'Siege über 3 Sätze')}${tile(`${fw} / ${firstLost.length}`, 'Nach verlorenem 1. Satz noch gewonnen')}${tile(`${pct(...wl(games))} %`, 'Siegquote aller Matches')}</div>
    <h4 class="st-h">Einzel nach Position</h4><div class="poslist">${pos}</div>
    <button class="btn" data-go="stats" style="margin-top:16px">Spieler-Statistik ansehen</button>`;
  return html;
}

// ---------- Spieler-Statistik (Team-Tab) ----------
async function viewPlayerStats(seg) {
  const g = group();
  if (!g) return seg + noGroup();
  const list = await groupReports();
  const games = teamGames(list), ps = playerStats(games), pairs = pairStats(games);
  const roster = await S.api.roster(S.team).catch(() => []);
  const myName = roster.find((r) => r.profile_id === S.me.id)?.name;
  if (!ps.length) return seg + card('Spieler-Statistik', `<p class="muted">Sobald Spielberichte da sind, siehst du hier für jeden Spieler Einsätze, Siege und Niederlagen. Sie werden 3x täglich von nuLiga geholt.</p>`);
  const aw = awards(ps, pairs);
  const head = `<div class="muted small">${esc(g.title[1] || '')} · ${esc(g.title[0] || '')}${S.data.teams[S.team].status === 'letzte Saison' ? ' · letzte Saison' : ''}${S.api.demo ? ' · Beispielnamen' : ''}</div>`;
  const rows = ps.map((p) => `<tr class="${p.name === myName ? 'me' : ''}" data-player="${esc(p.name)}"><td><div class="pl">${ring(p.q / 100, p.q + '%', 'sm')}<div><button class="rowbtn pn" data-player="${esc(p.name)}">${esc(fullName(p.name))}</button><div class="muted small">${p.n} ${p.n === 1 ? 'Einsatz' : 'Einsätze'}</div></div></div></td>
    <td class="c">${p.e[0]}:${p.e[1]}</td><td class="c">${p.d[0]}:${p.d[1]}</td></tr>`).join('');
  return seg + (aw.length ? card('Auszeichnungen der Saison', `<div class="awards">${aw.map(([ic, t, who, why]) => `<div class="award"><span class="aw-ic">${ic}</span><div><div class="aw-t">${esc(t)}</div><b>${esc(who.includes('&') ? who : fullName(who))}</b><div class="muted small">${esc(why)}</div></div></div>`).join('')}</div>`) : '') +
    card('Spieler-Statistik', head + `<table class="pstats"><tr><th>Spieler</th><th class="c">Einzel</th><th class="c">Doppel</th></tr>${rows}</table><p class="muted small">Der Ring zeigt die Siegquote. Tippe auf einen Namen für Details: Doppelpartner, LK-Verlauf und alle Spiele.</p>`) +
    (pairs.length ? card('Doppel-Paarungen', pairs.slice(0, 6).map((d) => `<div class="pair"><span>${d.names.map((n) => esc(fullName(n))).join(' & ')}</span><b>${d.w}:${d.l}</b></div>`).join('')) : '');
}
async function openPlayer(name) {
  const games = teamGames(await groupReports());
  const p = playerStats(games).find((x) => x.name === name); if (!p) return;
  const lk = p.lk.sort((a, b) => a.date - b.date);
  const lkTxt = lk.length ? (lk.length > 1 ? (() => { const d = lk[lk.length - 1].lk - lk[0].lk; return `LK ${lkFmt(lk[0].lk)} → ${lkFmt(lk[lk.length - 1].lk)} <span class="${d < 0 ? 'good' : d > 0 ? 'bad' : ''}">${d < 0 ? '(besser geworden)' : d > 0 ? '(etwas gestiegen)' : '(gleich geblieben)'}</span>`; })() : `LK ${lkFmt(lk[0].lk)}`) : '';
  const partners = Object.entries(p.partners).sort((a, b) => b[1][0] - a[1][0] || a[1][1] - b[1][1]);
  const gameRow = (g) => `<button class="st-row" data-report="${esc(g.m.report || '')}"><span class="st-day k">${g.kind === 'Einzel' ? 'E' : 'D'}${g.no}</span>
    <span class="st-opp"><b>${esc(shortTeam(g.opp))}</b><span class="muted small">${esc((g.m.date || '').slice(0, 6))} · gegen ${g.them.map((x) => esc(fullName(x.name))).join(' & ')}${g.kind === 'Doppel' ? ` · mit ${esc(fullName(g.us.find((x) => x.name !== name)?.name || ''))}` : ''}</span></span>
    <span class="sets">${g.sets.map(([a, b]) => `<i class="${a > b ? 'w' : 'l'}">${a}:${b}</i>`).join('')}</span><span class="badge sm ${g.won ? 'win' : g.won === false ? 'loss' : ''}">${g.won ? 'S' : g.won === false ? 'N' : '–'}</span></button>`;
  showSheet(`<div class="ph">${ring(p.q / 100, p.q + '%')}<div><h3 class="sheet-title">${esc(fullName(p.name))}</h3><div class="muted small">${p.n} ${p.n === 1 ? 'Einsatz' : 'Einsätze'} · Siegquote ${p.q} %</div></div></div>
    <div class="st-grid">${tile(`${p.e[0]}:${p.e[1]}`, 'Einzel')}${tile(`${p.d[0]}:${p.d[1]}`, 'Doppel')}${tile(`${p.sets[0]}:${p.sets[1]}`, 'Sätze')}${tile(`${p.tb[0]}:${p.tb[1]}`, 'Match-Tiebreaks')}</div>
    ${lk.length ? `<h4 class="st-h">LK-Verlauf</h4><p class="st-p">${lkTxt}</p>${lkChart(lk)}` : ''}
    ${partners.length ? `<h4 class="st-h">Doppelpartner</h4>${partners.map(([n, [w, l]], i) => `<div class="pair"><span>${i === 0 && w ? '⭐ ' : ''}${esc(fullName(n))}</span><b>${w}:${l}</b></div>`).join('')}` : ''}
    <h4 class="st-h">Alle Spiele</h4><div class="st-list">${p.games.sort((a, b) => parseDate(a.m.date) - parseDate(b.m.date)).map(gameRow).join('')}</div>`);
}

// ---------- Gegner-Check ----------
async function openOpponent(team) {
  const g = group(); if (!g) return;
  if (CLUB.test(team)) return openStats('points');
  const row = g.table.find((r) => r.team === team);
  const theirs = g.matches.filter((m) => m.home === team || m.guest === team);
  const played = theirs.filter((m) => nums(m.result)).sort((a, b) => parseDate(a.date) - parseDate(b.date));
  const res = (m) => { const r = nums(m.result), h = m.home === team; return resCls(h ? r[0] : r[1], h ? r[1] : r[0]); };
  const h2h = theirs.filter(isOurs);
  showSheet(`<div id="oppSheet"><h3 class="sheet-title">Gegner-Check: ${esc(team)}</h3>
    ${row ? `<div class="st-grid">${tile(`${row.rank}.`, `von ${g.table.length} in der Tabelle`)}${tile(esc(row.points), 'Punkte')}${tile(`${row.won}-${row.draw}-${row.lost}`, 'Siege · Unent. · Niederl.')}${tile(esc(row.matches), 'Matches')}</div>` : ''}
    ${played.length ? `<h4 class="st-h">Form</h4>${formDots(played.map(res).map((c) => (c === 'd' ? 'draw' : c)))}` : ''}
    <h4 class="st-h">Gegen uns</h4>${h2h.length ? h2h.map(matchRow).join('') : '<p class="muted small">In dieser Saison noch kein Duell.</p>'}
    <div id="oppPlayers"></div>
    <h4 class="st-h">Ihre Spiele</h4>${played.filter((m) => !isOurs(m)).map(matchRow).join('') || '<p class="muted small">Noch keine anderen Spiele.</p>'}</div>`);
  const box = $('#oppPlayers'); // nur dieses Blatt füllen, nicht ein inzwischen geöffnetes anderes
  const games = teamGames(await groupReports(), (n) => n === team);
  const ps = playerStats(games).filter((p) => p.lk.length);
  if (!box.isConnected || !ps.length) return;
  const top = ps.map((p) => ({ ...p, best: Math.min(...p.lk.map((x) => x.lk)) })).sort((a, b) => a.best - b.best).slice(0, 6);
  box.innerHTML = `<h4 class="st-h">Ihre stärksten Spieler</h4><div class="muted small" style="margin-bottom:6px">Nach bester LK in dieser Saison, mit Bilanz im Einzel.</div>` +
    top.map((p) => `<div class="pair"><span>${esc(fullName(p.name))} <em class="muted">LK ${lkFmt(p.best)}</em></span><b>${p.e[0]}:${p.e[1]}</b></div>`).join('');
}

async function openReport(url) {
  const m = allMatches().find((x) => x.report === url);
  if (!m) return;
  const id = new URL(url).searchParams.get('meeting');
  showSheet(`<div class="rep-head"><div class="rep-teams"><span class="${CLUB.test(m.home) ? 'tci' : ''}">${esc(m.home)}</span><b class="rep-score">${esc(m.result)}</b><span class="${CLUB.test(m.guest) ? 'tci' : ''}">${esc(m.guest)}</span></div>
    <div class="muted small">${fmt(parseDate(m.date))}</div></div><div id="repBody"><div class="sk"><i></i><i></i></div><div class="sk"><i></i><i></i><i></i></div></div>`);
  const body = $('#repBody'); // nur dieses Blatt füllen, nicht ein inzwischen geöffnetes anderes
  let rep = null;
  try { rep = await S.api.report(id, m); } catch { /* offline */ }
  if (!body.isConnected) return;
  if (!rep) { body.innerHTML = `<p class="muted">Der Spielbericht ist noch nicht geladen. Er wird 3x täglich von nuLiga geholt.</p><a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Auf nuLiga ansehen</a>`; return; }
  const names = (ps) => ps.map((p) => `<span>${esc(p.name.replace(/^(.+), (.+)$/, '$2 $1'))}${p.lk ? ` <em>LK ${esc(p.lk)}</em>` : ''}</span>`).join('');
  const block = (kind) => {
    const gs = rep.games.filter((g) => g.kind === kind); if (!gs.length) return '';
    const t = rep.totals?.[kind];
    return `<h3 class="rep-kind">${kind}${t ? `<span>${esc(t.matches)}</span>` : ''}</h3>` + gs.map((g) => {
      const hw = g.matches === '1:0';
      const sets = g.sets.map((x) => { const [h, a] = x.split(':').map(Number); return `<i class="${h > a ? 'h' : 'g'}">${esc(x)}</i>`; }).join('');
      return `<div class="rep-game"><div class="rep-no">${g.no}</div>
        <div class="rep-side ${hw ? 'won' : ''} ${CLUB.test(m.home) ? 'tci' : ''}">${names(g.home)}</div>
        <div class="rep-sets">${sets}</div>
        <div class="rep-side r ${!hw ? 'won' : ''} ${CLUB.test(m.guest) ? 'tci' : ''}">${names(g.guest)}</div></div>`;
    }).join('');
  };
  const tot = rep.totals?.Gesamt;
  body.innerHTML = block('Einzel') + block('Doppel') +
    (tot ? `<div class="rep-tot"><div><b>${esc(tot.matches || m.result)}</b>Matches</div><div><b>${esc(tot.sets || m.sets || '')}</b>Sätze</div><div><b>${esc(tot.games || m.games || '')}</b>Spiele</div></div>` : '') +
    (rep.demo ? '<p class="muted small">Demo: erfundene Namen. In der echten App stehen hier die Spieler aus nuLiga.</p>' : '') +
    `<a class="rep-src" href="${esc(url)}" target="_blank" rel="noopener">Quelle: nuLiga</a>`;
}
function allMatches() { return Object.values(S.data?.teams || {}).flatMap((t) => (t.groups || []).flatMap((g) => g.matches || [])); }
const BEHIND = 'header, #view, #dock, #demobar'; // alles hinter einem Blatt
function showSheet(html) {
  const had = !!$('#sheet'), from = had ? S.sheetFrom : document.activeElement;
  closeSheet(true);
  const el = document.createElement('div'); el.id = 'sheet';
  el.innerHTML = `<div class="sheet-bg" data-closesheet></div><div class="sheet" role="dialog" aria-modal="true"><div class="sheet-grab"></div><button class="sheet-x" data-closesheet aria-label="Schließen">✕</button>${html}</div>`;
  document.body.appendChild(el); document.body.classList.add('sheet-open');
  // Tastatur und Screenreader: ins Blatt springen, der Hintergrund ist solange gesperrt
  S.sheetFrom = from;
  document.querySelectorAll(BEHIND).forEach((x) => { x.inert = true; });
  const sh = el.querySelector('.sheet'), title = sh.querySelector('h3');
  sh.setAttribute('aria-label', title?.textContent.trim() || 'Details'); sh.tabIndex = -1; sh.focus({ preventScroll: true });
  requestAnimationFrame(() => el.classList.add('in'));
  // Android-Zurück-Taste / Wischgeste schließt das Blatt statt die App zu verlassen
  if (!had && !history.state?.sheet) history.pushState({ sheet: 1 }, '', location.hash);
  dragToClose(el.querySelector('.sheet'));
}
function closeSheet(keepHistory) {
  const el = $('#sheet'); if (!el) return;
  el.remove(); document.body.classList.remove('sheet-open');
  document.querySelectorAll(BEHIND).forEach((x) => { x.inert = false; });
  // Zurück zum Knopf, der das Blatt geöffnet hat (nicht in Textfelder, sonst springt am Handy die Tastatur auf)
  if (S.sheetFrom?.isConnected && !S.sheetFrom.matches('input, textarea, select')) S.sheetFrom.focus({ preventScroll: true });
  if (keepHistory !== true && history.state?.sheet) history.back();
}
window.addEventListener('popstate', () => { if ($('#sheet')) closeSheet(true); });
// Blatt nach unten ziehen zum Schließen (wie bei iOS)
function dragToClose(sh) {
  let y0 = null, dy = 0;
  sh.addEventListener('touchstart', (e) => { if (sh.scrollTop > 0 || e.target.closest('input, textarea, select')) return; y0 = e.touches[0].clientY; dy = 0; sh.style.transition = 'none'; }, { passive: true });
  const back = () => { y0 = null; dy = 0; sh.style.transition = ''; sh.style.transform = ''; };
  sh.addEventListener('touchmove', (e) => { if (y0 == null) return; if (sh.scrollTop > 0) return back(); dy = Math.max(0, e.touches[0].clientY - y0); if (dy > 0) sh.style.transform = `translateY(${dy}px)`; }, { passive: true });
  sh.addEventListener('touchend', () => {
    if (y0 == null) return; y0 = null; sh.style.transition = '';
    if (dy > 110) { sh.style.transform = 'translateY(100%)'; setTimeout(() => { if (sh.isConnected) closeSheet(); }, 220); } else sh.style.transform = '';
  });
  sh.addEventListener('touchcancel', back);
}
function chatScopes() { return [...(S.me.teams || []).filter((t) => TEAMS[t]), 'alle']; }
function chatScope() { if (!chatScopes().includes(S.chatTo)) S.chatTo = 'alle'; return S.chatTo; }
function scopeName(t) { return t === 'alle' ? 'alle' : TEAMS[t]; }
function pollFormHtml() {
  return `<h3 class="sheet-title">Neue Umfrage an ${esc(scopeName(chatScope()))}</h3>
    <form id="pollForm"><label>Frage<input id="pq" required maxlength="140" value="${esc(trainingQuestion())}" placeholder="z. B. Wer kann am Samstag?"></label>
    <label>Termin<input id="pd" type="datetime-local" value="${trainingLocal()}"></label>
    <p class="muted small">Vorausgefüllt mit dem nächsten Freitagstraining. Einfach ändern, wenn es um etwas anderes geht.</p><button class="btn fill">Umfrage senden</button></form>`;
}

// Chat-Verlauf (Nachrichten + Umfragen) als HTML. Eigene Funktion, damit neue Nachrichten
// nur die Liste auffrischen und das Schreibfeld (inkl. Tastatur) unberührt bleibt.
const seenChat = new Set();
let chatKeys = [];
function markSeen() { chatKeys.forEach((k) => seenChat.add(k)); }
function dayLabel(iso) {
  const d = new Date(iso), t = new Date(); t.setHours(0, 0, 0, 0);
  const x = new Date(d); x.setHours(0, 0, 0, 0); const diff = Math.round((t - x) / 864e5);
  if (diff === 0) return 'Heute'; if (diff === 1) return 'Gestern';
  if (diff < 7 && diff > 0) return d.toLocaleDateString('de-DE', { weekday: 'long' });
  return d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: d.getFullYear() === t.getFullYear() ? undefined : 'numeric' });
}
const hm = (iso) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
async function chatListHtml() {
  const sc = chatScope();
  // "An alle" zeigt den gesamten Verlauf: Alle + eigene Mannschaften. Nachrichten nur an eine Mannschaft tragen ein Etikett.
  const srcs = sc === 'alle' ? chatScopes() : [sc];
  const [msgs, polls] = await Promise.all([
    Promise.all(srcs.map((t) => S.api.messages(t))).then((a) => a.flat()),
    Promise.all(srcs.map((t) => S.api.polls(t))).then((a) => a.flat()),
  ]);
  const ctag = (t) => sc === 'alle' && t !== 'alle' ? `<span class="ctag ${t}">Nur ${TEAMS[t]}</span> ` : '';
  const items = [...msgs.map((m) => ({ k: 'm' + m.id, t: m.created_at, m })), ...polls.map((p) => ({ k: 'p' + p.id, t: p.created_at, p }))].sort((a, b) => new Date(a.t) - new Date(b.t));
  chatKeys = items.map((i) => i.k);
  if (items.length) (S.chatLatest ||= {})[sc] = items.at(-1).t;
  // Nur wirklich neu eingetroffene Nachrichten bekommen die Einblend-Animation (nicht beim Kanalwechsel)
  const anim = S.lastScope === sc; S.lastScope = sc;
  const fresh = (k) => (anim && seenChat.size && !seenChat.has(k) ? ' new' : '');
  let lastDay = '', prev = null;
  const out = items.map(({ k, m, p, t }) => {
    const day = new Date(t).toDateString();
    let sep = '';
    if (day !== lastDay) { sep = `<div class="daysep"><span>${esc(dayLabel(t))}</span></div>`; lastDay = day; prev = null; }
    if (p) { prev = null; return sep + `<div class="mrow prow${fresh(k)}"><div class="msg pmsg"><div class="meta">${ctag(p.team)}<b class="ptag">Umfrage</b> · ${esc(p.by)} · ${hm(p.created_at)}${canDelPoll(p) ? `<button class="link pdel" data-delpoll="${p.id}">löschen</button>` : ''}</div>${pollCard(p)}</div></div>`; }
    const mine = m.profile_id === S.me.id;
    // Folgenachrichten derselben Person innerhalb von 5 Minuten werden zusammengefasst (wie WhatsApp)
    const cont = prev && !m.announcement && !prev.announcement && prev.profile_id === m.profile_id && prev.team === m.team && new Date(m.created_at) - new Date(prev.created_at) < 5 * 60e3;
    prev = m;
    const canDel = mine || S.me.role === 'admin';
    const showAv = !mine && !m.announcement;
    msgIndex.set(m.id, { body: m.body, mine, canDel, reactions: m.reactions || [] });
    const rx = rxHtml(m.id, m.reactions);
    return sep + `<div class="mrow ${mine ? 'mine' : ''} ${m.announcement ? 'ann' : ''} ${cont ? 'cont' : ''}${rx ? ' hasrx' : ''}${fresh(k)}">${showAv ? (cont ? '<span class="avgap"></span>' : avatar(m.name, 'sm')) : ''}<div class="msg ${mine ? 'mine' : ''} ${m.announcement ? 'ann' : ''}" data-mid="${m.id}">
      ${(() => { const mi = cont ? '' : `${ctag(m.team)}${m.announcement ? '<b>📢 Ankündigung</b> · ' : ''}${mine && !m.announcement ? '' : esc(m.name)}`; return mi ? `<div class="meta">${mi}</div>` : ''; })()}
      <div class="body">${esc(m.body)}<span class="tm">${hm(m.created_at)}${canDel ? `<button class="link del" data-delmsg="${m.id}" aria-label="Nachricht löschen">löschen</button>` : ''}</span></div>${rx}</div></div>`;
  }).join('');
  const html = out || `<div class="chatempty"><b>Noch keine Nachrichten</b><span class="muted small">Schreib die erste Nachricht an ${esc(sc === 'alle' ? 'alle' : TEAMS[sc])}.</span></div>`;
  (S.chatCache ||= {})[sc] = html.replace(/ new"/g, '"').replace(/ new /g, ' ');
  return html;
}
// ---------- Emoji-Reaktionen (lang auf eine Nachricht drücken, wie bei WhatsApp) ----------
const RX = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🎾'];
const msgIndex = new Map(); // id -> { body, canDel, reactions } für Reaktionsleiste und Kopieren
function rxHtml(id, list) {
  if (!list?.length) return '';
  const counts = {}; list.forEach((r) => { counts[r.emoji] = (counts[r.emoji] || 0) + 1; });
  const em = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || RX.indexOf(a) - RX.indexOf(b)).slice(0, 3);
  const minev = list.some((r) => r.profile_id === S.me.id);
  return `<button class="rx${minev ? ' me' : ''}" data-rxlist="${id}" aria-label="Reaktionen ansehen">${em.map((e) => `<i>${e}</i>`).join('')}${list.length > 1 ? `<span>${list.length}</span>` : ''}</button>`;
}
// Sofort im Verlauf anzeigen, gespeichert wird im Hintergrund
function applyReaction(id, emoji) {
  const it = msgIndex.get(id); if (!it) return;
  it.reactions = it.reactions.filter((r) => r.profile_id !== S.me.id);
  if (emoji) it.reactions.push({ profile_id: S.me.id, emoji, name: S.me.name });
  chatShown = '';
  document.querySelectorAll(`#chatlist .msg[data-mid="${id}"]`).forEach((b) => {
    b.querySelector('.rx')?.remove();
    const h = rxHtml(id, it.reactions); if (h) b.insertAdjacentHTML('beforeend', h);
    b.closest('.mrow')?.classList.toggle('hasrx', !!h);
    const n = b.querySelector('.rx'); if (n && emoji) { n.classList.remove('bump'); void n.offsetWidth; n.classList.add('bump'); }
  });
}
async function react(id, emoji) {
  const it = msgIndex.get(id); if (!it) return;
  const cur = it.reactions.find((r) => r.profile_id === S.me.id)?.emoji;
  const next = cur === emoji ? null : emoji;
  applyReaction(id, next); buzz(next ? [8, 30, 12] : 8);
  try { await S.api.react(id, next); } catch (err) { applyReaction(id, cur || null); toast(errText(err)); return; }
  S.chatStale = true;
}
function safeTop() { const p = document.createElement('div'); p.style.cssText = 'position:fixed;top:0;height:env(safe-area-inset-top,0px);visibility:hidden'; document.body.appendChild(p); const h = p.offsetHeight; p.remove(); return h; }
function closeRxMenu() {
  const o = $('#rxMenu'); if (!o) return;
  o.classList.add('out'); setTimeout(() => o.remove(), 160);
}
function openRxMenu(bubble) {
  const id = +bubble.dataset.mid, it = msgIndex.get(id); if (!it || $('#rxMenu')) return;
  document.activeElement?.blur?.();
  const r = bubble.getBoundingClientRect(), mine = bubble.classList.contains('mine');
  const cur = it.reactions.find((x) => x.profile_id === S.me.id)?.emoji;
  const o = document.createElement('div'); o.id = 'rxMenu'; o.className = 'rxmenu';
  o.innerHTML = `<div class="rxback"></div>
    <div class="rxbar" role="menu">${RX.map((e, i) => `<button data-rxpick="${e}" class="${e === cur ? 'on' : ''}" style="--i:${i}" aria-label="Mit ${e} reagieren">${e}</button>`).join('')}</div>
    <div class="rxacts"><button data-rxcopy>Kopieren<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg></button>${it.canDel ? `<button data-rxdel class="danger">Löschen<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg></button>` : ''}</div>`;
  const clone = bubble.cloneNode(true); clone.classList.add('rxclone'); clone.removeAttribute('data-mid');
  clone.querySelectorAll('button').forEach((b) => b.remove());
  Object.assign(clone.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px' });
  o.insertBefore(clone, o.children[1]);
  document.body.appendChild(o);
  const bar = o.querySelector('.rxbar'), acts = o.querySelector('.rxacts');
  const W = innerWidth, H = innerHeight, top0 = safeTop() + 12;
  const place = (el, x) => { const w = el.offsetWidth; el.style.left = Math.max(8, Math.min(W - w - 8, mine ? x - w : x)) + 'px'; };
  const bh = bar.offsetHeight, ah = acts.offsetHeight;
  let barTop = r.top - bh - 10, actTop = r.bottom + 10;
  if (barTop < top0) barTop = top0;
  if (actTop + ah > H - 12) actTop = H - ah - 12;
  bar.style.top = barTop + 'px'; acts.style.top = actTop + 'px';
  place(bar, mine ? r.right : r.left); place(acts, mine ? r.right : r.left);
  bar.style.transformOrigin = (mine ? 'right' : 'left') + ' bottom';
  // Hintergrund schließt bei Berührung (nicht bei "click": der Finger vom langen Drücken wird gerade erst losgelassen)
  o.querySelector('.rxback').addEventListener('pointerdown', (e) => { e.preventDefault(); closeRxMenu(); });
  o.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    e.stopPropagation();
    if (b.dataset.rxpick) { closeRxMenu(); return react(id, b.dataset.rxpick); }
    if ('rxcopy' in b.dataset) { closeRxMenu(); try { await navigator.clipboard.writeText(it.body); toast('Kopiert'); } catch { toast('Kopieren nicht möglich'); } return; }
    if ('rxdel' in b.dataset) { closeRxMenu(); confirmSheet('Nachricht löschen?', 'Sie verschwindet für alle.', 'Ja, löschen', async () => { await S.api.deleteMessage(id); toast('Nachricht gelöscht'); }); }
  });
  buzz(12);
}
function rxListSheet(id) {
  const it = msgIndex.get(id); if (!it) return;
  const list = [...it.reactions].sort((a, b) => (b.profile_id === S.me.id) - (a.profile_id === S.me.id) || RX.indexOf(a.emoji) - RX.indexOf(b.emoji));
  const counts = {}; list.forEach((r) => { counts[r.emoji] = (counts[r.emoji] || 0) + 1; });
  showSheet(`<h3 class="sheet-title">${list.length} ${list.length === 1 ? 'Reaktion' : 'Reaktionen'}</h3>
    <div class="rxsum">${RX.filter((e) => counts[e]).map((e) => `<span>${e} <b>${counts[e]}</b></span>`).join('')}</div>
    <div class="rxwho">${list.map((r) => `<div class="rxp">${avatar(r.name, 'sm')}<span class="n">${r.profile_id === S.me.id ? 'Du' : esc(r.name)}</span>${r.profile_id === S.me.id ? `<button class="link" data-rxundo="${id}">entfernen</button>` : ''}<span class="e">${r.emoji}</span></div>`).join('')}</div>
    <button class="btn" data-closesheet>Schließen</button>`);
}
// Langes Drücken erkennen; bei Bewegung (Scrollen) abbrechen
let lpT = 0, lpX = 0, lpY = 0;
document.addEventListener('pointerdown', (e) => {
  const b = e.target.closest('#chatlist .msg[data-mid]'); clearTimeout(lpT);
  if (!b || e.button > 0 || e.target.closest('button, a')) return;
  lpX = e.clientX; lpY = e.clientY;
  lpT = setTimeout(() => openRxMenu(b), 420);
});
document.addEventListener('pointermove', (e) => { if (lpT && Math.hypot(e.clientX - lpX, e.clientY - lpY) > 8) { clearTimeout(lpT); lpT = 0; } });
['pointerup', 'pointercancel'].forEach((t) => document.addEventListener(t, () => { clearTimeout(lpT); lpT = 0; }));
document.addEventListener('scroll', () => { clearTimeout(lpT); lpT = 0; }, true);
// Rechtsklick am Computer bzw. Android-Kontextmenü öffnet dieselbe Leiste
document.addEventListener('contextmenu', (e) => {
  const b = e.target.closest('#chatlist .msg[data-mid]'); if (!b) return;
  e.preventDefault(); clearTimeout(lpT); lpT = 0; openRxMenu(b);
});

// Nur den Verlauf neu laden (z. B. bei neuen Nachrichten), Position und Schreibfeld bleiben erhalten
let chatSeq = 0, chatShown = ''; // chatShown = Verlauf, der gerade zu sehen ist
async function refreshChatList() {
  if (!$('#chatlist')) return;
  const seq = ++chatSeq, html = await chatListHtml();
  const l = $('#chatlist'); if (!l || S.tab !== 'chat' || seq !== chatSeq) return; // eine neuere Abfrage läuft schon
  const plain = S.chatCache[chatScope()], waiting = [...l.querySelectorAll('.mrow.pending')];
  if (plain === chatShown && !waiting.some((r) => r.dataset.sent)) { markSeen(); markRead(); return; } // nichts Neues: nichts anfassen
  // Nachrichten, die noch unterwegs sind, bleiben stehen (außer sie sind schon im neuen Verlauf)
  const arrived = chatKeys.filter((k) => k[0] === 'm' && !seenChat.has(k)).map((k) => msgIndex.get(+k.slice(1))).filter((m) => m?.mine).map((m) => m.body);
  const keep = waiting.filter((r) => { if (r.dataset.sent) return false; const i = arrived.indexOf(r.dataset.body); if (i >= 0) arrived.splice(i, 1); return i < 0; });
  const atBottom = l.scrollHeight - l.scrollTop - l.clientHeight < 80, top = l.scrollTop;
  const open = [...l.querySelectorAll('details[open][data-pid]')].map((d) => d.dataset.pid);
  l.innerHTML = html; keep.forEach((r) => { r.classList.remove('new'); l.append(r); });
  chatShown = plain; markSeen(); markRead();
  open.forEach((id) => l.querySelectorAll(`details[data-pid="${id}"]`).forEach((d) => { d.open = true; }));
  l.scrollTop = atBottom ? l.scrollHeight : top;
}

async function viewChat() {
  const sc = chatScope();
  const opts = chatScopes();
  const canAnn = hasRight(S.me, 'announce'), canPoll = hasRight(S.me, 'polls');
  if (!canAnn) S.ann = false;
  // Zuletzt gesehenen Verlauf sofort zeigen, frische Daten kommen im Hintergrund nach -> Chat öffnet ohne Wartezeit
  let list = S.chatCache?.[sc];
  if (list) S.chatStale = true; else list = await chatListHtml();
  const stat = (sc !== 'alle' ? `<span class="team">Nur ${TEAMS[sc]}</span>` : '') + (S.ann ? '<span class="ann">📢 Ankündigung</span>' : '');
  return `<section class="card chat">
    <div id="chatlist">${list}</div>
    <form id="chatForm" class="chatform wa">
      <div class="wastat" id="waStat">${stat}</div>
      <div class="wabar">${(opts.length > 1 || canAnn || canPoll) ? `<span class="chanpick"><button type="button" class="waplus ${sc !== 'alle' || S.ann ? 'act' : ''}" data-chanmenu="1" aria-label="Empfänger und Extras" aria-expanded="false">+</button>
        <div class="chanmenu" id="chanMenu" hidden>${opts.length > 1 ? '<div class="cm-h">Senden an</div>' + ['alle', ...opts.filter((t) => t !== 'alle')].map((t) => `<button type="button" class="${t === sc ? 'on' : ''}" data-chatto="${t}">${t === 'alle' ? 'Alle (Herren 30 + 40)' : 'Nur ' + TEAMS[t]}</button>`).join('') : ''}
        ${canAnn || canPoll ? '<div class="cm-h">Extras</div>' : ''}${canAnn ? `<label class="cm-ann"><input type="checkbox" id="annBox" ${S.ann ? 'checked' : ''}> 📢 Als Ankündigung senden</label>` : ''}${canPoll ? '<button type="button" data-newpoll="1">📊 Umfrage erstellen</button>' : ''}</div></span>` : ''}
        <textarea id="chatInput" rows="1" maxlength="2000" placeholder="Nachricht an ${sc === 'alle' ? 'alle' : TEAMS[sc]}">${esc(S.chatDraft || '')}</textarea>
        <button class="wasend" aria-label="Senden"><svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M3.4 20.4 21 12 3.4 3.6l-.01 6.53L15 12l-11.61 1.87z"/></svg></button></div></form></section>`;
}

async function viewTeam() {
  const seg = `<div class="filter scope"><button class="chip ${S.teamView === 'squad' ? 'on' : ''}" data-teamview="squad">Kader</button><button class="chip ${S.teamView === 'lineup' ? 'on' : ''}" data-teamview="lineup">Aufstellung</button><button class="chip ${S.teamView === 'stats' ? 'on' : ''}" data-teamview="stats">Statistik</button></div>`;
  if (S.teamView === 'stats') return viewPlayerStats(seg);
  // Beim An- und Abwählen von Spielern reicht der eben geladene Stand (kein Warten aufs Netz)
  const quick = S.pickOnly && S.luData?.team === S.team; S.pickOnly = false;
  const team = S.team, lineupTab = S.teamView === 'lineup';
  const [roster, lineups] = quick ? [S.luData.roster, S.luData.lineups] : await Promise.all([S.api.roster(team), lineupTab ? S.api.lineups(team) : []]);
  if (lineupTab) S.luData = { team, roster, lineups };
  if (!lineupTab) {
    const canEdit = hasRight(S.me, 'roster');
    const list = S.squadFilter === 'squad' ? roster.filter((r) => r.in_squad) : roster;
    const season = roster[0]?.season || '';
    return seg + card('', `<div class="muted small">Namentliche Meldung ${esc(season)} aus nuLiga (Badischer Tennisverband). ${S.api.demo ? 'Beispielnamen im Demo-Modus.' : ''}</div>
      <div class="filter sub"><button class="chip sm ${S.squadFilter === 'squad' ? 'on' : ''}" data-squad="squad">Aktueller Kader (${roster.filter((r) => r.in_squad).length})</button>
      <button class="chip sm ${S.squadFilter === 'all' ? 'on' : ''}" data-squad="all">Alle gemeldeten (${roster.length})</button></div>
      ${canEdit ? '<div class="note">Du darfst die Haken setzen: Wer einen Haken hat, gehört zum aktuellen Kader.</div>' : ''}
      <div class="roster" role="list">${list.map((r) => `<div class="ro ${r.in_squad ? '' : 'out'}" role="listitem">${lkRing(r.lk)}<div><b class="ro-n">${esc(firstLast(r.name))}</b>
        <div class="ro-s">Rang ${r.rank} · Jg. ${r.birth_year || '–'}${r.is_captain_nuliga ? ' · <span class="ro-c">Captain</span>' : ''}</div></div>
        ${canEdit ? `<input type="checkbox" class="big" data-squadid="${r.id}" ${r.in_squad ? 'checked' : ''} aria-label="${esc(firstLast(r.name))} im Kader">` : S.squadFilter === 'all' && r.in_squad ? '<span class="ro-k">Kader</span>' : ''}</div>`).join('')}</div>
      <p class="muted small">Die Zahl im Ring ist die Leistungsklasse (LK). Je voller der Ring, desto stärker.</p>`);
  }
  // Aufstellung
  const matches = upcomingMatches();
  const canEdit = hasRight(S.me, 'lineup');
  if (!matches.length) return seg + card('Aufstellung', '<p class="muted">Kein offener Spieltag. Sobald der Spielplan 2027 da ist, kann hier aufgestellt werden.</p>');
  const sel = S.lineupMatch && matches.find((m) => m.date === S.lineupMatch) || matches[0];
  const lu = lineups.find((l) => l.match_date === sel.date);
  const size = CFG.LINEUP_SIZE?.[S.team] || 4;
  // base = Stand, auf dem der Entwurf beruht. Ohne eigene Änderungen gilt immer der neueste Stand.
  const base = lu?.updated_at || null;
  if (!S.draft || S.draft.date !== sel.date || (!S.draft.dirty && S.draft.base !== base)) S.draft = { date: sel.date, players: [...(lu?.players || [])], note: lu?.note || '', base };
  S.draft.players = S.draft.players.filter((id) => roster.some((r) => r.id === id)); // nicht mehr gemeldete Spieler würden unsichtbar mitzählen
  const squad = roster.filter((r) => r.in_squad || S.draft.players.includes(r.id)); // Aufgestellte bleiben abwählbar, auch ohne Kader-Haken
  const chosen = S.draft.players.map((id) => roster.find((r) => r.id === id)).filter(Boolean).sort((a, b) => a.rank - b.rank);
  const tabs = `<div class="filter sub">${matches.map((m) => `<button class="chip sm ${m.date === sel.date ? 'on' : ''}" data-lmatch="${m.date}">${esc(m.label.slice(0, 6))} ${esc(m.opponent.replace(/^TC |^TSG |^TV /, '').slice(0, 14))}</button>`).join('')}</div>`;
  const headline = `<div class="muted small">${fmt(parseDate(sel.label))}${sel.sample ? ' · Beispiel-Spieltag' : ''}</div><div class="vs">${sel.home ? 'Heim' : 'Auswärts'} gegen <b>${esc(sel.opponent)}</b></div>`;
  if (!canEdit) {
    return seg + tabs + card('Aufstellung', headline + (lu?.published
      ? `<ol class="lineup">${lu.players.map((id) => roster.find((r) => r.id === id)).filter(Boolean).sort((a, b) => a.rank - b.rank).map((r) => `<li>${esc(r.name)} <span class="muted small">LK ${esc(r.lk)}</span></li>`).join('')}</ol>${lu.note ? `<p>${esc(lu.note)}</p>` : ''}`
      : '<p class="muted">Der Captain hat die Aufstellung noch nicht veröffentlicht.</p>'));
  }
  return seg + tabs + card('Aufstellung festlegen', headline + `
    <div class="note">${chosen.length}/${size} gewählt. Die Reihenfolge ergibt sich aus der nuLiga-Rangliste.${lu?.published ? ' <b>Veröffentlicht.</b>' : ''}</div>
    <ol class="lineup">${chosen.map((r) => `<li>${esc(r.name)} <span class="muted small">LK ${esc(r.lk)}</span></li>`).join('') || '<li class="muted">Noch niemand gewählt</li>'}</ol>
    ${squad.length ? '' : '<p class="muted small">Noch niemand im Kader. Setze zuerst unter „Kader“ die Haken, dann kannst du hier auswählen.</p>'}
    <div class="pick">${squad.map((r) => `<label class="check ${S.draft.players.includes(r.id) ? 'sel' : ''}"><input type="checkbox" data-pick="${r.id}" ${S.draft.players.includes(r.id) ? 'checked' : ''}> ${r.rank}. ${esc(r.name)}</label>`).join('')}</div>
    <label>Hinweis für die Mannschaft<input id="luNote" maxlength="200" value="${esc(S.draft.note)}" placeholder="z. B. Treffpunkt 8:45 Uhr an der Anlage"></label>
    <div class="row2"><button class="btn" data-savelu="0" ${lu?.published ? 'data-withdraw="1"' : ''}>${lu?.published ? 'Zurückziehen' : 'Entwurf speichern'}</button><button class="btn fill" data-savelu="1">Veröffentlichen + Push</button></div>`);
}

function trainingCard(tp) {
  const fr = new Date(tp.next_training + 'T18:00'), send = new Date(tp.next_training + 'T09:00Z'); send.setDate(send.getDate() - 1); // pg_cron: Donnerstag 9 Uhr UTC
  return `<label class="check"><input type="checkbox" data-trainpoll ${tp.active ? 'checked' : ''}> Jeden Donnerstag automatisch fragen</label>
    <p class="muted small">${tp.active ? `Nächste Umfrage: ${fmt(send)} für das Training am ${fmt(fr, false)}.` : 'Pausiert. Es geht keine Umfrage raus, bis du sie wieder einschaltest.'}
    ${tp.active && tp.skipped?.length ? `Fällt wegen Feiertag aus: ${tp.skipped.map((d) => fmt(new Date(d + 'T12:00'), false)).join(' und ')}.` : ''}</p>`;
}
async function viewAdmin() {
  if (S.me.role !== 'admin') return card('', '<p>Nur für Admins.</p>');
  const ps = await S.api.profiles();
  const pending = ps.filter((p) => !p.approved);
  const tp = await S.api.trainingPoll().catch(() => null);
  const teamsOf = (p) => (p.teams || []).map((t) => TEAMS[t]).filter(Boolean).join(', ') || 'keine Mannschaft';
  const row = (p) => `<details class="user" data-pid="u-${p.id}" ${p.approved ? '' : 'open'}>
    <summary>${avatar(p.name)}<span class="un"><b>${esc(p.name)}</b><span class="muted small">${roleName(p.role)} · ${teamsOf(p)}</span></span></summary>
    ${p.email ? `<div class="muted small uh">${esc(p.email)}</div>` : ''}
    ${!p.approved ? `<button class="btn fill sm" data-approve="${p.id}">Freischalten</button>` : ''}
    <label>Name<input data-uname="${p.id}" value="${esc(p.name)}" maxlength="60" autocomplete="off"></label>
    <div class="grid2">
      <label>Rolle<select data-role="${p.id}" ${p.id === S.me.id ? 'disabled' : ''}>${['player', 'captain', 'admin'].map((r) => `<option value="${r}" ${p.role === r ? 'selected' : ''}>${roleName(r)}</option>`).join('')}</select></label>
      <div><span class="lab">Mannschaften</span>${Object.entries(TEAMS).map(([id, n]) => `<label class="check"><input type="checkbox" data-uteam="${p.id}" value="${id}" ${(p.teams || []).includes(id) ? 'checked' : ''}> ${n}</label>`).join('')}</div>
    </div>
    ${p.role === 'player' ? `<div class="rights"><span class="lab">Zusätzliche Rechte</span>${RIGHTS.map(([k, n]) => `<label class="check"><input type="checkbox" data-right="${p.id}" value="${k}" ${p[k] ? 'checked' : ''}> ${n}</label>`).join('')}</div>`
      : `<div class="muted small">${p.role === 'admin' ? 'Admin: darf alles.' : 'Captain: darf Ankündigungen, Umfragen, Aufstellung und Kader.'}</div>`}
    ${!S.api.demo && p.id !== S.me.id ? `<button class="btn sm" data-resetpw="${p.id}" data-resetname="${esc(p.name)}">Passwort zurücksetzen</button><div class="muted small" id="pw-${p.id}"></div>` : ''}
    ${p.id !== S.me.id ? `<button class="link danger deluser" data-deluser="${p.id}" data-delname="${esc(p.name)}">${p.approved ? 'Aus der App entfernen' : 'Anmeldung ablehnen'}</button>` : ''}
  </details>`;
  return (pending.length ? card(`Neue Anmeldungen (${pending.length})`, pending.map(row).join('')) : '') + (tp ? card('Trainings-Umfrage', trainingCard(tp)) : '') +
    card('Rechte verwalten', `<p class="muted small">Hier legst du fest, wer was darf. Captains dürfen automatisch alles rund um ihre Mannschaft. Spielern kannst du einzelne Rechte geben. Tippe auf einen Namen zum Bearbeiten.</p>` +
      ps.filter((p) => p.approved).map(row).join(''));
}

function viewMe() {
  return card('Mein Profil', `<p><b>${esc(S.me.name)}</b></p>
    <p class="muted small">Rolle: ${roleName(S.me.role)} · Mannschaften: ${(S.me.teams || []).map((t) => TEAMS[t]).join(', ') || '–'}</p>
    <p class="muted small">${S.me.role === 'admin' ? 'Namen änderst du unter „Rechte“.' : 'Den Namen kann nur der Admin ändern.'}</p>
    <button class="link plink" data-privacy>Datenschutz</button>`) +
    (S.api.demo ? '' : card('Passwort ändern', `<form id="pwForm"><label>Neues Passwort<input id="np" name="new-password" type="password" minlength="8" placeholder="mindestens 8 Zeichen" required autocomplete="new-password"></label><button class="btn">Speichern</button></form>`)) +
    card('Darstellung', `<div class="themes">${[['auto', 'Automatisch', '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'],
      ['light', 'Hell', '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'],
      ['dark', 'Dunkel', '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>']].map(([k, n, p]) =>
      `<button data-theme="${k}" class="${(store.get('tci-theme', 'auto')) === k ? 'on' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${p}</svg>${n}</button>`).join('')}</div>`) +
    card('Push-Nachrichten', `<p class="muted small">Benachrichtigung bei neuen Chat-Nachrichten, Umfragen (z. B. Donnerstag fürs Freitagstraining), Ankündigungen und Aufstellungen.
      Auf dem iPhone geht das nur, wenn die App über „Zum Home-Bildschirm“ installiert ist (ab iOS 16.4).</p>
      ${pushOn() ? '<div class="note ok">✓ Auf diesem Gerät eingeschaltet.</div><button class="btn" data-push>Erneut verbinden</button>' : '<button class="btn fill" data-push>Push-Nachrichten aktivieren</button>'}`) +
    gameCard('Pausenspiel', 'Zieh mit dem Schleppnetz den ganzen Sandplatz glatt.') +
    (S.api.demo ? card('Demo', '<button class="btn" data-resetdemo>Demo-Daten zurücksetzen</button>') : card('', '<button class="btn" data-logout>Abmelden</button>'));
}

function viewLogin(mode) {
  // Wer auf diesem Gerät noch nie angemeldet war, sieht zuerst "Registrieren"
  if (!mode) mode = store.get('tci-known', false) ? 'login' : 'register';
  const reg = mode === 'register';
  return `<section class="card login"><div class="lhero"></div><img src="icons/logo.png" alt="TC Iffezheim">
    <p class="lwelcome">${reg ? 'Willkommen! Lege dir einmalig einen Zugang an. Danach meldest du dich nur noch mit E-Mail und Passwort an.' : 'Schön, dass du da bist.'}</p>
    <div class="filter scope lmode"><button type="button" class="chip ${reg ? 'on' : ''}" data-loginmode="register">Neu registrieren</button><button type="button" class="chip ${reg ? '' : 'on'}" data-loginmode="login">Anmelden</button></div>
    <form id="${reg ? 'registerForm' : 'pwLoginForm'}" autocomplete="on">
      ${reg ? '<label>Name<input id="ln" name="name" required maxlength="60" autocomplete="name" autocapitalize="words" autocorrect="off" spellcheck="false" placeholder="Vorname Nachname"></label>' : ''}
      <label>E-Mail<input id="le" name="email" type="email" inputmode="email" required autocomplete="${reg ? 'email' : 'username'}" autocapitalize="off" autocorrect="off" spellcheck="false" value="${esc(store.get('tci-email', ''))}"></label>
      <label>Passwort<input id="lp" name="password" type="password" required ${reg ? 'minlength="8" placeholder="mindestens 8 Zeichen"' : ''} autocomplete="${reg ? 'new-password' : 'current-password'}"></label>
      ${reg && 'Notification' in window ? '<label class="check pushok"><input type="checkbox" id="lpush" checked> Benachrichtigungen erlauben (neue Nachrichten, Umfragen, Aufstellung)</label>' : ''}
      <button class="btn fill">${reg ? 'Registrieren' : 'Anmelden'}</button></form>
    <p class="muted small">${reg ? 'Nach dem Registrieren schaltet dich der Admin frei. Danach siehst du alles.'
      : 'Passwort vergessen? Der Admin kann es zurücksetzen.'}</p>
    <p class="small"><button type="button" class="link plink" data-privacy>Datenschutz</button></p></section>`;
}
// Datenschutzhinweise (Art. 13 und 14 DSGVO). Kontakt steht in config.js unter PRIVACY.
function openPrivacy() {
  const c = CFG.PRIVACY || {};
  const sec = (t, html) => `<h4>${t}</h4>${html}`, ul = (a) => `<ul>${a.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  showSheet(`<div class="privacy"><h3 class="sheet-title">Datenschutz</h3>
    ${sec('Wer ist verantwortlich?', `<p>${esc(c.name || '[Name]')}<br>${esc(c.address || '[Anschrift]')}<br>E-Mail: ${c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : '[E-Mail]'}</p>`)}
    ${sec('Welche Daten nutzt die App und wofür?', ul([
      '<b>Zugang:</b> Name, E-Mail, Passwort (nur verschlüsselt gespeichert), Mannschaft und Rechte. Damit meldest du dich an.',
      '<b>Mannschaft:</b> Chat-Nachrichten, Reaktionen, Antworten auf Umfragen und Aufstellungen. Damit organisieren wir Training und Spiele.',
      '<b>Von nuLiga</b> (Portal des Tennisverbands): Name, Geburtsjahr, Leistungsklasse, Rang und Spielergebnisse der gemeldeten Spieler, auch von Gegnern.',
      '<b>Push-Nachrichten:</b> eine Geräte-Adresse, nur wenn du Push einschaltest.',
      '<b>Technik:</b> Beim Aufruf fallen bei den Anbietern IP-Adresse, Zeitpunkt und Gerätetyp an, damit die App ausgeliefert und geschützt werden kann.']))}
    ${sec('Auf welcher Grundlage?', '<p>Zugang, Mannschaft, nuLiga und Technik: berechtigtes Interesse an der Organisation der Mannschaften und am sicheren Betrieb (Art. 6 Abs. 1 f DSGVO). Push: deine Einwilligung (Art. 6 Abs. 1 a DSGVO). Du kannst sie jederzeit in den Einstellungen deines Geräts zurücknehmen.</p>')}
    ${sec('Wer sieht die Daten?', '<p>Freigeschaltete Mitglieder sehen Namen, Kader und Aufstellungen. Den Chat und die Umfragen sieht nur die jeweilige Mannschaft. Deine E-Mail sehen nur du und der Admin. Der Admin sieht alle Chats.</p>')}
    ${sec('Welche Anbieter sind beteiligt?', ul([
      '<b>Supabase</b>: Datenbank und Anmeldung, gespeichert in Frankfurt.',
      '<b>GitHub</b> (USA): liefert die App-Seite aus.',
      '<b>Brevo</b> (Frankreich): verschickt die E-Mail zur Bestätigung deiner Adresse.',
      '<b>Apple, Google, Mozilla oder Microsoft</b>: stellen Push-Nachrichten zu, je nach Gerät. Der Inhalt ist dabei verschlüsselt.']) +
      '<p>Dabei können Daten in die USA gelangen.</p>')}
    ${sec('Wie lange?', '<p>Bis dein Zugang gelöscht wird. Dann verschwinden Name, E-Mail, Stimmen, Reaktionen und Push-Adresse. Chat-Nachrichten bleiben ohne deinen Namen stehen, einzelne kannst du vorher selbst löschen. Daten aus nuLiga werden davon getrennt gespeichert.</p>')}
    ${sec('Auf deinem Gerät', '<p>Die App speichert Anmeldung, Einstellungen und den letzten Stand auf dem Gerät, damit sie auch ohne Netz startet. Es gibt keine Werbung und keine Auswertung deines Verhaltens.</p>')}
    ${sec('Deine Rechte', '<p>Du kannst Auskunft, Berichtigung, Löschung, Einschränkung und Herausgabe deiner Daten verlangen und der Nutzung widersprechen. Eine Nachricht an die Adresse oben genügt. Beschweren kannst du dich bei einer Datenschutz-Aufsicht, zum Beispiel beim Landesbeauftragten für den Datenschutz und die Informationsfreiheit Rheinland-Pfalz.</p><p>Ohne Name, E-Mail und Passwort ist kein Zugang möglich. Die Angaben sind freiwillig.</p>')}
    <p class="muted small">Stand: Dezember 2026</p></div>`);
}
function viewForcePw() {
  return card('Neues Passwort festlegen', `<p>Du hast dich mit einem vorläufigen Passwort vom Admin angemeldet. Bitte lege jetzt dein eigenes Passwort fest.</p>
    <form id="forcePwForm"><label>Neues Passwort<input id="fp" name="new-password" type="password" minlength="8" placeholder="mindestens 8 Zeichen" required autocomplete="new-password"></label><button class="btn fill">Speichern</button></form>`);
}
function viewCheckMail(email) {
  return `<section class="card login"><img src="icons/logo.png" alt="TC Iffezheim">
    <h3 class="center">Fast geschafft – schau in dein Postfach 📬</h3>
    <p>Wir haben dir eine E-Mail an <b>${esc(email)}</b> geschickt. Tippe dort auf <b>„E-Mail bestätigen“</b>, dann landest du direkt angemeldet in der App.</p>
    ${STANDALONE && IOS ? '<div class="note">Der Link öffnet sich in Safari. Komm danach hierher zurück und melde dich einmal mit E-Mail und Passwort an.</div>' : ''}
    <p class="muted small">Keine Mail da? Schau bitte auch im Spam-Ordner nach. Absender ist „TCI Mannschafts-App“.</p>
    <button class="btn" data-resend="${esc(email)}">Mail nochmal senden</button>
    <button class="btn" data-loginmode="login">Schon bestätigt? Anmelden</button></section>`;
}
// Kurzanleitung: App auf den Home-Bildschirm legen (iPhone / Android)
function installGuide(os) {
  const ios = os === 'ios';
  const tabs = `<div class="filter scope"><button class="chip ${ios ? 'on' : ''}" data-guide="ios">iPhone</button><button class="chip ${ios ? '' : 'on'}" data-guide="android">Android</button></div>`;
  const steps = ios ? `<ol class="steps">
      <li>Diese Seite in <b>Safari</b> öffnen.</li>
      <li>Unten auf <b>Teilen</b> tippen (Quadrat mit Pfeil nach oben ⬆️).</li>
      <li>Nach unten wischen und <b>„Zum Home-Bildschirm“</b> wählen, dann <b>„Hinzufügen“</b>.</li>
      <li>Die App ab jetzt über das neue <b>TCI-Symbol</b> öffnen und dort einmal mit E-Mail und Passwort anmelden.</li></ol>
      <p class="muted small">Nur so bekommst du auf dem iPhone Push-Nachrichten (ab iOS 16.4).</p>`
    : `<button class="btn fill" data-installnow ${installEvt ? '' : 'hidden'}>Jetzt installieren</button><ol class="steps">
      <li>Diese Seite in <b>Chrome</b> öffnen.</li>
      <li>Oben rechts auf das <b>Menü ⋮</b> tippen.</li>
      <li><b>„App installieren“</b> oder <b>„Zum Startbildschirm hinzufügen“</b> wählen.</li>
      <li>Die App ab jetzt über das neue <b>TCI-Symbol</b> öffnen.</li></ol>`;
  return `<div id="guide">${tabs}${steps}</div>`;
}
function welcomeSheet() {
  const first = esc((S.me?.name || '').split(' ')[0]);
  const ok = AUTH_TYPE === 'recovery' ? '' : `<p>✅ Deine E-Mail ist bestätigt und du bist angemeldet.${S.me && !S.me.approved ? ' Der Admin schaltet dich gleich frei.' : ''}</p>`;
  showSheet(`<h3 class="sheet-title">Herzlich willkommen${first ? ', ' + first : ''}! 🎾</h3>${ok}
    ${STANDALONE ? '' : `<p><b>Tipp: Leg dir die App auf den Home-Bildschirm.</b> Dann startet sie wie eine richtige App, ganz ohne App Store.</p>${installGuide(IOS ? 'ios' : 'android')}`}
    <button class="btn" data-closesheet>Los geht's</button>`);
}
// Pausenspiel (spiel.js): bildschirmfüllend, nutzt aber das normale Blatt (Zurück-Taste, Escape, kein Neuladen mittendrin)
function openGame() {
  showSheet('<div id="spiel"></div>'); $('#sheet').classList.add('full'); $('.sheet').setAttribute('aria-label', 'Platz abziehen');
  window.TCISpiel.open($('#spiel'), store);
}
function gameCard(title, text) {
  const n = store.get('tci-spiel', null)?.lv || 1;
  return card(title, `<p>${text}</p><button class="btn" data-game>${n > 1 ? `Weiter bei Platz ${n}` : 'Platz abziehen'}</button>`);
}
function viewPending() {
  return card('Fast geschafft', `<p>Hallo ${esc(S.me.name || '')}, dein Zugang muss noch vom Admin freigeschaltet werden. Sobald das passiert ist, siehst du hier alles.</p>
    <button class="btn fill" data-recheck>Schon freigeschaltet? Neu laden</button><button class="btn" data-logout>Abmelden</button>`) +
    gameCard('Solange du wartest', 'Der Sandplatz muss noch abgezogen werden. Hilfst du mit?');
}

// ------------------------------------------------------------------
// Ereignisse
// ------------------------------------------------------------------
// Chat-Kanal: Tippen auf den Empfänger-Knopf öffnet die Auswahl
function chatStat() {
  const st = $('#waStat'); if (!st) return;
  const sc = chatScope();
  st.innerHTML = (sc !== 'alle' ? `<span class="team">Nur ${TEAMS[sc]}</span>` : '') + (S.ann ? '<span class="ann">📢 Ankündigung</span>' : '');
  $('.waplus')?.classList.toggle('act', S.ann || sc !== 'alle');
}
function toggleChanMenu(show) {
  const m = $('#chanMenu'); if (!m) return;
  m.hidden = show === undefined ? !m.hidden : !show;
  $('.waplus')?.setAttribute('aria-expanded', String(!m.hidden));
}
document.addEventListener('change', (e) => { if (e.target.id === 'annBox') { S.ann = e.target.checked; buzz(6); toast(S.ann ? '📢 Wird als Ankündigung gesendet' : 'Normale Nachricht'); chatStat(); toggleChanMenu(false); fitChat(); } });
// Sicherheitsabfrage als Blatt (statt sofort zu löschen)
function confirmSheet(title, text, okLabel, onOk) {
  S.onConfirm = onOk;
  showSheet(`<h3 class="sheet-title">${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}
    <button class="btn fill danger" data-confirmok="1">${esc(okLabel)}</button><button class="btn" data-closesheet>Abbrechen</button>`);
}
document.addEventListener('click', async (e) => {
  if (e.target.closest('[data-chanmenu]')) { e.preventDefault(); toggleChanMenu(); buzz(8); return; }
  if (!e.target.closest('#chanMenu')) { const m = $('#chanMenu'); if (m && !m.hidden) toggleChanMenu(false); }
  const b = e.target.closest('button, [data-hint], [data-loginmode], [data-closesheet], [data-opp], [data-player]'); if (!b) return;
  const d = b.dataset;
  if (d.tab || d.team || d.liga || d.teamview) buzz(6);
  try {
    if (d.team) { if (d.team === S.team) return; S.team = d.team; store.set('tci-team', S.team); S.draft = null; S.lineupMatch = null; return render(); }
    let go = d.go;
    if (go === 'team') S.teamView = 'lineup';
    if (go === 'stats') { closeSheet(true); S.teamView = 'stats'; go = 'team'; }
    if (d.tab || go) {
      const t = d.tab || go;
      if (d.scope) S.chatTo = d.scope;
      const st = $('#sheet') ? history.state : null;
      // Nochmal auf den aktiven Tab tippen: nach oben scrollen (wie bei iOS)
      if (t === S.tab && !d.scope && !go) { window.scrollTo({ top: 0, behavior: 'smooth' }); const l = $('#chatlist'); if (l) l.scrollTop = l.scrollHeight; return; }
      S.tab = t; store.set('tci-tab', S.tab); history.replaceState(st, '', '#' + S.tab); window.scrollTo(0, 0); return render();
    }
    if (d.liga) { S.ligaView = d.liga; return render(); }
    if (d.filter) { S.gamesFilter = d.filter; return render(); }
    if (d.teamview) { S.teamView = d.teamview; return render(); }
    if (d.squad) { S.squadFilter = d.squad; return render(); }
    if (d.lmatch) { S.lineupMatch = d.lmatch; S.draft = null; return render(); }
    if ('hint' in d) { store.set('tci-hint', 1); b.closest('.install').remove(); return; }
    if (d.guide) { $('#guide').outerHTML = installGuide(d.guide); return; }
    if ('howto' in d) { showSheet(`<h3 class="sheet-title">App auf den Home-Bildschirm</h3>${installGuide(IOS ? 'ios' : 'android')}<button class="btn" data-closesheet>Fertig</button>`); return; }
    if ('installnow' in d) { if (installEvt) { installEvt.prompt(); const c = await installEvt.userChoice; installEvt = null; if (c.outcome === 'accepted') { closeSheet(); toast('App wird installiert'); } } return; }
    if (d.resend) { b.disabled = true; try { await S.api.resendSignup(d.resend); } catch (err) { b.disabled = false; throw err; } toast('Mail ist nochmal unterwegs'); return; }
    if (d.vote) {
      buzz(d.answer === 'Ja' ? [10, 40, 18] : 10);
      if (d.answer === 'Ja') confetti(b);
      // Sofort sichtbar machen, gespeichert wird im Hintergrund
      b.closest('.vote')?.querySelectorAll('.vbtn').forEach((x) => x.classList.toggle('on', x === b));
      const again = S.votedNow.has(+d.vote); S.votedNow.add(+d.vote); shownHtml = chatShown = '';
      try { await S.api.vote(+d.vote, d.answer); } catch (err) { // nicht gespeichert: Auswahl zurücknehmen
        if (!again) S.votedNow.delete(+d.vote);
        (S.tab === 'chat' ? refreshChatList() : render()).catch(() => {}); throw err;
      }
      toast(d.answer === 'Ja' ? 'Super, du bist dabei!' : 'Danke, gespeichert');
      if (S.tab === 'chat') await refreshChatList(); else await render();
      document.querySelectorAll(`[data-vote="${d.vote}"][data-answer="${d.answer}"]`).forEach((x) => x.classList.add('pulse')); return;
    }
    if (d.theme) { store.set('tci-theme', d.theme); applyTheme(d.theme); buzz(); return render(); }
    if (d.delpoll) return confirmSheet('Umfrage löschen?', 'Alle Antworten dieser Umfrage gehen verloren.', 'Ja, löschen', async () => { await S.api.deletePoll(+d.delpoll); toast('Umfrage gelöscht'); });
    if (d.rxlist) { buzz(6); return rxListSheet(+d.rxlist); }
    if (d.rxundo) { closeSheet(); return react(+d.rxundo, msgIndex.get(+d.rxundo)?.reactions.find((r) => r.profile_id === S.me.id)?.emoji); }
    if (d.delmsg) return confirmSheet('Nachricht löschen?', 'Sie verschwindet für alle.', 'Ja, löschen', async () => { await S.api.deleteMessage(+d.delmsg); toast('Nachricht gelöscht'); });
    if (d.confirmok) { const f = S.onConfirm; S.onConfirm = null; b.disabled = true; closeSheet(); if (f) { await f(); if (S.tab === 'chat') await refreshChatList(); else await render(); } return; }
    if (d.approve) {
      const p = (await S.api.profiles()).find((x) => x.id === d.approve);
      if (p && p.role !== 'admin' && !(p.teams || []).length) return toast('Bitte zuerst eine Mannschaft ankreuzen');
      await S.api.updateProfile(d.approve, { approved: true }); toast('Freigeschaltet'); return render();
    }
    if (d.savelu) {
      const size = CFG.LINEUP_SIZE?.[S.team] || 4, team = S.team, draft = S.draft;
      if (d.savelu === '1' && draft.players.length < size) return toast(`Bitte ${size} Spieler wählen`);
      const m = upcomingMatches().find((x) => x.date === draft.date);
      const note = $('#luNote').value, pub = d.savelu === '1';
      const save = async () => {
        const old = (await S.api.lineups(team)).find((l) => l.match_date === draft.date);
        if ((old?.updated_at || null) !== draft.base) { // jemand anderes war schneller
          draft.base = old?.updated_at || null; draft.dirty = true;
          return toast('Die Aufstellung wurde inzwischen von jemand anderem geändert. Tippe nochmal, um sie zu überschreiben.');
        }
        const samePlayers = !!old && old.players.length === draft.players.length && old.players.every((id) => draft.players.includes(id));
        await S.api.saveLineup({ team, match_date: draft.date, opponent: m?.opponent || '', home: !!m?.home, players: samePlayers ? old.players : draft.players, note, published: pub });
        toast(!pub ? (old?.published ? 'Zurückgezogen, die Mannschaft sieht die Aufstellung nicht mehr' : 'Entwurf gespeichert') : !old?.published ? 'Veröffentlicht, die Mannschaft bekommt eine Push-Nachricht'
          : samePlayers && old.note === note ? 'Nichts geändert, daher keine Push-Nachricht' : 'Änderung veröffentlicht, die Mannschaft bekommt eine Push-Nachricht'); S.draft = null; return render();
      };
      if (d.withdraw) return confirmSheet('Aufstellung zurückziehen?', 'Die Mannschaft sieht sie dann nicht mehr, bis du sie wieder veröffentlichst.', 'Ja, zurückziehen', save);
      b.disabled = true;
      try { return await save(); } finally { b.disabled = false; }
    }
    if ('push' in d) {
      b.disabled = true; const r = await S.api.enablePush().finally(() => { b.disabled = false; }); if (r === 'ok' || r === 'denied') render();
      return toast({ ok: 'Push-Nachrichten sind aktiv', demo: 'Im Demo-Modus nicht verfügbar', denied: 'Push wurde im Handy abgelehnt', unsupported: 'Dieses Gerät/dieser Browser kann keine Push-Nachrichten. Auf dem iPhone erst „Zum Home-Bildschirm“.' }[r]);
    }
    if ('logout' in d) return S.api.signOut();
    if ('recheck' in d) return location.reload();
    if ('retry' in d) return await render();
    if (d.newpoll) { toggleChanMenu(false); S.chatDraft = $('#chatInput')?.value || ''; showSheet(pollFormHtml()); return; }
    if (d.chatto) { toggleChanMenu(false); S.chatDraft = $('#chatInput')?.value || ''; if (d.chatto === S.chatTo) return; S.chatTo = d.chatto; buzz(6); await render(); return; }
    if (d.report) { buzz(6); return openReport(d.report); }
    if (d.stats) { buzz(6); return openStats(d.stats); }
    if (d.opp) { buzz(6); return openOpponent(d.opp); }
    if (d.player) { buzz(6); return openPlayer(d.player); }
    if ('closesheet' in d) return closeSheet();
    if ('game' in d) { buzz(6); return openGame(); }
    if ('privacy' in d) return openPrivacy();
    if (d.loginmode) { e.preventDefault(); const em = $('#le')?.value || ''; $('#view').innerHTML = viewLogin(d.loginmode); $('#le').value = em; (em ? ($('#ln') || $('#lp')) : ($('#ln') || $('#le')))?.focus(); return; }
    if (d.resetpw) {
      if (!confirm('Neues vorläufiges Passwort für ' + d.resetname + ' erzeugen?')) return;
      b.disabled = true; const pw = await S.api.resetPassword(d.resetpw).finally(() => { b.disabled = false; });
      $('#pw-' + d.resetpw).innerHTML = `Vorläufiges Passwort: <b class="mono">${esc(pw)}</b><br>Gib es ${esc(d.resetname)} weiter. Unter „Ich“ lässt es sich ändern.`;
      return;
    }
    if (d.deluser) {
      return showSheet(`<h3 class="sheet-title">${esc(d.delname)} entfernen?</h3>
        <p>${esc(d.delname)} kann sich danach nicht mehr anmelden und bekommt keine Benachrichtigungen mehr. Abstimmungen werden gelöscht, alte Chat-Nachrichten bleiben als „Gelöscht“ stehen.</p>
        <p class="muted small">Das lässt sich nicht rückgängig machen. Wer wieder dabei sein soll, kann sich einfach neu registrieren.</p>
        <button class="btn fill danger" data-deluserok="${d.deluser}" data-delname="${esc(d.delname)}">Ja, entfernen</button>
        <button class="btn" data-closesheet style="margin-top:10px">Abbrechen</button>`);
    }
    if (d.deluserok) { b.disabled = true; try { await S.api.deleteUser(d.deluserok); } finally { b.disabled = false; } closeSheet(); toast(d.delname + ' wurde entfernt'); return render(); }
    if ('resetdemo' in d) return S.api.resetDemo();
  } catch (err) { toast(errText(err)); }
});

document.addEventListener('change', async (e) => {
  const t = e.target, d = t.dataset;
  try {
    if (t.id === 'demoUser') { S.api.switchUser(t.value); return location.reload(); } // neu starten, damit Freischaltung/Rechte wie echt greifen
    if (d.squadid) {
      // Mehrere Haken schnell hintereinander: erst neu zeichnen, wenn alle gespeichert sind (sonst springen sie kurz zurück)
      S.saving = (S.saving || 0) + 1;
      try { await S.api.setSquad(+d.squadid, t.checked); } finally { S.saving--; }
      return S.saving ? undefined : await render();
    }
    if (d.pick) {
      const id = +d.pick, size = CFG.LINEUP_SIZE?.[S.team] || 4;
      if (t.checked && S.draft.players.length >= size) { t.checked = false; return toast(`Maximal ${size} Spieler`); }
      S.draft.players = t.checked ? [...S.draft.players, id] : S.draft.players.filter((x) => x !== id);
      S.draft.dirty = true; S.pickOnly = true; return await render();
    }
    if ('trainpoll' in d) { await S.api.setTrainingPoll(t.checked); toast(t.checked ? 'Trainings-Umfrage ist an' : 'Trainings-Umfrage pausiert'); return render(); }
    if (d.uname) {
      const name = t.value.trim();
      if (!name) { t.value = t.defaultValue; return toast('Bitte einen Namen eingeben'); }
      await S.api.updateProfile(d.uname, { name }); toast('Name gespeichert');
      if (d.uname === S.me.id) S.me = await S.api.session();
      return render();
    }
    if (d.role) { await S.api.updateProfile(d.role, { role: t.value }); toast('Rolle geändert'); return render(); }
    if (d.uteam) {
      // Alle Haken aus dem Formular lesen: bei schnellem Tippen wäre der Stand vom Server schon veraltet
      const teams = [...document.querySelectorAll(`[data-uteam="${d.uteam}"]:checked`)].map((x) => x.value);
      await S.api.updateProfile(d.uteam, { teams }); toast('Mannschaften gespeichert');
      if (d.uteam === S.me.id) { S.me = await S.api.session(); render(); } return;
    }
    if (d.right) { await S.api.updateProfile(d.right, { [t.value]: t.checked }); toast('Recht ' + (t.checked ? 'vergeben' : 'entzogen')); return; }
  } catch (err) { toast(errText(err)); shownHtml = ''; render().catch(() => {}); } // Haken steht sonst falsch, obwohl nichts gespeichert ist
});

document.addEventListener('input', (e) => { if (e.target.id === 'luNote' && S.draft) { S.draft.note = e.target.value; S.draft.dirty = true; } if (e.target.id === 'chatInput') { S.chatDraft = e.target.value; growInput(); } });
function growInput() {
  const t = $('#chatInput'); if (!t) return;
  const h = t.offsetHeight; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 130) + 'px';
  if (t.offsetHeight !== h) { const l = $('#chatlist'); if (l) l.scrollTop = l.scrollHeight; }
}
// Am Computer: Enter sendet, Umschalt+Enter macht eine neue Zeile (am Handy bleibt Enter = neue Zeile)
document.addEventListener('keydown', (e) => {
  if (e.target.id === 'chatInput' && e.key === 'Enter' && !e.shiftKey && !touchUI && !e.isComposing) { e.preventDefault(); $('#chatForm')?.requestSubmit(); }
});

// Senden-Knopf: Tastatur bleibt offen (wie WhatsApp), statt beim Tippen auf den Knopf zuzuklappen
document.addEventListener('mousedown', (e) => { if (e.target.closest('.wasend') && document.activeElement?.id === 'chatInput') e.preventDefault(); });
document.addEventListener('touchend', (e) => {
  if (!e.target.closest('.wasend') || document.activeElement?.id !== 'chatInput') return;
  e.preventDefault(); $('#chatForm')?.requestSubmit();
}, { passive: false });

let busy = false;
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const chat = f.id === 'chatForm'; // im Chat darf man direkt weiterschreiben, das Feld ist ja sofort leer
  if (busy && !chat) return; // Doppeltes Tippen schickt nichts doppelt
  const btn = chat ? null : f.querySelector('button:not([type=button])');
  if (!chat) busy = true; if (btn) btn.disabled = true;
  try {
    if (f.id === 'chatForm') {
      const inp = $('#chatInput'), body = inp.value.trim(); if (!body) return;
      const ann = S.ann && hasRight(S.me, 'announce');
      // Nachricht sofort anzeigen (wie WhatsApp), gespeichert wird im Hintergrund
      S.chatDraft = ''; inp.value = ''; growInput();
      const l = $('#chatlist'); l?.querySelector('.chatempty')?.remove();
      const row = document.createElement('div');
      row.innerHTML = `<div class="mrow mine new pending ${ann ? 'ann' : ''}"><div class="msg mine ${ann ? 'ann' : ''}">${ann ? '<div class="meta"><b>📢 Ankündigung</b></div>' : ''}<div class="body">${esc(body)}<span class="tm">${hm(new Date())} ·</span></div></div></div>`;
      const wait = row.firstElementChild; wait.dataset.body = body; l?.append(wait);
      if (l) l.scrollTop = l.scrollHeight;
      try { await S.api.send(chatScope(), body, ann); wait.dataset.sent = 1; }
      catch (err) {
        // Text zurück ins Schreibfeld, ohne zu überschreiben, was inzwischen getippt wurde
        wait.remove(); S.chatDraft = [body, S.chatDraft].filter(Boolean).join('\n');
        const i = $('#chatInput'); if (i) { i.value = S.chatDraft; growInput(); }
        throw err;
      }
      if (ann) { S.ann = false; const a = $('#annBox'); if (a) a.checked = false; chatStat(); toast('Ankündigung gesendet, alle bekommen eine Push-Nachricht'); }
      buzz(6);
      await refreshChatList(); const l2 = $('#chatlist'); if (l2) l2.scrollTop = l2.scrollHeight;
      return;
    }
    if (f.id === 'pollForm') {
      const q = $('#pq').value.trim(); if (!q) return toast('Bitte eine Frage eingeben');
      const dt = $('#pd').value;
      if (dt && new Date(dt) < new Date()) return toast('Der Termin liegt in der Vergangenheit');
      await S.api.createPoll(chatScope(), q, dt ? new Date(dt).toISOString() : null);
      closeSheet(); toast('Umfrage gesendet'); return render();
    }
    if (f.id === 'pwLoginForm') { await S.api.login($('#le').value.trim(), $('#lp').value); location.reload(); return; }
    if (f.id === 'registerForm') {
      // Zuerst fragen (iPhone erlaubt die Abfrage nur direkt nach dem Tippen), angemeldet wird das Handy nach der Freischaltung automatisch
      if ($('#lpush')?.checked && 'Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch {} }
      const em = $('#le').value.trim();
      const r = await S.api.register(em, $('#lp').value, $('#ln').value.trim());
      store.set('tci-email', em);
      if (r?.confirm) { $('#view').innerHTML = viewCheckMail(em); window.scrollTo(0, 0); return; }
      location.reload(); return;
    }
    if (f.id === 'forcePwForm') { await S.api.changePassword($('#fp').value); toast('Passwort gespeichert'); location.reload(); return; }
    if (f.id === 'pwForm') { await S.api.changePassword($('#np').value); $('#np').value = ''; $('#np').blur(); toast('Passwort geändert'); }
  } catch (err) { toast(errText(err)); }
  finally { if (!chat) busy = false; if (btn) btn.disabled = false; }
});

// Kopf: fixiert, Platzhalter hält die volle Höhe -> Inhalt springt nie, keine Rückkopplung
const hdr = document.querySelector('header');
let ticking = false, shrunk = false, settleT = 0;
function measureHeader() {
  if (shrunk || settleT) return;
  document.documentElement.style.setProperty('--hdr', hdr.offsetHeight + 'px');
}
if ('ResizeObserver' in window) new ResizeObserver(measureHeader).observe(hdr); else window.addEventListener('resize', measureHeader);
function onScroll() {
  ticking = false;
  const y = window.scrollY;
  const next = shrunk ? y > 12 : y > 64;          // Hysterese: kein Hin-und-her-Schalten
  if (next === shrunk) return;
  shrunk = next;
  document.body.classList.toggle('scrolled', shrunk);
  clearTimeout(settleT);
  settleT = setTimeout(() => { settleT = 0; measureHeader(); }, 450);
}
window.addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(onScroll); } }, { passive: true });
measureHeader();

window.addEventListener('hashchange', () => { const h = location.hash.slice(1), t = S.me?.approved ? openHash(h) : h; if (S.me?.approved && t && (t !== S.tab || t !== h)) { closeSheet(true); S.tab = t; render().catch((err) => toast(errText(err))); } });

// Zurück aus dem Hintergrund oder wieder online: Tabelle, Chat und die sichtbare Seite frisch laden.
// (Das Handy trennt die Live-Verbindung im Hintergrund, verpasste Nachrichten kommen sonst nicht nach.)
let refreshing = false;
async function refreshAll() {
  if (refreshing || !S.me?.approved) return;
  refreshing = true;
  try {
    if (S.offline && navigator.onLine) { const me = await S.api.session(); if (!me) return location.reload(); S.me = me; }
    const d = await loadLeague();
    if (d && d.updated !== S.data?.updated) { S.data = d; S.repCache = {}; S.viewCache = {}; }
    if (S.tab === 'chat') await refreshChatList();
    else {
      updateBadge(); updateUnread();
      // Nichts neu zeichnen, während jemand tippt oder eine Aufstellung bearbeitet
      const busyEdit = document.activeElement?.matches('input, textarea, select') || (S.tab === 'team' && S.teamView === 'lineup' && hasRight(S.me, 'lineup'));
      if (['home', 'liga', 'team'].includes(S.tab) && !busyEdit) await render();
    }
  } catch {} finally { refreshing = false; }
}
function watchReturn() {
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 3000) refreshAll();
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted) refreshAll(); });
  window.addEventListener('online', refreshAll);
  window.addEventListener('offline', () => { if (LIVE) setOffline(true, Date.now()); });
  setInterval(() => { if (S.offline && navigator.onLine && document.visibilityState === 'visible') refreshAll(); }, 20000);
}

// ------------------------------------------------------------------
// Start
// ------------------------------------------------------------------
(async function init() {
  try {
    if (LIVE && !window.supabase) {
      await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/supabase-2.45.4.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    }
    S.api = LIVE ? withOffline(liveApi()) : demoApi();
    [S.data, S.me] = await Promise.all([loadLeague(), S.api.session()]);
  } catch (err) {
    // Kein Netz o. Ä.: verständlich melden statt endlos Platzhalter zu zeigen
    document.body.classList.add('nologin');
    $('#view').innerHTML = card('Keine Verbindung', `<p>Die App konnte gerade nicht laden. Bitte prüfe die Internetverbindung.</p><button class="btn fill" data-recheck>Nochmal versuchen</button>`);
    window.addEventListener('online', () => location.reload(), { once: true });
    return;
  }
  if (!S.me) {
    document.body.classList.add('nologin'); $('#view').innerHTML = viewLogin(AUTH_HASH ? 'login' : undefined);
    if (store.get('tci-ended', 0)) { // bleibt stehen, bis man sich anmeldet; eine kurze Meldung übersieht man leicht
      localStorage.removeItem('tci-ended');
      $('.lwelcome').insertAdjacentHTML('afterend', '<div class="note" role="status">Deine Sitzung wurde beendet, zum Beispiel weil das Passwort geändert wurde. Bitte melde dich neu an.</div>');
    }
    if (AUTH_ERR) toast('Der Link ist abgelaufen oder ungültig. Bitte melde dich mit E-Mail und Passwort an.');
    return;
  }
  if (AUTH_HASH && AUTH_TYPE !== 'recovery') setTimeout(welcomeSheet, 400);
  store.set('tci-known', true);
  if (!S.me.approved) {
    document.body.classList.add('nologin'); $('#view').innerHTML = viewPending(); renderDemoBar();
    // Beim Zurückkehren in die App nachsehen, ob der Admin inzwischen freigeschaltet hat
    document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible') { try { const p = await S.api.session(); if (p?.approved) location.reload(); } catch {} } });
    return;
  }
  if (S.me.must_change_pw) { document.body.classList.add('nologin'); $('#view').innerHTML = viewForcePw(); $('#fp')?.focus(); return; }
  // Live-Änderungen gebündelt übernehmen: im Chat nur den Verlauf, auf Start die Seite (nicht während man tippt)
  let chT = 0;
  S.api.onChange(() => {
    updateBadge(); updateUnread();
    clearTimeout(chT);
    chT = setTimeout(() => {
      if (document.body.classList.contains('sheet-open')) return;
      if (S.tab === 'chat') refreshChatList().catch(() => {});
      else if (S.tab === 'home' && !document.activeElement?.matches('input, textarea, select')) render().catch(() => {});
    }, 250);
  });
  await render().catch((err) => toast(errText(err)));
  watchReturn();
  // Chat, Start und Team im Hintergrund vorladen, damit sie beim ersten Öffnen sofort da sind
  setTimeout(() => { if (S.tab !== 'chat') chatListHtml().catch(() => {}); prefetchViews(); }, 1200);
  // Benachrichtigungen schon erlaubt (z. B. bei der Registrierung)? Dann dieses Handy still anmelden.
  if (!S.api.demo && 'Notification' in window && Notification.permission === 'granted') S.api.enablePush().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      // Beim Zurückkehren in die App nach Updates schauen
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
    }).catch(() => {});
    // Tippen auf eine Push-Nachricht bei offener App: zum passenden Bereich springen
    navigator.serviceWorker.addEventListener('message', (e) => { const h = e.data?.go && new URL(e.data.go).hash; if (h && h !== location.hash) location.hash = h; });
    // Neue Version aktiv -> einmal neu laden
    let reloaded = false; const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded || !hadController) return; reloaded = true;
      // Nicht mitten im Tippen oder Aufstellen neu laden, sondern beim nächsten Verlassen der App
      const busyNow = () => !!S.chatDraft || !!$('#sheet') || document.activeElement?.matches('input, textarea, select') || (S.tab === 'team' && S.teamView === 'lineup' && hasRight(S.me, 'lineup'));
      if (!busyNow()) return location.reload();
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && !S.chatDraft) location.reload(); });
    });
  }
})();
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeRxMenu(); closeSheet(); const m = document.querySelector('#chanMenu'); if (m) m.hidden = true; } });
