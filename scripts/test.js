// Kurzer Selbsttest des Parsers mit einer gespeicherten nuLiga-Seite.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { parseHTML } = require('linkedom');
const { parseGroupPage, parseClubPools } = require('./parse');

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
const pools = parseClubPools(parseHTML(fs.readFileSync(path.join(__dirname, 'fixtures', 'pools.html'), 'utf8')).document);
assert.strictEqual(pools.length, 2);
assert.deepStrictEqual(pools[0], { rank: 1, lk: '7,2', nuliga_id: '10000001', name: 'Muster, Max', birth_year: 1990, is_captain_nuliga: false });
assert.strictEqual(pools[1].is_captain_nuliga, true);
console.log('Parser-Test ok');
