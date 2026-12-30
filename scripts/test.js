// Kurzer Selbsttest des Parsers mit einer gespeicherten nuLiga-Seite.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { parseHTML } = require('linkedom');

(async () => {
const { parseGroupPage, pickGroups } = await import('../supabase/functions/sync-league/parse.mjs');
const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'group.html'), 'utf8');
const g = parseGroupPage(parseHTML(html).document, 'https://baden.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/groupPage');
assert.deepStrictEqual(g.title, ['Bezirk 2 Sommer 2026', 'Herren 30 2.Bezirksklasse Gr. 045']);
assert.strictEqual(g.table.length, 2);
assert.strictEqual(g.table[0].marker, 'Aufsteiger');
assert.strictEqual(g.table[1].team, 'TC Iffezheim 1');
assert.strictEqual(g.table[1].points, '4:6');
assert.strictEqual(g.matches.length, 2);
assert.strictEqual(g.matches[1].date, '10.05.2026 09:30');
assert.strictEqual(g.matches[1].home, 'TC Elchesheim-Illingen 1');
assert.ok(g.matches[0].report.startsWith('https://baden.liga.nu/'));
assert.strictEqual(g.matches[1].report, '');
// Fällt die Vereinsseite aus, bleibt die aktuelle Saison stehen
const h30 = { match: '^Herren 30\\b', fallbackGroups: ['alt'] }, h40 = { match: '^Herren 40\\b', fallbackGroups: [] };
const club = [{ team: 'Herren 30 (4er)', groupUrl: 'neu' }];
assert.deepStrictEqual(pickGroups(h30, club, null), { groups: ['neu'], status: 'aktuell' });
assert.deepStrictEqual(pickGroups(h30, [], { status: 'aktuell', groups: [{ url: 'neu' }] }), { groups: ['neu'], status: 'aktuell' });
assert.deepStrictEqual(pickGroups(h30, [{ team: 'Damen', groupUrl: 'x' }], { status: 'aktuell', groups: [{ url: 'neu' }] }), { groups: ['neu'], status: 'letzte Saison' });
assert.deepStrictEqual(pickGroups(h30, [], null), { groups: ['alt'], status: 'letzte Saison' });
assert.deepStrictEqual(pickGroups(h40, club, { status: 'noch keine Gruppe', groups: [] }), { groups: [], status: 'noch keine Gruppe' });
// Schutzregel (CSP) in index.html: Prüfsumme muss zum eingebetteten Skript passen, sonst greift die Farbwahl beim Start nicht
const page = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
const inline = [...page.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
for (const code of inline) {
  const sum = require('crypto').createHash('sha256').update(code).digest('base64');
  assert.ok(page.includes(`'sha256-${sum}'`), `CSP in index.html anpassen: 'sha256-${sum}'`);
}
// Alles, was der Service Worker vorab speichert, muss es geben (eine fehlende Datei verhindert jedes Update)
const sw = fs.readFileSync(path.join(__dirname, '..', 'app', 'sw.js'), 'utf8');
const shell = new Function(`${/const SHELL = [\s\S]*?\];\n/.exec(sw)[0]} return SHELL;`)();
for (const f of shell) assert.ok(fs.existsSync(path.join(__dirname, '..', 'app', f)), `fehlt: ${f}`);
// Pausenspiel: jeder Platz ist lösbar, die Zielzahl erreichbar und man kann sich nicht festfahren
const { build, slide, explore, DIR } = require('../app/spiel.js');
for (let n = 1; n <= 60; n++) {
  const p = build(n), smooth = new Set([`${p.sx},${p.sy}`]); let at = [p.sx, p.sy];
  for (const d of p.way) { const c = slide(p.m, ...at, DIR[d]); assert.ok(c.length, `Platz ${n}: Zug ohne Weg`); c.forEach((f) => smooth.add(f.join())); at = c.at(-1); }
  assert.strictEqual(smooth.size, p.cells, `Platz ${n}: Lösung lässt Felder aus`);
  assert.strictEqual(p.way.length, p.goal); assert.ok(explore(p.m, p.sx, p.sy).noTrap, `Platz ${n}: Sackgasse`);
}
console.log('Tests ok');
})().catch((e) => { console.error(e); process.exit(1); });
