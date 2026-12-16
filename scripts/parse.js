// Parser für nuLiga-Seiten (Badischer Tennisverband).
// Läuft im Browser (DOMParser) und in Node (linkedom) mit derselben Logik.

const clean = (s) => (s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

// Gruppenseite: Tabelle + Spielplan
function parseGroupPage(doc, baseUrl) {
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
function parseClubTeams(doc, baseUrl) {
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

// Namentliche Mannschaftsmeldung (clubPools): Spieler mit Rang, LK, ID, Jahrgang, MF
function parseClubPools(doc) {
  const content = doc.querySelector('#content') || doc.body;
  const table = content.querySelector('table.result-set');
  if (!table) return [];
  const out = [];
  for (const tr of [...table.querySelectorAll('tr')].slice(1)) {
    const cells = [...tr.querySelectorAll('td')];
    if (cells.length < 4) continue;
    const a = cells[3].querySelector('a');
    const name = clean(a ? a.textContent : cells[3].textContent).replace(/\s*\(\d{4}\)$/, '');
    const year = /\((\d{4})\)/.exec(cells[3].textContent);
    const id = clean(cells[2].textContent);
    if (!name || !id) continue;
    out.push({
      rank: parseInt(clean(cells[0].textContent), 10) || null,
      lk: clean(cells[1].textContent).replace(/^LK/, ''),
      nuliga_id: id,
      name,
      birth_year: year ? +year[1] : null,
      is_captain_nuliga: cells.slice(4).some((c) => clean(c.textContent) === 'MF'),
    });
  }
  return out;
}

if (typeof module !== 'undefined') module.exports = { parseGroupPage, parseClubTeams, parseClubPools, clean };
