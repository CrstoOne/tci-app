// Supabase Edge Function: liest die nuLiga-Spielberichte (Einzel/Doppel mit Spielern und Sätzen)
// aller gespielten Begegnungen in den Gruppen der Herren 30/40 und speichert sie in "match_reports".
// Nur angemeldete Mitglieder können sie lesen (Spielernamen bleiben hinter dem Login).
// Liste der Begegnungen kommt aus der öffentlichen data.json der App (GitHub Pages).
import { parseHTML } from "npm:linkedom@0.18.5";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const DATA_URL = "https://crstoone.github.io/tci-app/data.json";
const MAX_PER_RUN = 40; // nuLiga schonen
const UA = "TCI-Mannschafts-App (privat)";
const clean = (s: string | null | undefined) => (s || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();

type Player = { name: string; lk: string | null };
function player(txt: string): Player {
  // "Götz, Jürgen (7, LK16,2)" -> name + LK ; "Seiter, Matthias (10)" -> name
  const t = clean(txt);
  const lk = /LK\s*([\d,]+)/.exec(t);
  return { name: t.replace(/\s*\(.*\)\s*$/, ""), lk: lk ? lk[1] : null };
}

export function parseReport(html: string) {
  const doc = parseHTML(html).document;
  const content = doc.querySelector("#content") || doc.body;
  const h1 = content.querySelector("h1");
  const titleLines = h1 ? h1.innerHTML.split(/<br\s*\/?>/i).map((x: string) => clean(x.replace(/<[^>]+>/g, ""))).filter(Boolean) : [];
  const table = content.querySelector("table.result-set");
  const games: unknown[] = [];
  const totals: Record<string, { matches: string; sets: string; games: string }> = {};
  let kind = "Einzel", home = "", guest = "";
  if (table) {
    for (const tr of [...table.querySelectorAll("tr")]) {
      const cells = [...tr.children] as Element[];
      const text = clean(tr.textContent);
      if (cells.length === 1) { if (/Doppel/i.test(text)) kind = "Doppel"; else if (/Einzel/i.test(text)) kind = "Einzel"; continue; }
      if (cells[0]?.tagName === "TH") { home = clean(cells[0].textContent); guest = clean(cells[1]?.textContent); continue; }
      const sides = cells.filter((c) => c.querySelector('a[title="Spielerportrait"]'));
      const nums = cells.slice(-6).map((c) => clean(c.textContent));
      if (sides.length >= 2) {
        const names = (c: Element) => [...c.querySelectorAll('a[title="Spielerportrait"]')].map((a) => player(a.textContent));
        games.push({ kind, no: games.filter((g: any) => g.kind === kind).length + 1,
          home: names(sides[0]), guest: names(sides[1]),
          sets: nums.slice(0, 3).filter(Boolean), matches: nums[3], setsTotal: nums[4], gamesTotal: nums[5] });
      } else if (/^(Einzel|Doppel|Gesamt)/.test(clean(cells[0]?.textContent))) {
        const last = cells.slice(-3).map((c) => clean(c.textContent));
        totals[clean(cells[0].textContent).split(" ")[0]] = { matches: last[0], sets: last[1], games: last[2] };
      }
    }
  }
  return { title: titleLines, finished: clean(content.querySelector("h2")?.textContent), home, guest, games, totals };
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const secret = req.headers.get("x-push-secret") ?? "";
  const { data: ok } = await db.rpc("check_push_secret", { s: secret });
  if (!secret || ok !== true) return new Response("forbidden", { status: 403 });

  const data = await fetch(DATA_URL, { headers: { "Cache-Control": "no-cache" } }).then((r) => r.json());
  const wanted: { id: string; team: string; url: string; m: any }[] = [];
  for (const [team, t] of Object.entries<any>(data.teams ?? {})) {
    for (const g of t.groups ?? []) for (const m of g.matches ?? []) {
      const id = m.report ? new URL(m.report).searchParams.get("meeting") : null;
      if (id && m.result && /\d+:\d+/.test(m.result)) wanted.push({ id, team, url: m.report, m });
    }
  }
  const { data: have } = await db.from("match_reports").select("meeting_id, result");
  const known = new Map((have ?? []).map((r) => [r.meeting_id, r.result]));
  const todo = wanted.filter((w) => known.get(w.id) !== w.m.result).slice(0, MAX_PER_RUN);

  let saved = 0; const errors: string[] = [];
  for (const w of todo) {
    try {
      const res = await fetch(w.url, { headers: { "User-Agent": UA } });
      if (!res.ok) throw new Error(`${res.status}`);
      const rep = parseReport(await res.text());
      if (!rep.games.length) throw new Error("keine Spiele gefunden");
      const { error } = await db.from("match_reports").upsert({
        meeting_id: w.id, team: w.team, home: w.m.home, guest: w.m.guest, date: w.m.date, result: w.m.result,
        source_url: w.url, report: rep, fetched_at: new Date().toISOString(),
      });
      if (error) throw new Error(error.message);
      saved++;
      await new Promise((r) => setTimeout(r, 400));
    } catch (e) { errors.push(`${w.id}: ${e}`); }
  }
  return Response.json({ wanted: wanted.length, fetched: todo.length, saved, errors });
});
