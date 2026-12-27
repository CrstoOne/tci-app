// Supabase Edge Function: Admin entfernt ein Mitglied komplett (Login + Profil).
// Nachrichten bleiben als "Gelöscht" stehen, Stimmen und Push-Abos werden gelöscht.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer /, "");
  const { data: who } = await admin.auth.getUser(jwt);
  if (!who?.user) return Response.json({ error: "nicht angemeldet" }, { status: 401, headers: cors });
  const { data: me } = await admin.from("profiles").select("role, approved").eq("id", who.user.id).maybeSingle();
  if (me?.role !== "admin" || !me?.approved) return Response.json({ error: "nur für Admins" }, { status: 403, headers: cors });

  // Nur echte Nutzer-IDs: der Wert wird Teil einer Adresse, die mit Vollzugriff aufgerufen wird
  const { user_id } = (await req.json().catch(() => null)) ?? {};
  if (typeof user_id !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(user_id)) return Response.json({ error: "ungültige Nutzer-ID" }, { status: 400, headers: cors });
  if (user_id.toLowerCase() === who.user.id) return Response.json({ error: "Du kannst dich nicht selbst entfernen" }, { status: 400, headers: cors });
  // Verweise lösen, die das Löschen sonst blockieren würden
  await admin.from("polls").update({ created_by: null }).eq("created_by", user_id);
  await admin.from("lineups").update({ updated_by: null }).eq("updated_by", user_id);
  const { error } = await admin.auth.admin.deleteUser(user_id);
  if (error) return Response.json({ error: error.message }, { status: 400, headers: cors });
  return Response.json({ ok: true }, { headers: cors });
});
