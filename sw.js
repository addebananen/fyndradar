// Appskalet hämtas från nätet först och från cachen när nätet saknas. Fynden sparas av appen själv.
const CACHE = 'fynd-v2';
const SHELL = ['./', './style.css', './app.js', './logic.js', './icons.js', './config.js', './manifest.webmanifest', './scene.js', './fonts/kanit_semibold_italic.woff2', './fonts/kanit_medium.woff2', './fonts/outfit_regular.woff2', './fonts/outfit_medium.woff2', './icons/icon.svg', './icons/icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('fynd-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api')) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(fetch(e.request, {cache: 'no-cache'}).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, copy))); }
    return r;
  }).catch(() => caches.match(key).then(r => r || Response.error())));
});
self.addEventListener('push', e => {
  let n = {}; try { n = e.data.json(); } catch { /* tom notis */ }
  e.waitUntil((async () => {
    await self.registration.showNotification(n.title || 'Fyndradar', {body: n.body || 'Öppna appen för att se vad som är nytt.', tag: n.tag, icon: './icons/icon-192.png', data: {deal: n.deal}});
    if (n.unread && navigator.setAppBadge) await navigator.setAppBadge(n.unread).catch(() => {});
    for (const c of await clients.matchAll({type: 'window'})) c.postMessage({type: 'refresh'});
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const id = e.notification.data?.deal, url = new URL(id ? './?fynd=' + encodeURIComponent(id) : './?vy=notiser', self.registration.scope).href;
  e.waitUntil((async () => {
    const [c] = await clients.matchAll({type: 'window', includeUncontrolled: true});
    if (c) { await c.focus(); c.postMessage({type: 'open', deal: id}); } else await clients.openWindow(url);
  })());
});
