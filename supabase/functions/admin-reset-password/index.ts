// Supabase Edge Function: Admin setzt das Passwort eines Mitglieds auf ein vorläufiges Passwort.
// Aufruf aus der App (Rechte-Seite). Nur Nutzer mit Rolle "admin" dürfen das.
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
  // gut lesbares vorläufiges Passwort, z. B. "tci-4827-kbm"
  const digits = crypto.getRandomValues(new Uint32Array(1))[0] % 9000 + 1000;
  const letters = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => "abcdefghkmnpqrstuvwxyz"[b % 22]).join("");
  const password = `tci-${digits}-${letters}`;
  const { error } = await admin.auth.admin.updateUserById(user_id, { password });
  if (error) return Response.json({ error: error.message }, { status: 400, headers: cors });
  // Beim nächsten Login muss der Spieler ein eigenes Passwort festlegen
  await admin.from("profiles").update({ must_change_pw: true }).eq("id", user_id);
  return Response.json({ password }, { headers: cors });
});
