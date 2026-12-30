// Supabase Edge Function: holt Tabelle und Spielplan der Herren 30/40 von nuLiga in die Tabelle "league".
// (Von GitHub aus geht das nicht, nuLiga weist die Abrufe dort mit 403 ab.)
// Aufruf 3x täglich durch pg_cron (public.sync_league), geprüft über das Vault-Geheimnis push_secret.
import { parseHTML } from "npm:linkedom@0.18.5";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { parseClubTeams, parseGroupPage, pickGroups } from "./parse.mjs";

const BASE = "https://baden.liga.nu/cgi-bin/WebObjects/nuLigaTENDE.woa/wa/";
const CLUB_URL = `${BASE}clubTeams?club=33325`;
const UA = "TCI-Mannschafts-App (privat, 3x taeglich)";
const TEAMS = [
  { id: "h30", name: "Herren 30", match: "^Herren 30\\b", fallbackGroups: [`${BASE}groupPage?championship=B2+S+2026&group=45`] },
  { id: "h40", name: "Herren 40", match: "^Herren 40\\b", fallbackGroups: [] },
];

async function getDoc(url: string) {
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${res.status} bei ${url}`);
  return parseHTML(await res.text()).document;
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const secret = req.headers.get("x-push-secret") ?? "";
  const { data: ok } = await db.rpc("check_push_secret", { s: secret });
  if (!secret || ok !== true) return new Response("forbidden", { status: 403 });

  // Ganz oder gar nicht: Klappt eine Seite nicht, bleibt der letzte vollständige Stand stehen
  try {
    const { data: row, error: readError } = await db.from("league").select("data").eq("id", 1).maybeSingle();
    if (readError) throw new Error(readError.message);
    const clubTeams = parseClubTeams(await getDoc(CLUB_URL), BASE);
    if (!clubTeams.length) throw new Error("Vereinsseite ohne Mannschaften");
    // deno-lint-ignore no-explicit-any
    const teams: Record<string, any> = {};
    for (const t of TEAMS) {
      const { groups, status } = pickGroups(t, clubTeams, row?.data?.teams?.[t.id]);
      const entry = { name: t.name, status, groups: [] as unknown[] };
      for (const url of groups) {
        const g = parseGroupPage(await getDoc(url), url);
        if (!g.table.length && !g.matches.length) throw new Error(`Gruppenseite ohne Tabelle und Spielplan: ${url}`);
        entry.groups.push({ url, ...g });
      }
      teams[t.id] = entry;
    }
    const updated = new Date().toISOString();
    const { error } = await db.from("league").upsert({ id: 1, updated_at: updated, data: { updated, source: CLUB_URL, teams } });
    if (error) throw new Error(error.message);
    return Response.json({ updated, teams: Object.values(teams).map((t) => `${t.name}: ${t.status}, ${t.groups.length} Gruppe(n)`) });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 502 });
  }
});
