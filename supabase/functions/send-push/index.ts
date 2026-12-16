// Supabase Edge Function: verschickt Web-Push-Nachrichten an alle Geräte eines Teams.
// Aufruf kommt aus der Datenbank (Funktion public.notify), geprüft über das Vault-Geheimnis push_secret.
// Benötigte Secrets (Supabase -> Edge Functions -> Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (z. B. mailto:deine@adresse.de)
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

let vapidReady = false;
function setupVapid() {
  if (vapidReady) return;
  webpush.setVapidDetails(
    Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
    Deno.env.get("VAPID_PUBLIC_KEY")!,
    Deno.env.get("VAPID_PRIVATE_KEY")!,
  );
  vapidReady = true;
}

Deno.serve(async (req) => {
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const db = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
  // Nur Aufrufe aus der Datenbank (public.notify) mit dem Vault-Geheimnis zulassen
  const secret = req.headers.get("x-push-secret") ?? "";
  const { data: ok } = await db.rpc("check_push_secret", { s: secret });
  if (!secret || ok !== true) return new Response("forbidden", { status: 403 });

  setupVapid();
  const { team, title, body, url } = await req.json();

  // Alle freigeschalteten Nutzer des Teams (team "alle" = jeder)
  let q = db.from("profiles").select("id").eq("approved", true);
  if (team && team !== "alle") q = q.contains("teams", [team]);
  const { data: people } = await q;
  const ids = (people ?? []).map((p) => p.id);
  if (!ids.length) return Response.json({ sent: 0 });

  const { data: subs } = await db.from("push_subscriptions").select("endpoint, subscription").in("profile_id", ids);
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification(s.subscription, JSON.stringify({ title, body, url }));
      sent++;
    } catch (e) {
      // Abo abgelaufen -> entfernen
      if (e?.statusCode === 404 || e?.statusCode === 410) await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
    }
  }
  return Response.json({ sent });
});
