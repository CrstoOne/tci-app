# TCI Mannschafts-App (Herren 30 & Herren 40)

Eine Web-App (PWA) für den TC Iffezheim. Sie läuft auf iPhone und Android, ohne App Store.
Es gibt **eine** App für alle. Was jemand sieht und darf, hängt von seiner Rolle und seinen Rechten ab.

| Wer | darf |
|---|---|
| **Admin** (du) | alles, plus Nutzer freischalten, Rollen und Rechte vergeben |
| **Captain** | Ankündigungen, Umfragen, Aufstellung, Kader-Haken (für seine Mannschaft) |
| **Spieler** | lesen, abstimmen, chatten. Einzelne Rechte kann der Admin dazugeben |

**Funktionen:** Trainings-Umfrage automatisch jeden Donnerstag (Push), Chat je Mannschaft mit Ankündigungen,
Kader aus der nuLiga-Meldeliste mit Haken, Aufstellung je Spieltag (Reihenfolge nach Rangliste, Push bei Veröffentlichung),
Tabelle und Ergebnisse (8, 12, 18 Uhr aus nuLiga).

## Bausteine (alles im kostenlosen Rahmen)

```
nuLiga ──(GitHub Actions 8/12/18 Uhr)──► Tabelle/Spiele: app/data.json (öffentlich)
                                     └─► Meldeliste/Kader: Supabase (nur nach Login)
Handy (PWA auf GitHub Pages) ◄──► Supabase: Login per E-Mail-Link, Datenbank, Chat live, Rechte
                                   └─ pg_cron Donnerstag 10 Uhr ─► Umfrage ─► Edge Function ─► Push
```

Spielernamen landen bewusst nicht im öffentlichen Teil, sondern nur in Supabase hinter dem Login.

## Einrichtung (einmalig, ca. 45 Minuten)

### 1. Supabase (Datenbank, Login, Push)
1. Kostenlosen Account auf https://supabase.com anlegen, neues Projekt erstellen (Region Frankfurt).
2. **SQL Editor** öffnen, Inhalt von `supabase/schema.sql` einfügen, **Run**.
3. Push-Schlüssel erzeugen (einmalig am Mac im Terminal): `npx web-push generate-vapid-keys`
4. **Edge Functions → Deploy new function** „send-push“, Inhalt von `supabase/functions/send-push/index.ts`.
   Unter **Edge Functions → Secrets**: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (mailto:deine-Adresse).
5. Im SQL Editor die Push-Verbindung eintragen (Werte aus Project Settings → API):
   ```sql
   insert into settings values
     ('push_function_url', 'https://DEINPROJEKT.supabase.co/functions/v1/send-push'),
     ('service_role_key', 'DEIN_SERVICE_ROLE_KEY');
   ```
6. **Authentication → URL Configuration**: als Site URL die GitHub-Pages-Adresse eintragen (Schritt 2.6).
7. In `app/config.js` `SUPABASE_URL`, `SUPABASE_ANON_KEY` und `VAPID_PUBLIC_KEY` eintragen.

### 2. GitHub (Hosting und nuLiga-Abruf)
1. Kostenlosen Account auf https://github.com anlegen, Repository „tci-app“ (öffentlich) anlegen.
2. Alle Dateien aus diesem Ordner hochladen („Add file → Upload files“).
3. „Add file → Create new file“, Name `.github/workflows/update.yml`, Inhalt von `WORKFLOW-update.yml` einfügen, speichern.
4. **Settings → Secrets and variables → Actions**: `SUPABASE_URL` und `SUPABASE_SERVICE_KEY` (service_role) anlegen.
5. **Settings → Pages → Source: GitHub Actions**.
6. **Actions → „nuLiga-Daten aktualisieren“ → Run workflow**. Die Adresse der App steht unter Settings → Pages.

### 3. Loslegen
1. Du meldest dich als Erster an. Wer sich zuerst anmeldet, wird automatisch Admin.
2. Link an die Mannschaft schicken. Neue Anmeldungen schaltest du unter **Rechte** frei und gibst Mannschaft und Rolle.
3. Jeder installiert die App aufs Handy und tippt im Profil auf **Push-Nachrichten aktivieren**.
   - iPhone: Safari → Teilen → „Zum Home-Bildschirm“ (Push ab iOS 16.4, nur so installiert).
   - Android: Chrome → Menü → „App installieren“.

Solange `config.js` leer ist, läuft die App im **Demo-Modus** mit Beispieldaten. Oben kann man dann
zwischen Admin, Captain und Spieler umschalten und die Rechte ausprobieren.

## Hinweise
- Datenquelle Tabelle, Spielplan und Meldeliste: nuLiga, Badischer Tennisverband (Verein 33325). Abruf nur 3x täglich.
  Ändert nuLiga das Seitenlayout, muss ggf. `scripts/parse.js` angepasst werden (`npm test` prüft den Parser).
- Die Meldeliste für Sommer 2027 erscheint erst, wenn der Verein sie in nuLiga einträgt. Bis dahin wird die von Sommer 2026 genutzt.
