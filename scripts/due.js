// Ist ein nuLiga-Abruf fällig? Ja, wenn seit dem letzten Termin (5, 12, 18 Uhr deutscher Zeit) noch keiner lief.
// Morgens schon ab 5 Uhr, damit um 8 Uhr trotz GitHubs Verspätungen frische Daten da sind.
// So zählt auch ein Lauf, den GitHub erst Stunden später startet.
const SLOTS = [5, 12, 18];
const berlin = (d) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(d).map((p) => [p.type, p.value]));
// Nummer des letzten Termins, z. B. "2026-12-21 2"; vor 5 Uhr der letzte des Vortags
function slot(d) {
  const p = berlin(d), n = SLOTS.filter((h) => +p.hour >= h).length;
  return `${p.year}-${p.month}-${p.day} ${n}`;
}
function due(now, updated) {
  if (slot(now).endsWith(' 0')) return false; // vor 5 Uhr nichts abrufen
  return !updated || slot(new Date(updated)) < slot(now);
}
module.exports = { due };
if (require.main === module) {
  let updated = null;
  try { updated = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'app', 'data.json'), 'utf8')).updated; } catch {}
  console.log(`run=${due(new Date(), updated)}`);
}
