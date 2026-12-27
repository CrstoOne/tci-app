// Supabase Edge Function: verschickt Web-Push-Nachrichten an alle Geräte eines Teams.
// Aufruf kommt aus der Datenbank (Funktion public.notify), geprüft über das Vault-Geheimnis push_secret.
// Die Push-Schlüssel (VAPID) erzeugt die Funktion beim ersten Aufruf selbst und legt sie im Vault ab.
// Niemand muss Schlüssel von Hand eintragen.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

let vapidReady = false;
// deno-lint-ignore no-explicit-any
async function setupVapid(db: any) {
  if (vapidReady) return;
  let { data: keys } = await db.rpc("get_vapid_keys");
  if (!keys?.public_key) {
    const k = webpush.generateVAPIDKeys();
    await db.rpc("store_vapid_keys", { pub: k.publicKey, priv: k.privateKey });
    ({ data: keys } = await db.rpc("get_vapid_keys"));
  }
  webpush.setVapidDetails("mailto:tci-app@users.noreply.github.com", keys.public_key, keys.private_key);
  vapidReady = true;
}

Deno.serve(async (req) => {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
  // Nur Aufrufe aus der Datenbank (public.notify) mit dem Vault-Geheimnis zulassen
  const secret = req.headers.get("x-push-secret") ?? "";
  const { data: ok } = await db.rpc("check_push_secret", { s: secret });
  if (!secret || ok !== true) return new Response("forbidden", { status: 403 });

  await setupVapid(db);
  const { team, title, body, url, exclude } = await req.json();

  // Alle freigeschalteten Nutzer des Teams (team "alle" = jeder, "admins" = nur Admins, z. B. bei neuen Anmeldungen)
  let q = db.from("profiles").select("id").eq("approved", true);
  if (team === "admins") q = q.eq("role", "admin");
  else if (team && team !== "alle") q = q.contains("teams", [team]);
  const { data: people } = await q;
  // Absender selbst bekommt keine Benachrichtigung
  const ids = (people ?? []).map((p) => p.id).filter((id) => id !== exclude);
  if (!ids.length) return Response.json({ sent: 0 });

  const { data: subs } = await db.from("push_subscriptions").select("endpoint, subscription").in("profile_id", ids);
  // Alle Geräte gleichzeitig und mit Zeitlimit: ein hängendes Gerät hält die anderen nicht auf
  const payload = JSON.stringify({ title, body, url });
  const results = await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification(s.subscription, payload, { timeout: 10000 });
      return true;
    } catch (e) {
      // Abo abgelaufen -> entfernen
      if (e?.statusCode === 404 || e?.statusCode === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      return false;
    }
  }));
  const sent = results.filter(Boolean).length;
  return Response.json({ sent });
});
