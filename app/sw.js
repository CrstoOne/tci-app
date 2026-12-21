// Service Worker: Offline-Betrieb und Push-Nachrichten.
const CACHE = 'tci-v21';
const SHELL = ['./', './index.html', './app.js', './config.js', './manifest.webmanifest',
  './icons/icon-192.png', './icons/apple-touch-icon.png', './icons/logo.png', './icons/logo-weiss.png', './img-court.jpg', './img-court-duo.jpg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Netzwerk zuerst, bei Funkloch aus dem Cache (nur eigene Dateien).
// cache: 'no-cache' fragt immer beim Server nach, ob es eine neue Version gibt
// (sonst hält iOS die Dateien bis zu 10 Minuten im Browser-Zwischenspeicher).
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const fresh = e.request.mode === 'navigate' ? fetch(e.request.url, { cache: 'no-cache' }) : fetch(e.request, { cache: 'no-cache' });
  // Cache-Schlüssel ohne ?t=… (sonst legt jeder data.json-Abruf einen neuen Eintrag an und der Speicher wächst endlos)
  const key = new URL(e.request.url); key.search = '';
  e.respondWith(fresh.then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key.href, copy)); }
    return res;
  }).catch(() => caches.match(key.href).then((r) => r || caches.match(e.request, { ignoreSearch: true }))));
});

// Push-Nachricht anzeigen
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch { d = { title: 'TCI', body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'TC Iffezheim', {
    body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', data: { url: d.url || './' },
  }));
});
// Tippen auf die Nachricht öffnet die App an der richtigen Stelle
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    // App schon offen: nur zum richtigen Bereich springen statt neu zu laden
    for (const c of list) if ('focus' in c) { c.postMessage({ go: url }); return c.focus(); }
    return clients.openWindow(url);
  }));
});
