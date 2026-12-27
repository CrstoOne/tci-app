// Holt Tabelle + Spielplan der Herren 30 / Herren 40 des TC Iffezheim von nuLiga
// und schreibt app/data.json. Läuft in GitHub Actions (Node 20+).
//
// Ablauf pro Mannschaft:
//  1. Vereinsseite "Mannschaften" lesen und die aktuelle Gruppe suchen
//     (klappt automatisch, sobald nuLiga die Gruppen für Sommer 2027 veröffentlicht).
//  2. Falls dort keine Gruppe steht: letzte bekannte Gruppe aus config.json nehmen.
//  3. Gruppenseite parsen.

const fs = require('fs');
const path = require('path');
const { parseHTML } = require('linkedom');
const { parseGroupPage, parseClubTeams, parseClubPools } = require('./parse');
const { pickGroups } = require('./groups');

const config = require('./config.json');
const OUT = path.join(__dirname, '..', 'app', 'data.json');
const UA = 'TCI-Mannschafts-App (privat, 3x taeglich)';

async function getDoc(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${res.status} bei ${url}`);
  const html = await res.text();
  return parseHTML(html).document;
}

async function main() {
  const previous = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { teams: {} };
  const clubUrl = `${config.base}clubTeams?club=${config.club}`;
  let clubTeams = [], failed = false;
  try {
    clubTeams = parseClubTeams(await getDoc(clubUrl), config.base);
  } catch (e) {
    console.warn('Vereinsseite nicht lesbar:', e.message);
  }

  const data = { updated: new Date().toISOString(), source: clubUrl, teams: {} };

  for (const t of config.teams) {
    const { groups, status } = pickGroups(t, clubTeams, previous.teams?.[t.id]);
    const entry = { name: t.name, status, groups: [] };

    for (const url of groups) {
      try {
        const g = parseGroupPage(await getDoc(url), url);
        if (!g.table.length && !g.matches.length) throw new Error('Gruppenseite ohne Tabelle und Spielplan');
        entry.groups.push({ url, ...g });
      } catch (e) {
        console.warn(`${t.name}: ${e.message}`);
        failed = true;
        const old = previous.teams?.[t.id]?.groups?.find((x) => x.url === url);
        if (old) entry.groups.push({ ...old, stale: true });
      }
    }
    data.teams[t.id] = entry;
    console.log(`${t.name}: ${entry.status}, ${entry.groups.length} Gruppe(n)`);
  }

  if (!clubTeams.length) failed = true;
  // War nuLiga nicht erreichbar, bleibt der alte Zeitstempel stehen: Der nächste Startversuch holt den Abruf dann nach
  if (failed && previous.updated) data.updated = previous.updated;
  fs.writeFileSync(OUT, JSON.stringify(data, null, 2));
  await syncRoster();
}

// Meldelisten -> Supabase (nur wenn Zugangsdaten als GitHub-Secrets gesetzt sind).
// Die Spielernamen landen bewusst NICHT in data.json, weil die Webseite öffentlich ist.
async function syncRoster() {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) { console.log('Kader: keine Supabase-Zugangsdaten, übersprungen'); return; }
  for (const t of config.teams) {
    for (const season of config.rosterSeasons) {
      const u = `${config.base}clubPools?club=${config.club}&seasonName=${encodeURIComponent(season)}&contestType=${encodeURIComponent(t.contestType)}`;
      let players = [];
      try { players = parseClubPools(await getDoc(u)); } catch (e) { console.warn(e.message); }
      if (!players.length) continue;
      const rows = players.map((p) => ({ ...p, team: t.id, season, updated_at: new Date().toISOString() }));
      // in_squad wird nicht überschrieben: die Haken setzt der Captain in der App
      const res = await fetch(`${url}/rest/v1/roster?on_conflict=team,season,nuliga_id`, {
        method: 'POST',
        headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(rows),
      });
      console.log(`Kader ${t.name} ${season}: ${players.length} Spieler -> ${res.status}`);
      break; // nur die neueste verfügbare Saison
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
