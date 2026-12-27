// Welche Gruppen gehören zur Mannschaft?
//  1. Die aktuellen Gruppen von der Vereinsseite.
//  2. Sonst die Gruppen vom letzten Abruf: Seite nicht lesbar (sonst zeigt die App mitten in der Saison
//     plötzlich wieder die alte) oder Saison vorbei und die neue Gruppe noch nicht da.
//  3. Sonst die letzte bekannte Gruppe aus config.json.
function pickGroups(team, clubTeams, previous) {
  const re = new RegExp(team.match);
  const current = clubTeams.filter((c) => re.test(c.team)).map((c) => c.groupUrl);
  if (current.length) return { groups: current, status: 'aktuell' };
  if (previous?.groups?.length) return { groups: previous.groups.map((g) => g.url), status: clubTeams.length ? 'letzte Saison' : previous.status };
  return { groups: team.fallbackGroups, status: team.fallbackGroups.length ? 'letzte Saison' : 'noch keine Gruppe' };
}
module.exports = { pickGroups };
