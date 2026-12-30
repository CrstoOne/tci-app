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
Tabelle und Ergebnisse (morgens, mittags und abends aus nuLiga).
An Feiertagen fällt die Trainings-Umfrage aus, unter **Rechte** kann der Admin sie pausieren.
Ohne Netz zeigt die App den zuletzt geladenen Stand.

## Bausteine (alles im kostenlosen Rahmen)

```
nuLiga ──(sync-league, 3x täglich)──► Tabelle/Spiele: Tabelle league (öffentlich lesbar; app/data.json ist nur die Reserve)
                                     └─► Meldeliste/Kader: Supabase (nur nach Login)
Handy (PWA auf GitHub Pages) ◄──► Supabase: Login per E-Mail-Link, Datenbank, Chat live, Rechte
                                   └─ pg_cron Donnerstag 10 Uhr ─► Umfrage ─► Edge Function ─► Push
```

Spielernamen landen bewusst nicht im öffentlichen Teil, sondern nur in Supabase hinter dem Login.

## Einrichtung (einmalig, ca. 45 Minuten)

### 1. Supabase (Datenbank, Login, Push) – erledigt am 16.12.2026
- Projekt `syrvjqcovapokaslhubo` (Frankfurt). `supabase/schema.sql` ist der vollständige Stand der Datenbank und lässt sich in ein leeres Projekt einspielen.
- Edge Functions `send-push` (Push-Nachrichten) , `sync-league` (Tabelle und Spielplan, 3x täglich) und `sync-roster` (Kader, täglich 7:30 Uhr), beide von nuLiga per pg_cron.
- Push-Schlüssel und das interne Geheimnis erzeugt die Datenbank selbst und legt sie im Vault ab. Niemand muss Schlüssel eintragen.
- Einzige Handarbeit: **Authentication → URL Configuration**: Site URL `https://crstoone.github.io/tci-app/`,
  Redirect URL `https://crstoone.github.io/tci-app/**`.
- Vor dem Einladen der Mannschaft: eigenen Mail-Dienst (SMTP) eintragen, sonst gehen Login-Mails nur an Supabase-Teammitglieder.

### 2. GitHub (Hosting)
1. Kostenlosen Account auf https://github.com anlegen, Repository „tci-app“ (öffentlich) anlegen.
2. Alle Dateien aus diesem Ordner hochladen („Add file → Upload files“).
3. „Add file → Create new file“, Name `.github/workflows/update.yml`, Inhalt von `WORKFLOW-update.yml` einfügen, speichern.
4. (Optional) GitHub-Secrets werden nicht mehr gebraucht, den Kader holt Supabase selbst.
5. **Settings → Pages → Source: GitHub Actions**.
6. **Actions → „App veröffentlichen“ → Run workflow**. Die Adresse der App steht unter Settings → Pages.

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
  Ändert nuLiga das Seitenlayout, muss ggf. `supabase/functions/sync-league/parse.mjs` angepasst werden (`npm test` prüft den Parser).
- Die Meldeliste für Sommer 2027 erscheint erst, wenn der Verein sie in nuLiga einträgt. Bis dahin wird die von Sommer 2026 genutzt.
