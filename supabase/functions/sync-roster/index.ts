// Supabase Edge Function: lädt die Meldelisten (Kader) der Herren 30/40 von nuLiga
// und speichert sie in der Tabelle "roster" (nur für angemeldete Mitglieder sichtbar).
// Wird täglich von pg_cron aufgerufen (siehe schema.sql), geprüft über das Vault-Geheimnis push_secret.
import { parseHTML } from "npm:linkedom@0.18.5";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const BASE = "https://baden.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/";
const CLUB = 33325;
const SEASONS = ["Sommer 2027", "Sommer 2026"]; // neueste Saison mit Meldungen gewinnt
const TEAMS = [{ id: "h30", contestType: "Herren 30" }, { id: "h40", contestType: "Herren 40" }];

const clean = (s: string | null | undefined) => (s || "").replace(/ /g, " ").replace(/\s+/g, " ").trim();

function parseClubPools(html: string) {
  const doc = parseHTML(html).document;
  const content = doc.querySelector("#content") || doc.body;
  const table = content?.querySelector("table.result-set");
  if (!table) return [];
  const out = [];
  for (const tr of [...table.querySelectorAll("tr")].slice(1)) {
    const cells = [...tr.querySelectorAll("td")];
    if (cells.length < 4) continue;
    const a = cells[3].querySelector("a");
    const name = clean(a ? a.textContent : cells[3].textContent).replace(/\s*\(\d{4}\)$/, "");
    const year = /\((\d{4})\)/.exec(cells[3].textContent);
    const id = clean(cells[2].textContent);
    if (!name || !id) continue;
    out.push({
      rank: parseInt(clean(cells[0].textContent), 10) || null,
      lk: clean(cells[1].textContent).replace(/^LK/, ""),
      nuliga_id: id,
      name,
      birth_year: year ? +year[1] : null,
      is_captain_nuliga: cells.slice(4).some((c) => clean(c.textContent) === "MF"),
    });
  }
  return out;
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const secret = req.headers.get("x-push-secret") ?? "";
  const { data: ok } = await db.rpc("check_push_secret", { s: secret });
  if (!secret || ok !== true) return new Response("forbidden", { status: 403 });

  const result: Record<string, string> = {};
  for (const t of TEAMS) {
    result[t.id] = "keine Meldeliste";
    for (const season of SEASONS) {
      const url = `${BASE}clubPools?club=${CLUB}&seasonName=${encodeURIComponent(season)}&contestType=${encodeURIComponent(t.contestType)}`;
      let players: ReturnType<typeof parseClubPools> = [];
      try {
        const res = await fetch(url, { headers: { "User-Agent": "TCI-Mannschafts-App (privat, 1x taeglich)" } });
        if (res.ok) players = parseClubPools(await res.text());
      } catch (e) { result[t.id] = `Fehler: ${e}`; }
      if (!players.length) continue;
      const now = new Date().toISOString();
      // in_squad (Haken des Captains) wird nicht überschrieben
      const { error } = await db.from("roster").upsert(
        players.map((p) => ({ ...p, team: t.id, season, updated_at: now })),
        { onConflict: "team,season,nuliga_id" },
      );
      result[t.id] = error ? `Fehler: ${error.message}` : `${season}: ${players.length} Spieler`;
      break;
    }
  }
  return Response.json(result);
});
