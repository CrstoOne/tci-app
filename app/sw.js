// Service Worker: Offline-Betrieb und Push-Nachrichten.
const CACHE = 'tci-v28';
const SHELL = ['./', './index.html', './app.js', './spiel.js', './config.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/apple-touch-icon.png', './icons/logo.png', './icons/logo-weiss.png', './img-court.jpg', './img-court-duo.jpg',
  './data.json', './vendor/supabase-2.45.4.js',
  ...['inter-latin-400', 'inter-latin-500', 'inter-latin-600', 'poppins-latin-500', 'poppins-latin-600', 'poppins-latin-700'].map((f) => `./fonts/${f}-normal.woff2`)];
const SLOW = 3000; // so lange wartet der Start auf das Netz, wenn die Datei schon auf dem Gerät liegt
let slowUntil = 0; // war eine Datei zu langsam, warten die nächsten nicht noch einmal so lange
const BADGE = 'tci-badge'; // Zahl am App-Symbol, bleibt über Versionen erhalten

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== BADGE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Netzwerk zuerst, bei Funkloch aus dem Cache (nur eigene Dateien).
// cache: 'no-cache' fragt immer beim Server nach, ob es eine neue Version gibt
// (sonst hält iOS die Dateien bis zu 10 Minuten im Browser-Zwischenspeicher).
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // Bibliothek (Versionsnummer im Namen) und Schriften ändern sich nie: direkt aus dem Cache
  if (/\/(vendor|fonts)\//.test(e.request.url)) {
    e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {}); }
      return res;
    }))); return;
  }
  // Cache-Schlüssel ohne ?t=… (sonst legt jeder data.json-Abruf einen neuen Eintrag an und der Speicher wächst endlos)
  const key = new URL(e.request.url); key.search = '';
  let done = false;
  const fresh = fetch(e.request.mode === 'navigate' ? e.request.url : e.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key.href, copy)).catch(() => {}); }
    return res;
  });
  fresh.catch(() => {}).then(() => { done = true; });
  setTimeout(() => { if (!done) slowUntil = Date.now() + 15000; }, SLOW - 50);
  e.waitUntil(fresh.catch(() => {})); // auch nach einer Antwort aus dem Cache zu Ende laden
  const stored = () => caches.match(key.href).then((r) => r || caches.match(e.request, { ignoreSearch: true }));
  // Schlechter Empfang: nach 3 Sekunden mit dem gespeicherten Stand starten statt weiter zu warten
  const slow = new Promise((go) => setTimeout(() => stored().then((r) => { if (r) go(r); }), Date.now() < slowUntil ? 300 : SLOW));
  e.respondWith(Promise.race([fresh.catch(() => stored().then((r) => r || Response.error())), slow]));
});

// Push-Nachricht anzeigen
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { d = { title: 'TCI', body: e.data?.text() || '' }; }
  e.waitUntil(Promise.all([self.registration.showNotification(d.title || 'TC Iffezheim', {
    body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: d.url || './' },
  }), countBadge(d).catch(() => {})]));
});
// Chat-Nachricht oder Umfrage, während die App zu ist: Zahl am App-Symbol um eins erhöhen
async function countBadge(d) {
  if (!/#chat/.test(d.url || '') || !navigator.setAppBadge) return;
  const open = await clients.matchAll({ type: 'window' });
  if (open.some((c) => c.visibilityState === 'visible')) return; // die App zählt selbst
  const c = await caches.open(BADGE), n = (parseInt(await (await c.match('./badge'))?.text(), 10) || 0) + 1;
  await c.put('./badge', new Response(String(n))); await navigator.setAppBadge(n);
}
// Tippen auf die Nachricht öffnet die App an der richtigen Stelle
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // Die Datenbank schickt bei Aufstellungen #team; direkt zum Reiter Aufstellung statt zum Kader
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href.replace(/#team$/, '#aufstellung');
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    // App schon offen: nur zum richtigen Bereich springen statt neu zu laden
    for (const c of list) if ('focus' in c) { c.postMessage({ go: url }); return c.focus(); }
    return clients.openWindow(url);
  }));
});
