// Parser für nuLiga-Seiten (Badischer Tennisverband).
// Genutzt von der Edge Function und vom Selbsttest (npm test).

const clean = (s) => (s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

// Gruppenseite: Tabelle + Spielplan
export function parseGroupPage(doc, baseUrl) {
  const content = doc.querySelector('#content') || doc.body;
  const h1 = content.querySelector('h1');
  const titleLines = h1 ? h1.innerHTML.split(/<br\s*\/?>/i).map((x) => clean(x.replace(/<[^>]+>/g, ''))).filter(Boolean) : [];
  const tables = [...content.querySelectorAll('table.result-set')];

  const table = [];
  const standings = tables.find((t) => /Rang/.test(t.textContent) && /Punkte/.test(t.textContent));
  if (standings) {
    for (const tr of [...standings.querySelectorAll('tr')].slice(1)) {
      const td = [...tr.querySelectorAll('td')].map((c) => clean(c.textContent));
      if (td.length < 11) continue;
      const img = tr.querySelector('td img');
      table.push({
        rank: parseInt(td[1], 10) || null,
        team: td[2],
        played: parseInt(td[3], 10) || 0,
        won: parseInt(td[4], 10) || 0,
        draw: parseInt(td[5], 10) || 0,
        lost: parseInt(td[6], 10) || 0,
        points: td[7],
        matches: td[8],
        sets: td[9],
        games: td[10],
        marker: img ? img.getAttribute('title') || '' : '',
      });
    }
  }

  const matches = [];
  const schedule = tables.find((t) => /Heimmannschaft/.test(t.textContent));
  if (schedule) {
    let lastDay = '', lastDate = '';
    for (const tr of [...schedule.querySelectorAll('tr')].slice(1)) {
      const cells = [...tr.querySelectorAll('td')];
      const td = cells.map((c) => clean(c.textContent));
      if (td.length < 8) continue;
      if (td[0]) lastDay = td[0];
      if (td[1]) lastDate = td[1];
      const reportLink = cells[8] && cells[8].querySelector('a');
      matches.push({
        day: lastDay,
        date: lastDate,
        home: td[3],
        guest: td[4],
        result: td[5] || '',
        sets: td[6] || '',
        games: td[7] || '',
        report: reportLink ? new URL(reportLink.getAttribute('href'), baseUrl).href : '',
      });
    }
  }
  return { title: titleLines, table, matches };
}

// Vereinsseite "Mannschaften": aktuelle Gruppen der Mannschaften finden
export function parseClubTeams(doc, baseUrl) {
  const content = doc.querySelector('#content') || doc.body;
  const out = [];
  for (const tr of content.querySelectorAll('table.result-set tr')) {
    const links = [...tr.querySelectorAll('a')];
    const team = links.find((a) => /teamPortrait/.test(a.getAttribute('href') || ''));
    const group = links.find((a) => /groupPage/.test(a.getAttribute('href') || ''));
    if (!team || !group) continue;
    out.push({
      team: clean(team.textContent),
      group: clean(group.textContent),
      groupUrl: new URL(group.getAttribute('href'), baseUrl).href,
    });
  }
  return out;
}

// Welche Gruppen gehören zur Mannschaft?
//  1. Die aktuellen Gruppen von der Vereinsseite.
//  2. Sonst die Gruppen vom letzten Abruf: Seite nicht lesbar (sonst zeigt die App mitten in der Saison
//     plötzlich wieder die alte) oder Saison vorbei und die neue Gruppe noch nicht da.
//  3. Sonst die letzte bekannte Gruppe aus index.ts.
export function pickGroups(team, clubTeams, previous) {
  const re = new RegExp(team.match);
  const current = clubTeams.filter((c) => re.test(c.team)).map((c) => c.groupUrl);
  if (current.length) return { groups: current, status: 'aktuell' };
  if (previous?.groups?.length) return { groups: previous.groups.map((g) => g.url), status: clubTeams.length ? 'letzte Saison' : previous.status };
  return { groups: team.fallbackGroups, status: team.fallbackGroups.length ? 'letzte Saison' : 'noch keine Gruppe' };
}
